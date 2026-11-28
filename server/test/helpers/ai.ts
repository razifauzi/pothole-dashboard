import type { AiResult } from "@pothole/shared";
import type { AnalyzeInput, AnalyzeOutput, VisionAnalyzer } from "../../src/ai/analyzer";
import { prisma } from "./db";

export const CONFIDENT_POTHOLE: AiResult = {
  isPothole: true,
  confidence: 0.9,
  damageType: "POTHOLE",
  visualSeverity: "MEDIUM",
  photoQuality: "GOOD",
  description: "Pothole in the lane.",
};

/** Deterministic analyzer for tests. `behaviour(callNumber)` returns a result or an Error to throw. */
export class FakeAnalyzer implements VisionAnalyzer {
  readonly provider = "fake";
  readonly model = "fake-1";
  readonly calls: AnalyzeInput[] = [];

  constructor(private readonly behaviour: (call: number) => AiResult | Error) {}

  async analyze(input: AnalyzeInput): Promise<AnalyzeOutput> {
    this.calls.push(input);
    const r = this.behaviour(this.calls.length);
    if (r instanceof Error) throw r;
    return { result: r, usage: { inputTokens: 100, outputTokens: 20 }, raw: { fake: true } };
  }
}

export const returning = (o: Partial<AiResult> = {}) => new FakeAnalyzer(() => ({ ...CONFIDENT_POTHOLE, ...o }));
export const failing = (err: Error = new Error("provider down")) => new FakeAnalyzer(() => err);

/** Skip the backoff wait: make every pending analysis due now. */
export async function makeAllDue() {
  await prisma.aiAnalysis.updateMany({ where: { status: "PENDING" }, data: { nextAttemptAt: new Date(Date.now() - 1_000) } });
}
