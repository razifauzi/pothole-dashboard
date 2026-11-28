import { PotholeStatus } from "@pothole/shared";
import { describe, expect, it } from "vitest";
import { createSeedDb, DEMO_PASSWORD } from "./seed";

const NOW = Date.parse("2026-11-28T08:00:00Z");
const db = createSeedDb(NOW);

describe("createSeedDb", () => {
  it("covers every pothole status", () => {
    for (const status of PotholeStatus.options) {
      expect(db.potholes.some((p) => p.status === status)).toBe(true);
    }
  });

  it("is deterministic so reloads keep the same ids", () => {
    expect(createSeedDb(NOW).potholes.map((p) => p.id)).toEqual(db.potholes.map((p) => p.id));
  });

  it("links three recurring potholes to fixed ones", () => {
    const recurring = db.potholes.filter((p) => p.isRecurring);
    expect(recurring).toHaveLength(3);
    for (const r of recurring) {
      expect(db.potholes.find((p) => p.id === r.previousPotholeId)?.status).toBe("FIXED");
    }
  });

  it("assigns work only to crew covering the pothole's zone", () => {
    for (const p of db.potholes.filter((x) => x.assignedToId)) {
      const crew = db.users.find((u) => u.id === p.assignedToId);
      expect(crew?.role).toBe("CREW");
      expect(crew?.zoneId).toBe(p.zoneId);
    }
  });

  it("gives every fixed pothole a proof photo note", () => {
    for (const p of db.potholes.filter((x) => x.status === "FIXED")) {
      expect(db.notes.some((n) => n.potholeId === p.id && n.photoUrl)).toBe(true);
    }
  });

  it("creates the demo accounts", () => {
    expect(db.users.filter((u) => u.role === "ADMIN").map((u) => u.email)).toEqual(["admin@demo.my"]);
    expect(db.users.filter((u) => u.role === "CREW")).toHaveLength(4);
    expect(db.users.every((u) => u.password === DEMO_PASSWORD)).toBe(true);
  });
});
