import type OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { InvalidAiOutputError, type AnalyzeInput } from "./analyzer";
import { OpenAIAnalyzer } from "./openai-analyzer";

const result = {
  isPothole: true,
  confidence: 0.91,
  damageType: "POTHOLE",
  visualSeverity: "HIGH",
  photoQuality: "GOOD",
  description: "Deep pothole in the lane.",
};

const input: AnalyzeInput = {
  image: Buffer.from([0xff, 0xd8, 0xff, 0x01]),
  mimeType: "image/jpeg",
  context: { trigger: "ACCEL_SPIKE", peakG: 2.7, speedKmh: 30, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
};

function mockClient(response: Record<string, unknown>) {
  const create = vi.fn().mockResolvedValue(response);
  return { create, client: { responses: { create } } as unknown as Pick<OpenAI, "responses"> };
}

const completed = {
  id: "resp_1",
  model: "gpt-5.4-nano-2026-03-01",
  status: "completed",
  incomplete_details: null,
  output_text: JSON.stringify(result),
  usage: { input_tokens: 180, output_tokens: 45, output_tokens_details: { reasoning_tokens: 0 } },
};

describe("OpenAIAnalyzer", () => {
  it("sends a cost-minimal request and returns the parsed result with usage", async () => {
    const { create, client } = mockClient(completed);
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });

    const out = await analyzer.analyze(input);

    expect(analyzer.provider).toBe("openai");
    expect(analyzer.model).toBe("gpt-5.4-nano");
    expect(out.result).toEqual(result);
    expect(out.usage).toEqual({ inputTokens: 180, outputTokens: 45, reasoningTokens: 0 });
    expect(out.raw).toMatchObject({ id: "resp_1", status: "completed", output_text: completed.output_text });

    const body = create.mock.calls[0][0];
    expect(body.model).toBe("gpt-5.4-nano");
    expect(body.store).toBe(false);
    expect(body.max_output_tokens).toBe(400);
    expect(body.reasoning).toEqual({ effort: "none" });
    expect(body.instructions).toMatch(/do not estimate or invent dimensions/i);
    expect(body.text.format).toMatchObject({ type: "json_schema", name: "pothole_check", strict: true });
    expect(body.text.format.schema.required).toContain("isPothole");
    const content = body.input[0].content;
    expect(content[0]).toMatchObject({ type: "input_text" });
    expect(content[0].text).toContain("peak acceleration: 2.7 g");
    expect(content[1]).toEqual({
      type: "input_image",
      detail: "low",
      image_url: `data:image/jpeg;base64,${input.image.toString("base64")}`,
    });
  });

  it("rejects an incomplete response", async () => {
    const { client } = mockClient({ ...completed, status: "incomplete", incomplete_details: { reason: "max_output_tokens" } });
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toThrow(/incomplete.*max_output_tokens/);
  });

  it("rejects output that is not a valid AiResult", async () => {
    const { client } = mockClient({ ...completed, output_text: JSON.stringify({ ...result, confidence: 3 }) });
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });

  it("rejects an empty answer (e.g. a refusal)", async () => {
    const { client } = mockClient({ ...completed, output_text: "" });
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toBeInstanceOf(InvalidAiOutputError);
  });

  it("propagates SDK errors unchanged (the worker classifies them)", async () => {
    const err = Object.assign(new Error("Unauthorized"), { status: 401 });
    const create = vi.fn().mockRejectedValue(err);
    const client = { responses: { create } } as unknown as Pick<OpenAI, "responses">;
    const analyzer = new OpenAIAnalyzer({ client, model: "gpt-5.4-nano", reasoningEffort: "none" });
    await expect(analyzer.analyze(input)).rejects.toBe(err);
  });
});
