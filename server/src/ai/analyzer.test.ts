import { describe, expect, it } from "vitest";
import { InvalidAiOutputError, PermanentAiError, describeError, isPermanentAiError, parseAiResult } from "./analyzer";

const valid = {
  isPothole: false,
  confidence: 0.8,
  damageType: "MANHOLE",
  visualSeverity: "LOW",
  photoQuality: "POOR",
  description: "Manhole cover, no pothole.",
};

describe("parseAiResult", () => {
  it("parses valid JSON text", () => {
    expect(parseAiResult(JSON.stringify(valid))).toEqual(valid);
  });

  it("throws InvalidAiOutputError on non-JSON text", () => {
    expect(() => parseAiResult("I think it is a pothole")).toThrow(InvalidAiOutputError);
    expect(() => parseAiResult("")).toThrow(InvalidAiOutputError);
  });

  it("throws InvalidAiOutputError when JSON does not match the schema", () => {
    expect(() => parseAiResult(JSON.stringify({ ...valid, confidence: 2 }))).toThrow(InvalidAiOutputError);
    expect(() => parseAiResult(JSON.stringify({ ...valid, widthCm: 30 }))).toThrow(InvalidAiOutputError);
  });
});

describe("isPermanentAiError", () => {
  it("is true for PermanentAiError and client HTTP errors", () => {
    expect(isPermanentAiError(new PermanentAiError("disabled"))).toBe(true);
    for (const status of [400, 401, 403, 404, 422]) {
      expect(isPermanentAiError(Object.assign(new Error("x"), { status }))).toBe(true);
    }
  });

  it("is false for transient and unknown errors", () => {
    expect(isPermanentAiError(new Error("network"))).toBe(false);
    expect(isPermanentAiError(new InvalidAiOutputError("bad json"))).toBe(false);
    for (const status of [408, 409, 429, 500, 503]) {
      expect(isPermanentAiError(Object.assign(new Error("x"), { status }))).toBe(false);
    }
    expect(isPermanentAiError(null)).toBe(false);
  });
});

describe("describeError", () => {
  it("redacts key-like tokens and truncates", () => {
    const err = Object.assign(new Error("Incorrect API key provided: sk-proj-****abcd. See docs."), { status: 401 });
    const text = describeError(err);
    expect(text).toBe("Error: Incorrect API key provided: [redacted-key] See docs.");
    expect(describeError(new Error("x".repeat(600)))).toHaveLength(500);
    expect(describeError("plain")).toBe("plain");
  });
});
