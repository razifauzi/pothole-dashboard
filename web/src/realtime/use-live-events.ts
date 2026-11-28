import type { LiveEvent } from "@pothole/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { queryKeys } from "@/api/query-keys";
import { openEventStream, type OpenStream } from "./event-stream";

export const POLL_INTERVAL_MS = 30_000;

export type ReportCreatedEvent = Extract<LiveEvent, { type: "report.created" }>;

export interface UseLiveEventsOptions {
  openStream?: OpenStream;
  onReportCreated?: (event: ReportCreatedEvent) => void;
}

/** Mount once (AppShell). Keeps pothole lists, details and dashboard stats fresh. */
export function useLiveEvents({ openStream = openEventStream, onReportCreated }: UseLiveEventsOptions = {}): void {
  const queryClient = useQueryClient();
  const onReportRef = useRef(onReportCreated);
  onReportRef.current = onReportCreated;

  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | undefined;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.potholes.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    };
    const stopPolling = () => {
      if (poll !== undefined) clearInterval(poll);
      poll = undefined;
    };
    const close = openStream({
      onOpen: stopPolling,
      onError: () => {
        poll ??= setInterval(refresh, POLL_INTERVAL_MS);
      },
      onEvent: (event) => {
        refresh();
        if (event.type === "report.created") onReportRef.current?.(event);
      },
    });
    return () => {
      close();
      stopPolling();
    };
  }, [openStream, queryClient]);
}
