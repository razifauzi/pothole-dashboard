import type { ReportOutcome } from './types';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

interface SendReportOpts {
  /** Delays in ms between 5xx retries. Length also determines max retry count. Default: [1000, 5000, 15000] */
  retryDelaysMs?: number[];
}

/**
 * POST a device report as multipart/form-data.
 * Respects 429 Retry-After, retries 5xx with backoff (retryDelaysMs).
 * Never retries 4xx (except 429).
 */
export async function sendReport(
  baseUrl: string,
  deviceKey: string,
  data: Record<string, unknown>,
  photo: Buffer,
  opts: SendReportOpts = {},
): Promise<ReportOutcome> {
  const retryDelays = opts.retryDelaysMs ?? [1000, 5000, 15000];
  const clientReportId = String(data.clientReportId ?? '');
  // Cap 429 retries to avoid infinite loops when the server repeatedly rate-limits.
  const max429Retries = 10;
  let rate429Count = 0;

  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    let res: Response;
    try {
      const form = new FormData();
      form.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'photo.jpg');
      form.append('data', JSON.stringify(data));
      res = await fetch(`${baseUrl}/api/v1/device/reports`, {
        method: 'POST',
        headers: { 'X-Device-Key': deviceKey },
        body: form,
      });
    } catch (err) {
      // Network error (fetch threw): retry with the same backoff as 5xx responses.
      if (attempt < retryDelays.length) {
        await sleep(retryDelays[attempt]);
        continue;
      }
      return { clientReportId, deviceKey, httpStatus: 0, error: String(err) };
    }

    if (res.status === 429) {
      if (++rate429Count > max429Retries) {
        return { clientReportId, deviceKey, httpStatus: 429, error: 'Too many 429 retries' };
      }
      // Retry-After may be a delta-seconds integer or an HTTP-date string.
      // Fall back to 5 s when the value is non-finite (e.g. HTTP-date form).
      const rawRetryAfter = Number(res.headers.get('Retry-After') ?? '5');
      const waitMs = Number.isFinite(rawRetryAfter) ? rawRetryAfter * 1000 : 5000;
      await sleep(waitMs);
      attempt--; // 429 does not count against the 5xx retry budget
      continue;
    }

    if (res.status >= 500 && attempt < retryDelays.length) {
      await sleep(retryDelays[attempt]);
      continue;
    }

    // 2xx, 4xx, or exhausted retries
    let body: Record<string, unknown> = {};
    try {
      body = await res.json() as Record<string, unknown>;
    } catch {
      // ignore parse errors on non-2xx
    }

    if (res.status >= 500) {
      return { clientReportId, deviceKey, httpStatus: res.status, error: `Server error after retries` };
    }

    return {
      clientReportId,
      deviceKey,
      httpStatus: res.status,
      reportId: body.reportId as string | undefined,
      potholeId: body.potholeId as string | undefined,
      isNewPothole: body.isNewPothole as boolean | undefined,
      error: res.status >= 400 ? String(body.error ?? res.status) : undefined,
    };
  }

  // Should never reach here
  return { clientReportId, deviceKey, httpStatus: 0, error: 'Unexpected loop exit' };
}

/** POST heartbeat JSON. Returns the HTTP status code. */
export async function sendHeartbeat(
  baseUrl: string,
  deviceKey: string,
  payload: Record<string, unknown>,
): Promise<number> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/device/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Key': deviceKey,
      },
      body: JSON.stringify(payload),
    });
    return res.status;
  } catch {
    return 0;
  }
}
