import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

const base = {
  DATABASE_URL: "postgresql://x",
  JWT_SECRET: "a-valid-jwt-secret-that-is-at-least-32-chars-long",
};

describe("loadEnv AI settings", () => {
  it("defaults to AI disabled", () => {
    const env = loadEnv(base);
    expect(env.AI_PROVIDER).toBe("none");
    expect(env.AI_MODEL).toBeUndefined();
    expect(env.AI_API_KEY).toBeUndefined();
    expect(env.AI_TIMEOUT_MS).toBe(30_000);
    expect(env.AI_REASONING_EFFORT).toBe("none");
  });

  it("treats empty AI_MODEL / AI_API_KEY as unset", () => {
    const env = loadEnv({ ...base, AI_MODEL: "", AI_API_KEY: "" });
    expect(env.AI_MODEL).toBeUndefined();
    expect(env.AI_API_KEY).toBeUndefined();
  });

  it("requires AI_API_KEY when a provider is enabled", () => {
    expect(() => loadEnv({ ...base, AI_PROVIDER: "openai" })).toThrow(/AI_API_KEY/);
    expect(loadEnv({ ...base, AI_PROVIDER: "openai", AI_API_KEY: "sk-test" }).AI_PROVIDER).toBe("openai");
  });

  it("rejects unknown providers", () => {
    expect(() => loadEnv({ ...base, AI_PROVIDER: "gemini", AI_API_KEY: "k" })).toThrow();
  });
});
