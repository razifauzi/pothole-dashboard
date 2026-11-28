import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { InvalidAiOutputError, type AnalyzeInput } from "./analyzer";
import { AnthropicAnalyzer } from "./anthropic-analyzer";

const result = {
  isPothole: false,
  confidence: 0.88,
  damageType: "SPEED_BUMP",
  visualSeverity: "LOW",
  photoQuality: "GOOD",
  description: "Painted speed bump, no pothole.",
};

const input: AnalyzeInput = {
  image: Buffer.from([0xff, 0xd8, 0xff, 0x02]),
  mimeType: "image/jpeg",
  context: { trigger: "ACCEL_SPIKE", peakG: 1.9, speedKmh: 25, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
};

const ok = {
  id: "msg_1",
  model: "claude-haiku-5-5",
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify(result) }],
  usage: { input_tokens: 300, output_tokens: 50 },
};

function mockClient(response: Record<string, unknown>) {
  const create = vi.fn().mockResolvedValue(response);
  return { create, client: { messages: { create } } as unknown as Pick<Anthropic, "messages"> };
}

describe("AnthropicAnalyzer", () => {
  it("sends a cost-minimal request and returns the parsed result with usage", async () => {
    const { create, client } = mockClient(ok);
    const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });

    const out = await analyzer.analyze(input);

    expect(analyzer.provider).toBe("anthropic");
    expect(out.result).toEqual(result);
    expect(out.usage).toEqual({ inputTokens: 300, outputTokens: 50 });
    expect(out.raw).toMatchObject({ id: "msg_1", stop_reason: "end_turn" });

    const body = create.mock.calls[0][0];
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.max_tokens).toBe(400);
    expect(body.thinking).toEqual({ type: "disabled" });
    expect(body.output_config.effort).toBe("low");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.additionalProperties).toBe(false);
    expect(body.system).toMatch(/do not estimate or invent dimensions/i);
    const content = body.messages[0].content;
    expect(content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: input.image.toString("base64") },
    });
    expect(content[1].type).toBe("text");
    expect(content[1].text).toContain("speed: 25 km/h");
  });

  it("rejects a refusal or truncated answer", async () => {
    for (const stop_reason of ["refusal", "max_tokens"]) {
      const { client } = mockClient({ ...ok, stop_reason });
      const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });
      await expect(analyzer.analyze(input)).rejects.toThrow(new RegExp(stop_reason));
    }
  });

  it("rejects output that is not a valid AiResult", async () => {
    const { client } = mockClient({ ...ok, content: [{ type: "text", text: "{\"isPothole\":true}" }] });
    const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });

  it("rejects a response with no text block", async () => {
    const { client } = mockClient({ ...ok, content: [] });
    const analyzer = new AnthropicAnalyzer({ client, model: "claude-haiku-5-5" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });
});
