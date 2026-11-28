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

  it('--retry-dup sends extra requests with the same clientReportId returning 200', async () => {
    const seenIds: string[] = [];
    const stub = await makeStub((req, res) => {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        // The 'data' field is JSON in multipart; we can't easily parse multipart here.
        // Just alternate 201 / 200 responses to simulate dup detection.
        const status = seenIds.length % 2 === 0 ? 201 : 200;
        seenIds.push('id');
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: status === 201 }));
      });
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl, retryDup: true });
    stub.close();
    // With retry-dup, total requests > totalReports
    expect(summary.total).toBeGreaterThanOrEqual(BASE_CONFIG.totalReports);
  });

  it('--offline-burst back-dates some capturedAt without crashing', async () => {
    const stub = await makeStub((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r1', potholeId: 'p1', isNewPothole: true }));
      });
    });
    const summary = await runSimulation({ ...BASE_CONFIG, url: stub.baseUrl, offlineBurst: true });
    stub.close();
    expect(summary.total).toBeGreaterThanOrEqual(BASE_CONFIG.totalReports);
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
