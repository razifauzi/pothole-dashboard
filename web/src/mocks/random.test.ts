import { z } from "zod";
import { describe, expect, it } from "vitest";
import { createRand, pick, seededUuid } from "./random";
import { pointInPolygon, rectPolygon } from "./geo";

describe("createRand", () => {
  it("is deterministic for a seed and stays in [0, 1)", () => {
    const a = createRand(42);
    const b = createRand(42);
    const values = Array.from({ length: 100 }, () => a());
    expect(values).toEqual(Array.from({ length: 100 }, () => b()));
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
  });
});

describe("seededUuid", () => {
  it("produces valid, repeatable v4 uuids", () => {
    const id = seededUuid(createRand(7));
    expect(z.uuid().safeParse(id).success).toBe(true);
    expect(seededUuid(createRand(7))).toBe(id);
  });
});

describe("pick", () => {
  it("returns an element of the list", () => {
    expect(["a", "b", "c"]).toContain(pick(createRand(1), ["a", "b", "c"]));
  });
});

describe("pointInPolygon", () => {
  const square = rectPolygon(101.68, 3.13, 101.72, 3.17);
  it("detects points inside and outside", () => {
    expect(pointInPolygon(3.15, 101.7, square)).toBe(true);
    expect(pointInPolygon(3.2, 101.7, square)).toBe(false);
  });
});
