const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function daysSince(iso: string, now: number = Date.now()): number {
  return Math.max(0, Math.floor((now - Date.parse(iso)) / DAY_MS));
}

/** "just now", "5h", "12d" — compact age for tables and cards. */
export function formatAge(iso: string, now: number = Date.now()): string {
  const ms = now - Date.parse(iso);
  if (ms < HOUR_MS) return "just now";
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)}h`;
  return `${Math.floor(ms / DAY_MS)}d`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", { dateStyle: "medium", timeStyle: "short" });
}

/** First 8 hex chars of a uuid, upper-case: the ticket number shown to people. */
export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function formatCm(value: number | null): string {
  return value === null ? "—" : `${Math.round(value)} cm`;
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}
