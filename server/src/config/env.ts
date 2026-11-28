import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3000),
  PHOTO_DIR: z.string().default("./data/photos"),
  LOG_LEVEL: z.string().default("info"),
  DEVICE_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(60),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  COOKIE_SECURE: z.stringbool().default(true),
  LOGIN_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(5),
  SSE_KEEPALIVE_MS: z.coerce.number().int().positive().default(25_000),
  TIMEZONE: z.string().default("Asia/Kuala_Lumpur"),
  WEB_DIST_DIR: z.string().min(1).optional(),
});

export type Env = z.infer<typeof Env>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return Env.parse(source);
}
