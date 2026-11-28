import { LIVE_EVENT_TYPES, LiveEvent } from "@pothole/shared";
import { API_BASE } from "@/api/client";
import { USE_MOCKS } from "@/config";

export interface StreamHandlers {
  onOpen(): void;
  onEvent(event: LiveEvent): void;
  onError(): void;
}
/** Opens the live stream and returns a function that closes it. */
export type OpenStream = (handlers: StreamHandlers) => () => void;

function parseData(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function openServerStream(handlers: StreamHandlers): () => void {
  const source = new EventSource(`${API_BASE}/events`, { withCredentials: true });
  source.onopen = () => handlers.onOpen();
  source.onerror = () => handlers.onError(); // EventSource keeps retrying; onopen fires when it is back
  for (const type of LIVE_EVENT_TYPES) {
    source.addEventListener(type, (message) => {
      const parsed = LiveEvent.safeParse({ type, data: parseData((message as MessageEvent<string>).data) });
      if (parsed.success) handlers.onEvent(parsed.data);
    });
  }
  return () => source.close();
}

function openMockStream(handlers: StreamHandlers): () => void {
  let unsubscribe: (() => void) | null = null;
  let closed = false;
  void import("@/mocks/live").then(({ subscribeMockEvents }) => {
    if (closed) return;
    unsubscribe = subscribeMockEvents(handlers.onEvent);
    handlers.onOpen();
  });
  return () => {
    closed = true;
    unsubscribe?.();
  };
}

export const openEventStream: OpenStream = (handlers) => (USE_MOCKS ? openMockStream(handlers) : openServerStream(handlers));
