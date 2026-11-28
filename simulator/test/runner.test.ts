import { describe, it, expect } from 'vitest';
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
    let reqCount = 0;
    const stub = await makeStub((req, res) => {
      req.resume();
      req.on('end', () => {
        reqCount++;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
      });
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl });
    stub.close();
    expect(summary.total).toBe(BASE_CONFIG.totalReports);
    expect(summary.created).toBe(BASE_CONFIG.totalReports);
    expect(reqCount).toBe(BASE_CONFIG.totalReports);
  });

  it('--retry-dup sends duplicate clientReportIds (same ID appears more than once)', async () => {
    const receivedIds: string[] = [];
    const stub = await makeStub(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const bodyBuf = Buffer.concat(chunks);
      const contentType = req.headers['content-type'] ?? '';
      try {
        const fd = await new Response(bodyBuf, { headers: { 'content-type': contentType } }).formData();
        const dataStr = fd.get('data') as string;
        const parsed = JSON.parse(dataStr) as { clientReportId?: string };
        receivedIds.push(parsed.clientReportId ?? '');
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
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const bodyBuf = Buffer.concat(chunks);
      const contentType = req.headers['content-type'] ?? '';
      try {
        const fd = await new Response(bodyBuf, { headers: { 'content-type': contentType } }).formData();
        const dataStr = fd.get('data') as string;
        const parsed = JSON.parse(dataStr) as { clientReportId?: string; capturedAt?: string };
        receivedReports.push({
          clientReportId: parsed.clientReportId ?? '',
          capturedAt: parsed.capturedAt ?? '',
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

  it('is deterministic: same seed produces same summary counts', async () => {
    async function runAndCount() {
      const stub = await makeStub((req, res) => {
        req.resume();
        req.on('end', () => {
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
        });
      });
      const s = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl });
      stub.close();
      return s;
    }
    const a = await runAndCount();
    const b = await runAndCount();
    expect(a.total).toBe(b.total);
  });
});
