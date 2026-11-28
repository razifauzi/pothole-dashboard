import { PotholeListQuery } from "@pothole/shared";
import { Router } from "express";
import { listPotholes } from "../../portal/pothole-queries";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseOr400 } from "../validate";

export function potholesRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps));

  router.get("/", async (req, res) => {
    const query = parseOr400(PotholeListQuery, req.query);
    res.json(await listPotholes(deps.prisma, currentUser(res), query));
  });

  return router;
}
