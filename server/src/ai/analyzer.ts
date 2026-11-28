import { AiResult } from "@pothole/shared";

/** Sensor readings sent with the photo as context (spec section 7). */
export interface SensorContext {
  trigger: string;
  peakG: number | null;
  speedKmh: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  depthCm: number | null;
  measurementMethod: string | null;
}

export interface AnalyzeInput {
  /** Already downscaled JPEG (see prepareImage). */
  image: Buffer;
  mimeType: "image/jpeg";
  context: SensorContext;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
}

export interface AnalyzeOutput {
  result: AiResult;
  usage: AiUsage;
  /** Small JSON summary of the provider response, stored in AiAnalysis.rawResponse. */
  raw: Record<string, unknown>;
}

/** One provider adapter. Adding a provider = one file implementing this + a registry entry. */
export interface VisionAnalyzer {
  readonly provider: string;
  readonly model: string;
  analyze(input: AnalyzeInput): Promise<AnalyzeOutput>;
}

/** Retrying cannot help (AI disabled, bad request, bad key). The worker fails the job at once. */
export class PermanentAiError extends Error {
  override name = "PermanentAiError";
}

/** The model answered, but not with a valid AiResult. Retried like a transient error. */
export class InvalidAiOutputError extends Error {
  override name = "InvalidAiOutputError";
}

const PERMANENT_HTTP = new Set([400, 401, 403, 404, 422]);

/** Provider-agnostic: both SDKs' APIError classes carry a numeric `status`. */
export function isPermanentAiError(err: unknown): boolean {
  if (err instanceof PermanentAiError) return true;
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && PERMANENT_HTTP.has(status);
}

/**
 * Short, log-safe error text (stored in AiAnalysis.lastError, printed by ai:try).
 * Provider 401 messages can echo a masked key ("sk-proj-****abcd"), so key-like tokens are redacted.
 */
export function describeError(err: unknown): string {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return msg.replace(/\bsk-[A-Za-z0-9_*.-]+/g, "[redacted-key]").slice(0, 500);
}

export function parseAiResult(text: string): AiResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new InvalidAiOutputError("Model output is not JSON");
  }
  const parsed = AiResult.safeParse(json);
  if (!parsed.success) {
    throw new InvalidAiOutputError(`Model output does not match AiResult: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  }
  return parsed.data;
}
