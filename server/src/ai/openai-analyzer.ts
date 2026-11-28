import type OpenAI from "openai";
import type { ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";
import { ai } from "../config/ai";
import { parseAiResult, type AnalyzeInput, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";
import { AI_RESULT_JSON_SCHEMA } from "./json-schema";
import { SYSTEM_PROMPT, describeContext } from "./prompt";

export type OpenAIReasoningEffort = "none" | "minimal" | "low" | "medium" | "high";

export interface OpenAIAnalyzerOptions {
  client: Pick<OpenAI, "responses">;
  model: string;
  reasoningEffort: OpenAIReasoningEffort;
}

export class OpenAIAnalyzer implements VisionAnalyzer {
  readonly provider = "openai";
  readonly model: string;
  private readonly client: Pick<OpenAI, "responses">;
  private readonly reasoningEffort: OpenAIReasoningEffort;

  constructor(opts: OpenAIAnalyzerOptions) {
    this.client = opts.client;
    this.model = opts.model;
    this.reasoningEffort = opts.reasoningEffort;
  }

  async analyze(input: AnalyzeInput): Promise<AnalyzeOutput> {
    const body: ResponseCreateParamsNonStreaming = {
      model: this.model,
      instructions: SYSTEM_PROMPT,
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: describeContext(input.context) },
            {
              type: "input_image",
              detail: "low",
              image_url: `data:${input.mimeType};base64,${input.image.toString("base64")}`,
            },
          ],
        },
      ],
      text: { format: { type: "json_schema", name: "pothole_check", strict: true, schema: AI_RESULT_JSON_SCHEMA } },
      reasoning: { effort: this.reasoningEffort },
      max_output_tokens: ai.request.maxOutputTokens,
      store: false,
    };

    const res = await this.client.responses.create(body);
    if (res.status !== "completed") {
      throw new Error(`OpenAI response ${res.status}: ${res.incomplete_details?.reason ?? "unknown reason"}`);
    }
    const usage = {
      inputTokens: res.usage?.input_tokens ?? 0,
      outputTokens: res.usage?.output_tokens ?? 0,
      reasoningTokens: res.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    };
    return {
      result: parseAiResult(res.output_text),
      usage,
      raw: { id: res.id, model: res.model, status: res.status, usage: res.usage ?? null, output_text: res.output_text },
    };
  }
}
