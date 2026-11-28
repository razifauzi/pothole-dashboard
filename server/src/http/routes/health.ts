import { Router } from "express";
import type { AppDeps } from "../app";

export function healthRouter(deps: AppDeps): Router {
  const router = Router();
  router.get("/health", async (_req, res) => {
    try {
      await deps.prisma.$queryRaw`SELECT 1`;
      res.json({ status: "ok", db: "ok" });
    } catch {
      res.status(503).json({ status: "error", db: "down" });
    }
  });
  return router;
}
