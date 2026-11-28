import { z } from "zod";
import { notFound, validationError, zodFields } from "../lib/errors";

/** Parse with a shared contract schema; failures become 400 VALIDATION_ERROR with per-field messages. */
export function parseOr400<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw validationError(zodFields(result.error), "Please check the highlighted fields");
  return result.data;
}

const Uuid = z.uuid();

/** Route ids that are not UUIDs cannot exist: answer 404 instead of querying. */
export function parseId(raw: unknown, what: string): string {
  const result = Uuid.safeParse(raw);
  if (!result.success) throw notFound(what);
  return result.data;
}
