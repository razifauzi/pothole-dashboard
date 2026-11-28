import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sendReport, sendHeartbeat } from '../src/http-client';

type StubResponse = { status: number; body?: unknown; headers?: Record<string, string> };

async function makeStub(responses: StubResponse[]): Promise<{
  baseUrl: string;
  calls: Array<{ method: string; path: string; authHeader: string | undefined }>;
  close: () => void;
}> {
  let callIndex = 0;
  const calls: Array<{ method: string; path: string; authHeader: string | undefined }> = [];

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const r = responses[Math.min(callIndex, responses.length - 1)];
    callIndex++;
    calls.push({
      method: req.method ?? '',
      path: req.url ?? '',
      authHeader: req.headers['x-device-key'] as string | undefined,
    });
    // Drain body before responding
    req.resume();
    req.on('end', () => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...r.headers,
      };
      res.writeHead(r.status, headers);
      res.end(r.body != null ? JSON.stringify(r.body) : '{}');
    });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    calls,
    close: () => server.close(),
  };
}

const ZERO_DELAYS = [0, 0, 0];
const FAKE_PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0]); // minimal JPEG magic bytes

describe('sendReport', () => {
  it('returns status 201 and body on success', async () => {
    const stub = await makeStub([{
      status: 201,
      body: { reportId: 'r1', potholeId: 'p1', isNewPothole: true },
    }]);
    const result = await sendReport(
      stub.baseUrl, 'key-abc',
      { clientReportId: '00000000-0000-4000-8000-000000000001', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(201);
    expect(result.reportId).toBe('r1');
    expect(stub.calls[0].path).toBe('/api/v1/device/reports');
    expect(stub.calls[0].authHeader).toBe('key-abc');
  });

  it('returns status 200 for duplicate clientReportId', async () => {
    const stub = await makeStub([{
      status: 200,
      body: { reportId: 'r1', potholeId: 'p1', isNewPothole: false },
    }]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000002', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(200);
    expect(result.isNewPothole).toBe(false);
  });

  it('respects Retry-After on 429 and retries', async () => {
    const stub = await makeStub([
      { status: 429, headers: { 'Retry-After': '0' } },
      { status: 201, body: { reportId: 'r2', potholeId: 'p2', isNewPothole: true } },
    ]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000003', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(201);
    expect(stub.calls).toHaveLength(2);
  });

  it('retries on 5xx and returns 201 on third attempt', async () => {
    const stub = await makeStub([
      { status: 503 },
      { status: 503 },
      { status: 201, body: { reportId: 'r3', potholeId: 'p3', isNewPothole: true } },
    ]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000004', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(201);
    expect(stub.calls).toHaveLength(3);
  });

  it('returns error after exhausting 5xx retries', async () => {
    const stub = await makeStub([{ status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }]);
    const result = await sendReport(
      stub.baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000005', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    stub.close();
    expect(result.httpStatus).toBe(503);
    expect(result.error).toBeDefined();
  });

  it('retries on network error (connection dropped), succeeds on a later attempt', async () => {
    // The first connection is dropped immediately (socket destroyed without a response),
    // which causes fetch to throw. The second attempt returns 201.
    // This verifies that network errors use the same retry path as 5xx responses.
    let attemptCount = 0;
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      attemptCount++;
      req.resume();
      if (attemptCount === 1) {
        // Drop the connection to force a network error on the first attempt.
        req.socket?.destroy();
        return;
      }
      req.on('end', () => {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reportId: 'r-retry', potholeId: 'p-retry', isNewPothole: true }));
      });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    const result = await sendReport(
      baseUrl, 'k1',
      { clientReportId: '00000000-0000-4000-8000-000000000006', trigger: 'ACCEL_SPIKE', gps: { lat: 3.0, lng: 101.0 } },
      FAKE_PHOTO,
      { retryDelaysMs: ZERO_DELAYS },
    );
    server.close();
    // The retry succeeded: final status is 201.
    expect(result.httpStatus).toBe(201);
    expect(result.reportId).toBe('r-retry');
    // At least 2 attempts: 1 dropped + 1 success.
    expect(attemptCount).toBeGreaterThanOrEqual(2);
  });
});

describe('sendHeartbeat', () => {
  it('POSTs to /api/v1/device/heartbeat and returns 204', async () => {
    const stub = await makeStub([{ status: 204 }]);
    const status = await sendHeartbeat(stub.baseUrl, 'hb-key', {});
    stub.close();
    expect(status).toBe(204);
    expect(stub.calls[0].path).toBe('/api/v1/device/heartbeat');
    expect(stub.calls[0].authHeader).toBe('hb-key');
  });
});
