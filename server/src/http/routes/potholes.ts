import { BulkTransitionRequest, CreateNoteFields, PotholeListQuery, TransitionRequest, type AuditListResponse } from "@pothole/shared";
import { Router } from "express";
import multer from "multer";
import type { EventBus } from "../../events/bus";
import { addNote } from "../../portal/notes";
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

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 16 * 1024 },
  });

  router.post("/:id/notes", upload.single("photo"), async (req, res) => {
    const id = parseId(req.params.id, "Pothole");
    const { text } = parseOr400(CreateNoteFields, { text: req.body?.text });
    const photo = req.file && req.file.size > 0 ? req.file.buffer : undefined;
    const outcome = await addNote(deps.prisma, deps.photoDir, currentUser(res), id, text, photo);
    deps.events.publish({ type: "pothole.updated", data: { potholeId: id, status: outcome.status } }, outcome.crewIds);
    res.status(201).json(outcome.note);
  });

  return router;
}
