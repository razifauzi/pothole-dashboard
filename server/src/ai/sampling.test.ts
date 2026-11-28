import { describe, expect, it } from "vitest";
import { shouldAnalyze } from "./sampling";

const base = { reportCount: 2, lastPhotoQuality: null, hasPending: false } as const;

describe("shouldAnalyze", () => {
  it("analyses the first report of a pothole", () => {
    expect(shouldAnalyze({ ...base, reportCount: 1 })).toBe(true);
  });

  it("analyses every 5th report", () => {
    expect([2, 3, 4, 5, 6, 9, 10, 15].map((reportCount) => shouldAnalyze({ ...base, reportCount }))).toEqual([
      false, false, false, true, false, false, true, true,
    ]);
  });

  it("analyses the next report after a POOR or UNUSABLE photo", () => {
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "POOR" })).toBe(true);
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "UNUSABLE" })).toBe(true);
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "GOOD" })).toBe(false);
  });

  it("does not queue a photo retry while another analysis is pending", () => {
    expect(shouldAnalyze({ ...base, lastPhotoQuality: "POOR", hasPending: true })).toBe(false);
  });
});
