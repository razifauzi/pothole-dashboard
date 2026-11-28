import type { ErrorRequestHandler } from "express";
import multer from "multer";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields } });
    return;
  }
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Photo exceeds 2 MB" } });
      return;
    }
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: err.message, fields: { [err.field ?? "photo"]: err.message } },
    });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Malformed JSON body" } });
    return;
  }
  // Other body-parser client errors (e.g. entity.too.large, unsupported charset): must be 4xx, devices retry 5xx.
  if (err?.expose && err.status >= 400 && err.status < 500) {
    if (err.status === 413) {
      res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" } });
      return;
    }
    res.status(err.status).json({ error: { code: "VALIDATION_ERROR", message: err.message } });
    return;
  }
  logger.error({ err }, "unhandled error");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
};
