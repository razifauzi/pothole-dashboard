import { describe, it, expect, vi, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runSimulation } from '../src/runner';
import type { SimConfig } from '../src/types';

async function makeStub(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, close: () => server.close() };
}

/** Extract the parsed JSON data field from a multipart/form-data request body. */
async function extractData(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const bodyBuf = Buffer.concat(chunks);
  const contentType = req.headers['content-type'] ?? '';
  const fd = await new Response(bodyBuf, { headers: { 'content-type': contentType } }).formData();
  return JSON.parse(fd.get('data') as string) as Record<string, unknown>;
}

const BASE_CONFIG: SimConfig = {
  url: 'http://localhost:1',
  keys: ['k1', 'k2'],
  totalReports: 20,
  center: { lat: 3.139, lng: 101.687 },
  radiusM: 2000,
  intervalMs: 0,
  falseRate: 0.15,
  retryDup: false,
  offlineBurst: false,
  seed: 42,
};

describe('runSimulation', () => {
  it('summary.total equals totalReports (no retry-dup)', async () => {
    let reportCount = 0;
    const stub = await makeStub((req, res) => {
      req.resume();
      req.on('end', () => {
        const isReport = req.url === '/api/v1/device/reports';
        if (isReport) reportCount++;
        // Heartbeats return 204, reports return 201
        const status = isReport ? 201 : 204;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(isReport ? JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }) : '{}');
      });
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl });
    stub.close();
    expect(summary.total).toBe(BASE_CONFIG.totalReports);
    expect(summary.created).toBe(BASE_CONFIG.totalReports);
    expect(reportCount).toBe(BASE_CONFIG.totalReports);
  });

  it('--retry-dup sends duplicate clientReportIds (same ID appears more than once)', async () => {
    const receivedIds: string[] = [];
    const stub = await makeStub(async (req, res) => {
      if (req.url !== '/api/v1/device/reports') {
        req.resume();
        req.on('end', () => { res.writeHead(204); res.end('{}'); });
        return;
      }
      try {
        const data = await extractData(req);
        receivedIds.push((data.clientReportId as string) ?? '');
      } catch {
        // ignore parse failures for this check
      }
      const status = receivedIds.length % 2 === 0 ? 200 : 201;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: status === 201 }));
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl, retryDup: true });
    stub.close();
    // With retry-dup, total requests > totalReports
    expect(summary.total).toBeGreaterThanOrEqual(BASE_CONFIG.totalReports);
    // At least one clientReportId must appear more than once
    const idCounts = new Map<string, number>();
    for (const id of receivedIds) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    const hasDuplicate = [...idCounts.values()].some(c => c > 1);
    expect(hasDuplicate).toBe(true);
  });

  it('--offline-burst sends backdated capturedAt values and uses distinct IDs', async () => {
    const receivedReports: Array<{ clientReportId: string; capturedAt: string }> = [];
    const stub = await makeStub(async (req, res) => {
      if (req.url !== '/api/v1/device/reports') {
        req.resume();
        req.on('end', () => { res.writeHead(204); res.end('{}'); });
        return;
      }
      try {
        const data = await extractData(req);
        receivedReports.push({
          clientReportId: (data.clientReportId as string) ?? '',
          capturedAt: (data.capturedAt as string) ?? '',
        });
      } catch {
        // ignore parse failures
      }
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
    });
    const before = Date.now();
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl, offlineBurst: true });
    stub.close();
    expect(summary.total).toBeGreaterThanOrEqual(BASE_CONFIG.totalReports);
    // All clientReportIds must be unique (burst passes get fresh IDs)
    const allIds = receivedReports.map(r => r.clientReportId);
    expect(new Set(allIds).size).toBe(allIds.length);
    // Some burst capturedAt values must be more than 1 hour in the past
    const oneHourMs = 3600 * 1000;
    const hasBackdated = receivedReports.some(r => {
      const ts = new Date(r.capturedAt).getTime();
      return Number.isFinite(ts) && ts < before - oneHourMs;
    });
    expect(hasBackdated).toBe(true);
  });

  it('--offline-burst sends burst passes in ascending capturedAt order', async () => {
    const receivedTimestamps: number[] = [];
    // Track only burst requests (the first burstCount requests are the burst)
    const burstCount = Math.max(1, Math.ceil(BASE_CONFIG.totalReports * 0.2));
    const stub = await makeStub(async (req, res) => {
      if (req.url !== '/api/v1/device/reports') {
        req.resume();
        req.on('end', () => { res.writeHead(204); res.end('{}'); });
        return;
      }
      try {
        const data = await extractData(req);
        if (receivedTimestamps.length < burstCount) {
          receivedTimestamps.push(new Date(data.capturedAt as string).getTime());
        }
      } catch {
        // ignore parse failures
      }
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
    });
    await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl, offlineBurst: true });
    stub.close();
    // Burst capturedAt timestamps must be non-decreasing (ascending order)
    for (let i = 1; i < receivedTimestamps.length; i++) {
      expect(receivedTimestamps[i]).toBeGreaterThanOrEqual(receivedTimestamps[i - 1]);
    }
  });

  it('never logs any device key string in console output', async () => {
    const KEYS = ['secret-key-alpha', 'secret-key-beta'];
    const logged: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });

    const stub = await makeStub((req, res) => {
      req.resume();
      req.on('end', () => {
        const isReport = req.url === '/api/v1/device/reports';
        const status = isReport ? 201 : 204;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(isReport ? JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }) : '{}');
      });
    });

    try {
      await runSimulation({ ...BASE_CONFIG, keys: KEYS, url: stub.baseUrl });
    } finally {
      stub.close();
      spy.mockRestore();
    }

    // Must have logged something (sanity check)
    expect(logged.length).toBeGreaterThan(0);
    // No log line may contain any device key
    for (const key of KEYS) {
      for (const line of logged) {
        expect(line).not.toContain(key);
      }
    }
    // Log lines should identify devices by label
    const hasDeviceLabel = logged.some(l => l.includes('device 1') || l.includes('device 2'));
    expect(hasDeviceLabel).toBe(true);
  });

  it('is deterministic: same seed produces same lat/lng sequence', async () => {
    async function runAndCapture(): Promise<Array<{ lat: number; lng: number }>> {
      const positions: Array<{ lat: number; lng: number }> = [];
      const stub = await makeStub(async (req, res) => {
        if (req.url !== '/api/v1/device/reports') {
          req.resume();
          req.on('end', () => { res.writeHead(204); res.end('{}'); });
          return;
        }
        try {
          const data = await extractData(req);
          const gps = data.gps as { lat: number; lng: number } | undefined;
          if (gps) positions.push({ lat: gps.lat, lng: gps.lng });
        } catch {
          // ignore
        }
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
      });
      await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl });
      stub.close();
      return positions;
    }
    const a = await runAndCapture();
    const b = await runAndCapture();
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(a[i].lat).toBeCloseTo(b[i].lat, 8);
      expect(a[i].lng).toBeCloseTo(b[i].lng, 8);
    }
  });
});
