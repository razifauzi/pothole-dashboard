import type { PrismaClient } from "@prisma/client";
import type { Note, PotholeStatus } from "@pothole/shared";
import { logger } from "../lib/logger";
import { deletePhoto, savePhoto } from "../storage/photos";
import type { Actor } from "./actor";
import { findVisiblePothole } from "./pothole-queries";
import { toNote } from "./serializers";

export interface NoteOutcome {
  note: Note;
  status: PotholeStatus;
  crewIds: string[];
}

/** Saves the photo first (sharp re-encode strips EXIF), then the row; removes the files if the insert fails. */
export async function addNote(
  prisma: PrismaClient,
  photoDir: string,
  actor: Actor,
  potholeId: string,
  text: string,
  photo: Buffer | undefined,
): Promise<NoteOutcome> {
  const pothole = await findVisiblePothole(prisma, actor, potholeId);
  const stored = photo ? await savePhoto(photoDir, photo) : null;
  try {
    const note = await prisma.$transaction(async (tx) => {
      const created = await tx.note.create({
        data: { potholeId, authorId: actor.id, text, photoPath: stored?.photoPath, thumbPath: stored?.thumbPath },
        include: { author: { select: { name: true } } },
      });
      await tx.auditEvent.create({
        data: {
          potholeId,
          actorType: "USER",
          actorId: actor.id,
          action: "NOTE_ADDED",
          newValue: { noteId: created.id, text, hasPhoto: stored !== null },
        },
      });
      return created;
    });
    return { note: toNote(note), status: pothole.status, crewIds: pothole.assignedToId ? [pothole.assignedToId] : [] };
  } catch (err) {
    if (stored) {
      await deletePhoto(photoDir, stored).catch((cleanupErr: unknown) =>
        logger.warn({ err: cleanupErr, photoPath: stored.photoPath }, "failed to delete note photo after error"),
      );
    }
    throw err;
  }
}
