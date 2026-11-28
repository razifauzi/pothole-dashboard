import type { Role } from "@pothole/shared";

export function homePathFor(role: Role): string {
  return role === "ADMIN" ? "/dashboard" : "/jobs";
}
