/** AI verification tuning (spec 4.4 and 7). Cost-first defaults. */
export const ai = {
  defaultModels: { openai: "gpt-5.4-nano", anthropic: "claude-haiku-5-5", none: "none" },
  verdict: {
    confidenceThreshold: 0.7,
    /** Sensor vs visual severity this many levels apart → NEEDS_REVIEW. */
    severityMismatchLevels: 2,
  },
  sampling: { everyNthReport: 5 },
  request: { maxImagePx: 512, jpegQuality: 80, maxOutputTokens: 400, sdkMaxRetries: 1 },
  worker: {
    concurrency: 2,
    pollIntervalMs: 5_000,
    /** A claimed job is invisible to other pollers for this long (covers crashes mid-call). */
    leaseMs: 10 * 60_000,
    maxAttempts: 3,
    /** Delay after failed attempt n is retryDelaysMs[n - 1]. */
    retryDelaysMs: [60_000, 5 * 60_000],
  },
} as const;
