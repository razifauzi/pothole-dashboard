import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { ai } from "../config/ai";
import type { Env } from "../config/env";
import type { VisionAnalyzer } from "./analyzer";
import { AnthropicAnalyzer } from "./anthropic-analyzer";
import { NoopAnalyzer } from "./noop-analyzer";
import { OpenAIAnalyzer, type OpenAIReasoningEffort } from "./openai-analyzer";

export type AiProvider = Env["AI_PROVIDER"];

export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string | undefined;
  timeoutMs: number;
  reasoningEffort: OpenAIReasoningEffort;
}

type AiEnv = Pick<Env, "AI_PROVIDER" | "AI_MODEL" | "AI_API_KEY" | "AI_TIMEOUT_MS" | "AI_REASONING_EFFORT">;

export function resolveAiConfig(env: AiEnv): AiConfig {
  return {
    provider: env.AI_PROVIDER,
    model: env.AI_MODEL ?? ai.defaultModels[env.AI_PROVIDER],
    apiKey: env.AI_API_KEY,
    timeoutMs: env.AI_TIMEOUT_MS,
    reasoningEffort: env.AI_REASONING_EFFORT,
  };
}

function requireKey(c: AiConfig): string {
  if (!c.apiKey) throw new Error(`AI_API_KEY is required for AI_PROVIDER=${c.provider}`);
  return c.apiKey;
}

const factories: Record<AiProvider, (c: AiConfig) => VisionAnalyzer> = {
  openai: (c) =>
    new OpenAIAnalyzer({
      client: new OpenAI({ apiKey: requireKey(c), timeout: c.timeoutMs, maxRetries: ai.request.sdkMaxRetries }),
      model: c.model,
      reasoningEffort: c.reasoningEffort,
    }),
  anthropic: (c) =>
    new AnthropicAnalyzer({
      client: new Anthropic({ apiKey: requireKey(c), timeout: c.timeoutMs, maxRetries: ai.request.sdkMaxRetries }),
      model: c.model,
    }),
  none: () => new NoopAnalyzer(),
};

export function createAnalyzer(config: AiConfig): VisionAnalyzer {
  return factories[config.provider](config);
}
