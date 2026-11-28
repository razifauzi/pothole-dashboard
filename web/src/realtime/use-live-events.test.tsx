import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenStream, StreamHandlers } from "./event-stream";
import { POLL_INTERVAL_MS, useLiveEvents } from "./use-live-events";

const ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

function setup(onReportCreated = vi.fn()) {
  let handlers!: StreamHandlers;
  const close = vi.fn();
  const openStream: OpenStream = (h) => {
    handlers = h;
    return close;
  };
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useLiveEvents({ openStream, onReportCreated }), { wrapper });
  return { handlers: () => handlers, close, invalidate, hook, onReportCreated };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("useLiveEvents", () => {
  it("refreshes potholes and stats and reports new reports", () => {
    const { handlers, invalidate, onReportCreated } = setup();
    const event = { type: "report.created" as const, data: { reportId: ID, potholeId: ID, isNewPothole: true, severityLevel: "HIGH" as const } };
    act(() => handlers().onEvent(event));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["potholes"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stats"] });
    expect(onReportCreated).toHaveBeenCalledWith(event);
  });

  it("polls every 30 s while the stream is down and stops when it reconnects", () => {
    vi.useFakeTimers();
    const { handlers, invalidate } = setup();
    act(() => handlers().onError());
    act(() => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS);
    });
    expect(invalidate).toHaveBeenCalledTimes(2);
    act(() => handlers().onOpen());
    act(() => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS * 3);
    });
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("closes the stream on unmount", () => {
    const { close, hook } = setup();
    hook.unmount();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
