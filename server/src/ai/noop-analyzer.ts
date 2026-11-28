import { PermanentAiError, type AnalyzeOutput, type VisionAnalyzer } from "./analyzer";

/** Used when AI_PROVIDER=none: every analysis fails at once (→ aiVerdict UNAVAILABLE), no API calls. */
export class NoopAnalyzer implements VisionAnalyzer {
  readonly provider = "none";
  readonly model = "none";

  async analyze(): Promise<AnalyzeOutput> {
    throw new PermanentAiError("AI verification is disabled (AI_PROVIDER=none)");
  }
}
