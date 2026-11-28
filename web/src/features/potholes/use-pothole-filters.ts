import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import { filtersFromSearchParams, filtersToSearchParams, type PotholeFilters } from "./filters";

/** Filters stored in the URL query string, so Map and Potholes links are shareable. */
export function usePotholeFilters(): readonly [PotholeFilters, (next: PotholeFilters) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => filtersFromSearchParams(searchParams), [searchParams]);
  const setFilters = useCallback(
    (next: PotholeFilters) => setSearchParams(filtersToSearchParams(next), { replace: true }),
    [setSearchParams],
  );
  return [filters, setFilters] as const;
}
