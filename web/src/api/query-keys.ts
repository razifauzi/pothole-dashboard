import type { PotholeListParams } from "@pothole/shared";

/** Invalidate `queryKeys.potholes.all` to refresh every pothole list, detail and audit query. */
export const queryKeys = {
  me: ["me"] as const,
  potholes: {
    all: ["potholes"] as const,
    list: (params: PotholeListParams) => ["potholes", "list", params] as const,
    detail: (id: string) => ["potholes", "detail", id] as const,
    audit: (id: string) => ["potholes", "audit", id] as const,
  },
  stats: ["stats"] as const,
  devices: ["devices"] as const,
  zones: ["zones"] as const,
  ignoreZones: ["ignore-zones"] as const,
  users: ["users"] as const,
};
