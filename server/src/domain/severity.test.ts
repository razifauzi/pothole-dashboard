import { describe, expect, it } from "vitest";
import { computeSeverity, levelFor, maxSeverity, speedFactor } from "./severity";

describe("speedFactor", () => {
  it("is 1 when speed is unknown", () => {
    expect(speedFactor(undefined)).toBe(1);
    expect(speedFactor(null)).toBe(1);
  });
  it("normalises to the 30 km/h reference", () => {
    expect(speedFactor(30)).toBe(1);
    expect(speedFactor(60)).toBe(0.5);
    expect(speedFactor(20)).toBe(1.5);
  });
  it("clamps between 0.5 and 2", () => {
    expect(speedFactor(120)).toBe(0.5);
    expect(speedFactor(5)).toBe(2);
    expect(speedFactor(0)).toBe(2);
  });
});

describe("levelFor", () => {
  it("maps score boundaries to levels", () => {
    expect(levelFor(1.49)).toBe("LOW");
    expect(levelFor(1.5)).toBe("MEDIUM");
    expect(levelFor(2.5)).toBe("HIGH");
    expect(levelFor(3.5)).toBe("CRITICAL");
  });
});

describe("computeSeverity", () => {
  it("adjusts peak g by speed", () => {
    expect(computeSeverity(2.7, 30)).toEqual({ score: 2.7, level: "HIGH" });
    expect(computeSeverity(2.7, 60)).toEqual({ score: 1.35, level: "LOW" });
    expect(computeSeverity(2.7, 15)).toEqual({ score: 5.4, level: "CRITICAL" });
  });
  it("returns LOW with score 0 when peak g is missing", () => {
    expect(computeSeverity(undefined, 30)).toEqual({ score: 0, level: "LOW" });
  });
});

describe("maxSeverity", () => {
  it("returns the more severe level", () => {
    expect(maxSeverity("LOW", "HIGH")).toBe("HIGH");
    expect(maxSeverity("CRITICAL", "MEDIUM")).toBe("CRITICAL");
  });
});
