import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  JWT_SECRET: "test-secret-test-secret-test-secret-0123",
};

describe("loadEnv TRUST_PROXY", () => {
  it("defaults to one trusted hop", () => {
    expect(loadEnv(base).TRUST_PROXY).toBe(1);
  });

  it("parses a hop count as a number", () => {
    expect(loadEnv({ ...base, TRUST_PROXY: "2" }).TRUST_PROXY).toBe(2);
  });

  it("parses true and false as booleans", () => {
    expect(loadEnv({ ...base, TRUST_PROXY: "false" }).TRUST_PROXY).toBe(false);
    expect(loadEnv({ ...base, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
  });

  it("keeps an address list as a string", () => {
    expect(loadEnv({ ...base, TRUST_PROXY: "loopback, 10.0.0.0/8" }).TRUST_PROXY).toBe("loopback, 10.0.0.0/8");
  });
});
