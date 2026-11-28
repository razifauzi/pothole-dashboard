import type { Prisma, PrismaClient } from "@prisma/client";
import type { BulkTransitionRequest, BulkTransitionResponse, PotholeSummary, TransitionRequest } from "@pothole/shared";
import { canTransition, transitionExists } from "../domain/transitions";
import { AppError, validationError } from "../lib/errors";
import type { Actor } from "./actor";
import { findVisiblePothole } from "./pothole-queries";
import { summaryInclude, toPotholeSummary } from "./serializers";

type Tx = Prisma.TransactionClient;

export interface TransitionOutcome {
  pothole: PotholeSummary;
  /** Crew members who should hear about it (previous and new assignee). */
  crewIds: string[];
}

/** A note with a photo created since the latest move to IN_REPAIR (or since the first report). */
async function hasProofPhoto(tx: Tx, potholeId: string, fallback: Date): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ startedAt: Date | null }[]>`
    SELECT max("createdAt") AS "startedAt" FROM "AuditEvent"
    WHERE "potholeId" = ${potholeId} AND action = 'STATUS_CHANGED' AND "newValue"->>'status' = 'IN_REPAIR'`;
  const since = row?.startedAt ?? fallback;
  const photos = await tx.note.count({ where: { potholeId, photoPath: { not: null }, createdAt: { gte: since } } });
  return photos > 0;
}

export async function transitionPothole(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  req: TransitionRequest,
): Promise<TransitionOutcome> {
  return prisma.$transaction(async (tx) => {
    // Same row lock as ingestion's merge (Plan 1): status changes and report merges serialise.
    await tx.$queryRaw`SELECT id FROM "Pothole" WHERE id = ${id} FOR UPDATE`;
    const p = await findVisiblePothole(tx, actor, id);
    const from = p.status;
    if (!canTransition(from, req.to, { role: actor.role, isAssignee: p.assignedToId === actor.id })) {
      throw transitionExists(from, req.to)
        ? new AppError(403, "FORBIDDEN", "You are not allowed to make this change")
        : new AppError(409, "INVALID_TRANSITION", `Cannot move a pothole from ${from} to ${req.to}`);
    }

    const audit = (action: "STATUS_CHANGED" | "ASSIGNED" | "UNASSIGNED" | "REOPENED", oldValue?: Prisma.InputJsonValue, newValue?: Prisma.InputJsonValue) =>
      tx.auditEvent.create({ data: { potholeId: id, actorType: "USER", actorId: actor.id, action, oldValue, newValue } });
    const now = new Date();
    let data: Prisma.PotholeUncheckedUpdateInput = { status: req.to };

    switch (req.to) {
      case "VERIFIED":
        if (from === "NEW") {
          data.verifiedAt = now;
        } else {
          await audit("UNASSIGNED", { assignedToId: p.assignedToId });
          data = { ...data, assignedToId: null, assignedAt: null };
        }
        break;
      case "ASSIGNED": {
        const unknownCrew = () =>
          validationError({ assignedToId: "Unknown or inactive crew member" }, "Choose an active crew member");
        if (!req.assignedToId) throw unknownCrew();
        const crew = await tx.user.findFirst({ where: { id: req.assignedToId, role: "CREW", active: true } });
        if (!crew) throw unknownCrew();
        if (crew.zoneId === null || crew.zoneId !== p.zoneId) {
          throw new AppError(409, "CREW_NOT_IN_ZONE", `${crew.name} does not cover this pothole's zone`);
        }
        data = { ...data, assignedToId: crew.id, assignedAt: now };
        await audit("ASSIGNED", undefined, { assignedToId: crew.id, assignedToName: crew.name });
        break;
      }
      case "IN_REPAIR":
        break;
      case "FIXED":
        if (!(await hasProofPhoto(tx, id, p.firstReportedAt))) {
          throw new AppError(409, "PROOF_PHOTO_REQUIRED", "Add a note with a photo of the repair before marking it fixed");
        }
        data.fixedAt = now;
        break;
      case "REJECTED":
        if (!req.rejectionReason) throw validationError({ rejectionReason: "Required" }, "Choose a rejection reason");
        data.rejectionReason = req.rejectionReason;
        break;
      case "NEW":
        data = { ...data, rejectionReason: null, assignedToId: null, assignedAt: null, verifiedAt: null, fixedAt: null };
        break;
    }

    const updated = await tx.pothole.update({ where: { id }, data, include: summaryInclude });
    await audit(
      req.to === "NEW" ? "REOPENED" : "STATUS_CHANGED",
      { status: from },
      req.to === "REJECTED" ? { status: req.to, rejectionReason: req.rejectionReason ?? null } : { status: req.to },
    );
    const crewIds = [...new Set([p.assignedToId, updated.assignedToId].filter((x): x is string => x !== null))];
    return { pothole: toPotholeSummary(updated), crewIds };
  });
}

/** Each id runs in its own transaction; business failures are collected, unexpected errors propagate. */
export async function bulkTransition(
  prisma: PrismaClient,
  actor: Actor,
  req: BulkTransitionRequest,
): Promise<{ response: BulkTransitionResponse; outcomes: TransitionOutcome[] }> {
  const response: BulkTransitionResponse = { updated: [], failed: [] };
  const outcomes: TransitionOutcome[] = [];
  for (const id of req.ids) {
    try {
      outcomes.push(
        await transitionPothole(prisma, actor, id, { to: req.to, assignedToId: req.assignedToId, rejectionReason: req.rejectionReason }),
      );
      response.updated.push(id);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      response.failed.push({ id, code: err.code, message: err.message });
    }
  }
  return { response, outcomes };
}
