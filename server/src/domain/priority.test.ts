import { describe, expect, it } from "vitest";
import { computePriority } from "./priority";

const now = new Date("2026-11-28T00:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe("computePriority", () => {
  it("scores a fresh low-severity single report", () => {
    // 40*0.25 + 20*log2(2)/log2(11) + 0 + 0 + 10*0.5 = 10 + 5.78 + 5 = 20.8
    expect(
      computePriority({ severityLevel: "LOW", reportCount: 1, areaCm2: null, firstReportedAt: now, aiVerdict: "PENDING", now }),
    ).toBe(20.8);
  });

  it("reaches 100 when every factor is saturated", () => {
    expect(
      computePriority({
        severityLevel: "CRITICAL",
        reportCount: 10,
        areaCm2: 5000,
        firstReportedAt: daysAgo(45),
        aiVerdict: "CONFIRMED",
        now,
      }),
    ).toBe(100);
  });

  it("caps the report-count contribution at the saturation point", () => {
    const base = { severityLevel: "HIGH" as const, areaCm2: 100, firstReportedAt: now, aiVerdict: "PENDING" as const, now };
    expect(computePriority({ ...base, reportCount: 50 })).toBe(computePriority({ ...base, reportCount: 10 }));
  });

  it("ranks AI-confirmed 10 points above suspected false", () => {
    const base = { severityLevel: "MEDIUM" as const, reportCount: 3, areaCm2: 500, firstReportedAt: daysAgo(3), now };
    const confirmed = computePriority({ ...base, aiVerdict: "CONFIRMED" });
    const suspected = computePriority({ ...base, aiVerdict: "SUSPECTED_FALSE" });
    expect(Math.round((confirmed - suspected) * 10) / 10).toBe(10);
  });
});
