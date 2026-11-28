import { describe, expect, it } from "vitest";
import { AiResult } from "@pothole/shared";
import { AI_RESULT_JSON_SCHEMA } from "./json-schema";

describe("AI_RESULT_JSON_SCHEMA", () => {
  it("requires exactly the AiResult fields and forbids others", () => {
    expect(AI_RESULT_JSON_SCHEMA.type).toBe("object");
    expect(AI_RESULT_JSON_SCHEMA.additionalProperties).toBe(false);
    expect([...AI_RESULT_JSON_SCHEMA.required].sort()).toEqual(Object.keys(AiResult.shape).sort());
    expect(Object.keys(AI_RESULT_JSON_SCHEMA.properties).sort()).toEqual(Object.keys(AiResult.shape).sort());
  });

  it("uses the same enum values as the Zod schema", () => {
    const p = AI_RESULT_JSON_SCHEMA.properties;
    expect(p.damageType.enum).toEqual(AiResult.shape.damageType.options);
    expect(p.visualSeverity.enum).toEqual(AiResult.shape.visualSeverity.options);
    expect(p.photoQuality.enum).toEqual(AiResult.shape.photoQuality.options);
  });
});
