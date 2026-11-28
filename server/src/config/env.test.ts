import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

const base = { DATABASE_URL: "postgresql://x", JWT_SECRET: "k".repeat(32) };

describe("loadEnv", () => {
  it("applies portal defaults", () => {
    const env = loadEnv(base);
    expect(env).toMatchObject({
      COOKIE_SECURE: true,
      LOGIN_RATE_LIMIT_PER_MIN: 5,
      SSE_KEEPALIVE_MS: 25_000,
      TIMEZONE: "Asia/Kuala_Lumpur",
    });
    expect(env.WEB_DIST_DIR).toBeUndefined();
  });

  it("turns the Secure cookie flag off for local http", () => {
    expect(loadEnv({ ...base, COOKIE_SECURE: "false" }).COOKIE_SECURE).toBe(false);
  });

  it("requires a JWT secret of at least 32 characters", () => {
    expect(() => loadEnv({ ...base, JWT_SECRET: "short" })).toThrow(/JWT_SECRET/);
  });
});
