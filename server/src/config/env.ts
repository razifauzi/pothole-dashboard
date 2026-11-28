import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3000),
  PHOTO_DIR: z.string().default("./data/photos"),
  LOG_LEVEL: z.string().default("info"),
  DEVICE_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(60),
});

export type Env = z.infer<typeof Env>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return Env.parse(source);
}
