import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { notFound } from "../../lib/errors";
import type { Actor } from "../../portal/actor";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseId } from "../validate";

type Variant = "photo" | "thumb";

const canSee = (actor: Actor, pothole: { assignedToId: string | null } | null) =>
  actor.role === "ADMIN" || (pothole !== null && pothole.assignedToId === actor.id);

/** Relative path inside PHOTO_DIR, or null when missing or not visible to the actor. */
async function resolvePhotoPath(prisma: PrismaClient, actor: Actor, id: string, variant: Variant): Promise<string | null> {
  const report = await prisma.report.findUnique({
    where: { id },
    select: { photoPath: true, thumbPath: true, pothole: { select: { assignedToId: true } } },
  });
  if (report) {
    if (!canSee(actor, report.pothole)) return null;
    return variant === "thumb" ? report.thumbPath : report.photoPath;
  }
  const note = await prisma.note.findUnique({
    where: { id },
    select: { photoPath: true, thumbPath: true, pothole: { select: { assignedToId: true } } },
  });
  if (!note?.photoPath || !canSee(actor, note.pothole)) return null;
  return variant === "thumb" ? (note.thumbPath ?? note.photoPath) : note.photoPath;
}

export function photosRouter(deps: AppDeps): Router {
  const router = Router();
  const root = resolve(deps.photoDir);
  router.use(requireAuth(deps));

  const send =
    (variant: Variant): RequestHandler =>
    async (req, res, next) => {
      const id = parseId(req.params.id, "Photo");
      const path = await resolvePhotoPath(deps.prisma, currentUser(res), id, variant);
      if (!path) throw notFound("Photo");
      res.set("Cache-Control", "private, max-age=86400");
      res.sendFile(path, { root }, (err) => {
        if (err && !res.headersSent) next(notFound("Photo"));
      });
    };

  router.get("/:id", send("photo"));
  router.get("/:id/thumb", send("thumb"));
  return router;
}
