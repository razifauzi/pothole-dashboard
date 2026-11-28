import { randomUUID } from "node:crypto";
import { LiveEvent } from "@pothole/shared";
import { describe, expect, it, vi } from "vitest";
import { createTestDevice, makeApp } from "../helpers/app";
import { signedIn } from "../helpers/auth";
import { createZone } from "../helpers/portal";
import { postReport, reportData } from "../helpers/reports";
import { openSse } from "../helpers/sse";

const connected = (t: string) => t.includes(": connected");

describe("GET /api/v1/events", () => {
  it("requires sign-in", async () => {
    const { app } = await makeApp();
    const sse = await openSse(app);
    expect(sse.status).toBe(401);
    await sse.close();
  });

  it("streams with proxy-safe headers and sends keepalive comments", async () => {
    const { app } = await makeApp({ sseKeepaliveMs: 50 });
    const { cookie } = await signedIn(app);
    const sse = await openSse(app, cookie);
    try {
      expect(sse.status).toBe(200);
      expect(sse.headers["content-type"]).toMatch(/^text\/event-stream/);
      expect(sse.headers["cache-control"]).toBe("no-cache, no-transform");
      expect(sse.headers["x-accel-buffering"]).toBe("no");
      await sse.waitFor(connected);
      await sse.waitFor((t) => (t.match(/: keepalive\n\n/g) ?? []).length >= 2);
    } finally {
      await sse.close();
    }
  });

  it("delivers published events in SSE wire format and unsubscribes on disconnect", async () => {
    const { app, events } = await makeApp();
    const { cookie } = await signedIn(app);
    const sse = await openSse(app, cookie);
    const potholeId = randomUUID();
    await sse.waitFor(connected);
    events.publish({ type: "pothole.updated", data: { potholeId, status: "VERIFIED" } });
    const text = await sse.waitFor((t) => t.includes("event: pothole.updated"));
    expect(text).toContain(`event: pothole.updated\ndata: {"potholeId":"${potholeId}","status":"VERIFIED"}\n\n`);
    await sse.close();
    await vi.waitFor(() => expect(events.size).toBe(0));
  });

  it("sends crew only events about their own jobs", async () => {
    const { app, events } = await makeApp();
    const crew = await signedIn(app, { role: "CREW", zoneId: await createZone() });
    const sse = await openSse(app, crew.cookie);
    const [hidden, visible] = [randomUUID(), randomUUID()];
    try {
      await sse.waitFor(connected);
      events.publish({ type: "pothole.updated", data: { potholeId: hidden, status: "VERIFIED" } });
      events.publish({ type: "pothole.updated", data: { potholeId: visible, status: "IN_REPAIR" } }, [crew.user.id]);
      const text = await sse.waitFor((t) => t.includes(visible));
      expect(text).not.toContain(hidden);
    } finally {
      await sse.close();
    }
  });

  it("emits report.created once per new device report", async () => {
    const { app, events } = await makeApp();
    const { cookie } = await signedIn(app);
    const { key } = await createTestDevice();
    const sse = await openSse(app, cookie);
    try {
      await sse.waitFor(connected);
      const data = reportData({ accel: { peakG: 4 } });
      const res = await postReport(app, key, data);
      const text = await sse.waitFor((t) => t.includes("event: report.created"));
      const json = /event: report\.created\ndata: (.*)\n/.exec(text)![1]!;
      expect(LiveEvent.parse({ type: "report.created", data: JSON.parse(json) })).toEqual({
        type: "report.created",
        data: { reportId: res.body.reportId, potholeId: res.body.potholeId, isNewPothole: true, severityLevel: "CRITICAL" },
      });

      expect((await postReport(app, key, data)).status).toBe(200); // duplicate: no event
      const sentinel = randomUUID();
      events.publish({ type: "pothole.updated", data: { potholeId: sentinel, status: "NEW" } });
      const all = await sse.waitFor((t) => t.includes(sentinel));
      expect(all.match(/event: report\.created/g)).toHaveLength(1);
    } finally {
      await sse.close();
    }
  });
});
