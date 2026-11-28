import type { Pothole, Prisma, User as DbUser } from "@prisma/client";
import type { PotholeSummary, User } from "@pothole/shared";

export const iso = (d: Date): string => d.toISOString();
export const isoOrNull = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function toUser(u: Pick<DbUser, "id" | "name" | "email" | "role" | "zoneId" | "active" | "createdAt">): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    zoneId: u.zoneId,
    active: u.active,
    createdAt: iso(u.createdAt),
  };
}

export const photoUrl = (id: string): string => `/api/v1/photos/${id}`;
export const thumbUrl = (id: string): string => `/api/v1/photos/${id}/thumb`;

/** Relations every PotholeSummary needs; the newest non-suppressed report supplies the thumbnail. */
export const summaryInclude = {
  zone: { select: { name: true } },
  assignedTo: { select: { name: true } },
  reports: { where: { suppressed: false }, orderBy: { capturedAt: "desc" }, take: 1, select: { id: true } },
} satisfies Prisma.PotholeInclude;

/** Any pothole row loaded with (at least) `summaryInclude`. `reports` is newest first; only `id` is used. */
export type PotholeForSummary = Pothole & {
  zone: { name: string } | null;
  assignedTo: { name: string } | null;
  reports: { id: string }[];
};

export function toPotholeSummary(p: PotholeForSummary): PotholeSummary {
  const latest = p.reports[0];
  return {
    id: p.id,
    lat: p.lat,
    lng: p.lng,
    zoneId: p.zoneId,
    zoneName: p.zone?.name ?? null,
    address: p.address,
    status: p.status,
    rejectionReason: p.rejectionReason,
    severityLevel: p.severityLevel,
    lengthCm: p.lengthCm,
    widthCm: p.widthCm,
    depthCm: p.depthCm,
    areaCm2: p.areaCm2,
    reportCount: p.reportCount,
    priorityScore: p.priorityScore,
    aiVerdict: p.aiVerdict,
    assignedToId: p.assignedToId,
    assignedToName: p.assignedTo?.name ?? null,
    previousPotholeId: p.previousPotholeId,
    isRecurring: p.isRecurring,
    thumbnailUrl: latest ? thumbUrl(latest.id) : null,
    firstReportedAt: iso(p.firstReportedAt),
    lastReportedAt: iso(p.lastReportedAt),
    verifiedAt: isoOrNull(p.verifiedAt),
    assignedAt: isoOrNull(p.assignedAt),
    fixedAt: isoOrNull(p.fixedAt),
  };
}
