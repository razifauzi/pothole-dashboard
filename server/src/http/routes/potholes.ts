import { PotholeListQuery, type AuditListResponse } from "@pothole/shared";
import { Router } from "express";
import { getPotholeDetail, listAudit, listPotholes } from "../../portal/pothole-queries";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

export function potholesRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps));

  router.get("/", async (req, res) => {
    const query = parseOr400(PotholeListQuery, req.query);
    res.json(await listPotholes(deps.prisma, currentUser(res), query));
  });

  router.get("/:id", async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    res.json(await getPotholeDetail(deps.prisma, currentUser(res), id));
  });

  router.get("/:id/audit", async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    res.json({ items: await listAudit(deps.prisma, currentUser(res), id) } satisfies AuditListResponse);
  });

  return router;
}
