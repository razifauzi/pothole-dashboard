import type { User as DbUser } from "@prisma/client";
import type { User } from "@pothole/shared";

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
