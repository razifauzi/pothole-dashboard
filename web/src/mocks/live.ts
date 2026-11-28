import type { LiveEvent } from "@pothole/shared";
import { simulateReport } from "./db";
import { mockDb } from "./instance";
import { createRand } from "./random";

export const MOCK_REPORT_INTERVAL_MS = 20_000;

type Listener = (event: LiveEvent) => void;
const listeners = new Set<Listener>();
const rand = createRand(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;

export function emitMockEvent(event: LiveEvent): void {
  for (const listener of listeners) listener(event);
}

/** Mock stand-in for the SSE stream; a device "reports" a pothole every 20 s while someone listens. */
export function subscribeMockEvents(listener: Listener): () => void {
  listeners.add(listener);
  timer ??= setInterval(() => emitMockEvent(simulateReport(mockDb, rand, Date.now())), MOCK_REPORT_INTERVAL_MS);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
