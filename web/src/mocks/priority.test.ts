import { describe, expect, it } from "vitest";
import { priorityScore } from "./priority";

const NOW = Date.parse("2026-11-28T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

describe("priorityScore (spec §4.3)", () => {
  it("is 100 when every factor saturates", () => {
    expect(
      priorityScore({ severityLevel: "CRITICAL", reportCount: 10, areaCm2: 2000, firstReportedAt: daysAgo(30), aiVerdict: "CONFIRMED" }, NOW),
    ).toBe(100);
  });

  it("weights a fresh, single low report rejected by AI", () => {
    // 40*0.25 + 20*log2(2)/log2(11) + 0 + 0 + 0 = 10 + 5.78
    expect(
      priorityScore({ severityLevel: "LOW", reportCount: 1, areaCm2: null, firstReportedAt: daysAgo(0), aiVerdict: "SUSPECTED_FALSE" }, NOW),
    ).toBe(15.8);
  });

  it("treats pending AI as 0.5", () => {
    expect(
      priorityScore({ severityLevel: "MEDIUM", reportCount: 0, areaCm2: 1000, firstReportedAt: daysAgo(15), aiVerdict: "PENDING" }, NOW),
    ).toBe(40 * 0.5 + 15 * 0.5 + 15 * 0.5 + 10 * 0.5);
  });
});
