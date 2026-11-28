import { AiResult } from "@pothole/shared";

/** JSON schema given to providers' structured-output modes. Bounds are checked later by Zod. */
export const AI_RESULT_JSON_SCHEMA = {
  type: "object",
  properties: {
    isPothole: { type: "boolean" },
    confidence: { type: "number", description: "0 to 1: how sure you are about isPothole" },
    damageType: { type: "string", enum: AiResult.shape.damageType.options },
    visualSeverity: { type: "string", enum: AiResult.shape.visualSeverity.options },
    photoQuality: { type: "string", enum: AiResult.shape.photoQuality.options },
    description: { type: "string", description: "One short sentence" },
  },
  required: ["isPothole", "confidence", "damageType", "visualSeverity", "photoQuality", "description"],
  additionalProperties: false,
} as const;
