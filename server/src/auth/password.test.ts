import { describe, expect, it } from "vitest";
import { BCRYPT_COST, burnPasswordCheck, hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("hashes with bcrypt cost 12 and verifies", async () => {
    expect(BCRYPT_COST).toBe(12);
    const hash = await hashPassword("correct horse");
    expect(hash).toMatch(/^\$2b\$12\$/);
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong horse", hash)).toBe(false);
  });

  it("burns a comparison for unknown users without throwing", async () => {
    await expect(burnPasswordCheck("anything")).resolves.toBeUndefined();
  });
});
