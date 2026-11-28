import { describe, expect, it } from "vitest";
import { AiResult } from "./ai-result";

const valid = {
  isPothole: true,
  confidence: 0.92,
  damageType: "POTHOLE",
  visualSeverity: "HIGH",
  photoQuality: "GOOD",
  description: "Deep pothole in the left wheel track.",
};

describe("AiResult", () => {
  it("accepts a valid result", () => {
    expect(AiResult.parse(valid)).toEqual(valid);
  });

  it("rejects confidence outside 0..1", () => {
    expect(AiResult.safeParse({ ...valid, confidence: 1.5 }).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, confidence: -0.1 }).success).toBe(false);
  });

  it("rejects unknown enum values", () => {
    expect(AiResult.safeParse({ ...valid, damageType: "CRATER" }).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, photoQuality: "OK" }).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, visualSeverity: "EXTREME" }).success).toBe(false);
  });

  it("rejects missing fields and extra fields", () => {
    const { description: _d, ...missing } = valid;
    expect(AiResult.safeParse(missing).success).toBe(false);
    expect(AiResult.safeParse({ ...valid, lengthCm: 40 }).success).toBe(false);
  });

  it("rejects an over-long description", () => {
    expect(AiResult.safeParse({ ...valid, description: "x".repeat(1001) }).success).toBe(false);
  });
});
