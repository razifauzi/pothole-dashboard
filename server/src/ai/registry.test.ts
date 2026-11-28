import { describe, expect, it } from "vitest";
import { PermanentAiError } from "./analyzer";
import { AnthropicAnalyzer } from "./anthropic-analyzer";
import { NoopAnalyzer } from "./noop-analyzer";
import { OpenAIAnalyzer } from "./openai-analyzer";
import { createAnalyzer, resolveAiConfig } from "./registry";

const env = {
  AI_PROVIDER: "none" as const,
  AI_MODEL: undefined,
  AI_API_KEY: undefined,
  AI_TIMEOUT_MS: 30_000,
  AI_REASONING_EFFORT: "none" as const,
};

describe("resolveAiConfig", () => {
  it("fills the cost-first default model per provider", () => {
    expect(resolveAiConfig({ ...env, AI_PROVIDER: "openai", AI_API_KEY: "k" }).model).toBe("gpt-5.4-nano");
    expect(resolveAiConfig({ ...env, AI_PROVIDER: "anthropic", AI_API_KEY: "k" }).model).toBe("claude-haiku-5-5");
    expect(resolveAiConfig(env).model).toBe("none");
  });

  it("keeps an explicit AI_MODEL", () => {
    expect(resolveAiConfig({ ...env, AI_PROVIDER: "openai", AI_API_KEY: "k", AI_MODEL: "gpt-5.4-mini" }).model).toBe("gpt-5.4-mini");
  });
});

describe("createAnalyzer", () => {
  it("returns a NoopAnalyzer that fails permanently when AI is disabled", async () => {
    const analyzer = createAnalyzer(resolveAiConfig(env));
    expect(analyzer).toBeInstanceOf(NoopAnalyzer);
    expect(analyzer.provider).toBe("none");
    await expect(
      analyzer.analyze({
        image: Buffer.alloc(1),
        mimeType: "image/jpeg",
        context: { trigger: "MANUAL", peakG: null, speedKmh: null, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
      }),
    ).rejects.toBeInstanceOf(PermanentAiError);
  });

  it("builds the OpenAI and Anthropic adapters without calling the network", () => {
    const openai = createAnalyzer(resolveAiConfig({ ...env, AI_PROVIDER: "openai", AI_API_KEY: "sk-test" }));
    expect(openai).toBeInstanceOf(OpenAIAnalyzer);
    expect(openai.model).toBe("gpt-5.4-nano");
    const anthropic = createAnalyzer(resolveAiConfig({ ...env, AI_PROVIDER: "anthropic", AI_API_KEY: "sk-ant-test" }));
    expect(anthropic).toBeInstanceOf(AnthropicAnalyzer);
  });

  it("refuses to build a real adapter without a key", () => {
    expect(() => createAnalyzer(resolveAiConfig({ ...env, AI_PROVIDER: "openai" }))).toThrow(/AI_API_KEY/);
  });
});
