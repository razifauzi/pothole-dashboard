import type { LiveEvent } from "@pothole/shared";
import { logger } from "../lib/logger";

export interface BusMessage {
  event: LiveEvent;
  /** CREW users allowed to receive it. ADMIN connections receive every event. */
  crewIds: readonly string[];
}

export type BusListener = (message: BusMessage) => void;

/** In-process fan-out for SSE. Plan 2's AI worker publishes `ai.analyzed` through the same instance (AppDeps.events). */
export class EventBus {
  private readonly listeners = new Set<BusListener>();

  publish(event: LiveEvent, crewIds: readonly string[] = []): void {
    const message: BusMessage = { event, crewIds };
    for (const listener of this.listeners) {
      try {
        listener(message);
      } catch (err) {
        logger.warn({ err }, "event listener failed");
      }
    }
  }

  subscribe(listener: BusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get size(): number {
    return this.listeners.size;
  }
}
