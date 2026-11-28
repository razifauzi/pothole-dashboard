import { Router } from "express";
import { dashboardStats } from "../../portal/stats";
import type { AppDeps } from "../app";
import { requireAuth, requireRole } from "../user-auth";

export function statsRouter(deps: AppDeps): Router {
  const router = Router();
  router.get("/dashboard", requireAuth(deps), requireRole("ADMIN"), async (_req, res) => {
    res.json(await dashboardStats(deps.prisma, deps.timezone));
  });
  return router;
}
