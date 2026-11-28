import { PotholeListQuery, type AiVerdict, type PotholeStatus, type SeverityLevel } from "@pothole/shared";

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

const FilterSchema = PotholeListQuery.pick({
  status: true, severity: true, zoneId: true, aiVerdict: true, recurring: true, q: true, from: true, to: true,
});
const FILTER_KEYS: readonly string[] = Object.keys(FilterSchema.shape);

export function filtersFromSearchParams(params: URLSearchParams): PotholeFilters {
  const raw = Object.fromEntries([...params].filter(([key, value]) => FILTER_KEYS.includes(key) && value !== ""));
  const parsed = FilterSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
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
