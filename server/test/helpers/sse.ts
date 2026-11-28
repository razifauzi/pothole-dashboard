import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

export interface SseClient {
  status: number;
  headers: http.IncomingHttpHeaders;
  /** Resolves with everything received so far once `predicate` holds. */
  waitFor(predicate: (text: string) => boolean, timeoutMs?: number): Promise<string>;
  close(): Promise<void>;
}

export async function openSse(app: Express, cookie?: string): Promise<SseClient> {
  const server = app.listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const req = http.get({ host: "127.0.0.1", port, path: "/api/v1/events", headers: cookie ? { Cookie: cookie } : {} });
  const [res] = (await once(req, "response")) as [http.IncomingMessage];

  let text = "";
  const listeners = new Set<() => void>();
  res.setEncoding("utf8");
  res.on("data", (chunk: string) => {
    text += chunk;
    for (const listener of [...listeners]) listener();
  });
  res.on("error", () => undefined); // socket reset on close()

  return {
    status: res.statusCode ?? 0,
    headers: res.headers,
    waitFor(predicate, timeoutMs = 2_000) {
      return new Promise((resolve, reject) => {
        const finish = () => {
          clearTimeout(timer);
          listeners.delete(check);
        };
        const check = () => {
          if (predicate(text)) {
            finish();
            resolve(text);
          }
        };
        const timer = setTimeout(() => {
          finish();
          reject(new Error(`SSE wait timed out; received: ${JSON.stringify(text)}`));
        }, timeoutMs);
        listeners.add(check);
        check();
      });
    },
    async close() {
      req.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
