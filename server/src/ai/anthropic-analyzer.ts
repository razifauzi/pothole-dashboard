import type Anthropic from "@anthropic-ai/sdk";
import { ai } from "../config/ai";
import { parseAiResult, type AnalyzeInput, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";
import { AI_RESULT_JSON_SCHEMA } from "./json-schema";
import { SYSTEM_PROMPT, describeContext } from "./prompt";

export interface AnthropicAnalyzerOptions {
  client: Pick<Anthropic, "messages">;
  model: string;
}

export class AnthropicAnalyzer implements VisionAnalyzer {
  readonly provider = "anthropic";
  readonly model: string;
  private readonly client: Pick<Anthropic, "messages">;

  constructor(opts: AnthropicAnalyzerOptions) {
    this.client = opts.client;
    this.model = opts.model;
  }

  async analyze(input: AnalyzeInput): Promise<AnalyzeOutput> {
    const body: Anthropic.MessageCreateParamsNonStreaming = {
      model: this.model,
      max_tokens: ai.request.maxOutputTokens,
      system: SYSTEM_PROMPT,
      thinking: { type: "disabled" },
      output_config: { effort: "low", format: { type: "json_schema", schema: AI_RESULT_JSON_SCHEMA as { [key: string]: unknown } } },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: input.mimeType, data: input.image.toString("base64") } },
            { type: "text", text: describeContext(input.context) },
          ],
        },
      ],
    };

    const res = await this.client.messages.create(body);
    if (res.stop_reason !== "end_turn") {
      throw new Error(`Anthropic response stopped with ${res.stop_reason}`);
    }
    const text = res.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
    return {
      result: parseAiResult(text),
      usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
      raw: { id: res.id, model: res.model, stop_reason: res.stop_reason, usage: res.usage, text },
    };
  }
}
