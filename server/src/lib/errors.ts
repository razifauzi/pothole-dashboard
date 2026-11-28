import type { z } from "zod";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export function validationError(fields: Record<string, string>, message = "Invalid request"): AppError {
  return new AppError(400, "VALIDATION_ERROR", message, fields);
}

export function zodFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    fields[key] ??= issue.message;
  }
  return fields;
}

export function notFound(what: string): AppError {
  return new AppError(404, "NOT_FOUND", `${what} not found`);
}
