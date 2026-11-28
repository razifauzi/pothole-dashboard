import { describe, expect, it } from "vitest";
import { generateDeviceKey, hashDeviceKey } from "./device-key";

describe("device keys", () => {
  it("generates unique 32-byte base64url keys", () => {
    const a = generateDeviceKey();
    const b = generateDeviceKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("hashes deterministically to 64 hex chars", () => {
    expect(hashDeviceKey("abc")).toBe(hashDeviceKey("abc"));
    expect(hashDeviceKey("abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDeviceKey("abc")).not.toBe(hashDeviceKey("abd"));
  });
});
