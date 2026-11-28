import { BulkTransitionRequest, PotholeListQuery, TransitionRequest, type AuditListResponse } from "@pothole/shared";
import { Router } from "express";
import type { EventBus } from "../../events/bus";
import { getPotholeDetail, listAudit, listPotholes } from "../../portal/pothole-queries";
import { bulkTransition, transitionPothole, type TransitionOutcome } from "../../portal/transition-pothole";
import type { AppDeps } from "../app";
import { currentUser, requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

function publishUpdated(events: EventBus, o: TransitionOutcome): void {
  events.publish({ type: "pothole.updated", data: { potholeId: o.pothole.id, status: o.pothole.status } }, o.crewIds);
}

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

  router.post("/bulk-transition", requireRole("ADMIN"), async (req, res) => {
    const body = parseOr400(BulkTransitionRequest, req.body);
    const { response, outcomes } = await bulkTransition(deps.prisma, currentUser(res), body);
    for (const o of outcomes) publishUpdated(deps.events, o);
    res.json(response);
  });

  router.post("/:id/transition", async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    const body = parseOr400(TransitionRequest, req.body);
    const outcome = await transitionPothole(deps.prisma, currentUser(res), id, body);
    publishUpdated(deps.events, outcome);
    res.json(outcome.pothole);
  });

  return router;
}
