import { z } from "zod";

/**
 * What a vision model must return for one report photo (spec section 7).
 * Anything that does not parse is treated as a failed analysis, never guessed.
 * Only `AiResult` is exported: shared/src/portal-api.ts (web branch) owns the enum names.
 */
export const AiResult = z.strictObject({
  isPothole: z.boolean(),
  confidence: z.number().min(0).max(1),
  damageType: z.enum(["POTHOLE", "CRACK", "DEPRESSION", "PATCH_FAILURE", "SPEED_BUMP", "MANHOLE", "OTHER", "NONE"]),
  visualSeverity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  photoQuality: z.enum(["GOOD", "POOR", "UNUSABLE"]),
  description: z.string().max(1000),
});
export type AiResult = z.infer<typeof AiResult>;
