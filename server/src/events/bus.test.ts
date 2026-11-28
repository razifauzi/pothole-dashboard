import { describe, expect, it, vi } from "vitest";
import { EventBus } from "./bus";

const ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const event = { type: "pothole.updated" as const, data: { potholeId: ID, status: "VERIFIED" as const } };

describe("EventBus", () => {
  it("delivers events with their crew audience until unsubscribed", () => {
    const bus = new EventBus();
    const listener = vi.fn();
    const unsubscribe = bus.subscribe(listener);
    bus.publish(event, ["crew-1"]);
    expect(listener).toHaveBeenCalledWith({ event, crewIds: ["crew-1"] });
    unsubscribe();
    bus.publish(event);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(bus.size).toBe(0);
  });

  it("keeps delivering when one listener throws", () => {
    const bus = new EventBus();
    const good = vi.fn();
    bus.subscribe(() => {
      throw new Error("boom");
    });
    bus.subscribe(good);
    bus.publish(event);
    expect(good).toHaveBeenCalledWith({ event, crewIds: [] });
  });
});
