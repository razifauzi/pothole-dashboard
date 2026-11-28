import { PotholeListQuery, type AiVerdict, type PotholeStatus, type SeverityLevel } from "@pothole/shared";
import { z } from "zod";

export interface PotholeFilters {
  status?: PotholeStatus;
  severity?: SeverityLevel;
  zoneId?: string;
  aiVerdict?: AiVerdict;
  recurring?: boolean;
  q?: string;
  from?: string;
  to?: string;
}

// q is not trimmed here: the search box is controlled by the URL, so trimming would eat the space between words.
const FilterSchema = PotholeListQuery.pick({
  status: true, severity: true, zoneId: true, aiVerdict: true, recurring: true, from: true, to: true,
}).extend({ q: z.string().max(100).optional() });

/** Parses each known key on its own, so one invalid value drops only that key. */
export function filtersFromSearchParams(params: URLSearchParams): PotholeFilters {
  const filters: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(FilterSchema.shape)) {
    const value = params.get(key);
    if (!value) continue;
    const parsed = schema.safeParse(value);
    if (parsed.success) filters[key] = parsed.data;
  }
  return filters as PotholeFilters;
}

export function filtersToSearchParams(filters: PotholeFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return params;
}

export function hasActiveFilters(filters: PotholeFilters): boolean {
  return Object.values(filters).some((v) => v !== undefined && v !== "");
}
