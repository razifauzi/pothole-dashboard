import { createHash, randomBytes } from "node:crypto";

export function generateDeviceKey(): string {
  return randomBytes(32).toString("base64url");
}

/** Keys are looked up by hash, so the plaintext key is never stored or compared directly. */
export function hashDeviceKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
