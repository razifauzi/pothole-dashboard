import { AiVerdict, PotholeStatus, SeverityLevel, type Zone } from "@pothole/shared";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { AI_VERDICT_LABEL, SEVERITY_LABEL, STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { hasActiveFilters, type PotholeFilters } from "./filters";

export interface FilterBarProps {
  value: PotholeFilters;
  onChange(next: PotholeFilters): void;
  zones: Zone[];
  className?: string;
}

const orUndefined = (s: string) => (s === "" ? undefined : s);
const SEARCH_DEBOUNCE_MS = 300;

/** Holds the typed text locally and reports it once typing pauses, so each keystroke doesn't refetch. */
function SearchInput({ value, onChange }: { value: string | undefined; onChange(q: string | undefined): void }) {
  const [text, setText] = useState(value ?? "");
  const sent = useRef(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Adopt changes made elsewhere (e.g. "Clear filters"), but not the echo of what we just sent.
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value;
      setText(value ?? "");
    }
  }, [value]);

  useEffect(() => {
    const q = orUndefined(text);
    if (q === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = q;
      onChangeRef.current(q);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <Input
      aria-label="Search"
      placeholder="Search ID, street or zone"
      className="w-full sm:w-56"
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
  );
}

export function FilterBar({ value, onChange, zones, className }: FilterBarProps) {
  const patch = (next: PotholeFilters) => onChange({ ...value, ...next });

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <SearchInput value={value.q} onChange={(q) => patch({ q })} />
      <NativeSelect aria-label="Status" value={value.status ?? ""} onChange={(e) => patch({ status: orUndefined(e.target.value) as PotholeStatus | undefined })}>
        <NativeSelectOption value="">Any status</NativeSelectOption>
        {PotholeStatus.options.map((s) => (
          <NativeSelectOption key={s} value={s}>{STATUS_LABEL[s]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="Severity" value={value.severity ?? ""} onChange={(e) => patch({ severity: orUndefined(e.target.value) as SeverityLevel | undefined })}>
        <NativeSelectOption value="">Any severity</NativeSelectOption>
        {SeverityLevel.options.map((s) => (
          <NativeSelectOption key={s} value={s}>{SEVERITY_LABEL[s]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="Zone" value={value.zoneId ?? ""} onChange={(e) => patch({ zoneId: orUndefined(e.target.value) })}>
        <NativeSelectOption value="">Any zone</NativeSelectOption>
        {zones.map((z) => (
          <NativeSelectOption key={z.id} value={z.id}>{z.name}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect aria-label="AI verdict" value={value.aiVerdict ?? ""} onChange={(e) => patch({ aiVerdict: orUndefined(e.target.value) as AiVerdict | undefined })}>
        <NativeSelectOption value="">Any AI verdict</NativeSelectOption>
        {AiVerdict.options.map((v) => (
          <NativeSelectOption key={v} value={v}>{AI_VERDICT_LABEL[v]}</NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="Recurring"
        value={value.recurring === undefined ? "" : String(value.recurring)}
        onChange={(e) => patch({ recurring: e.target.value === "" ? undefined : e.target.value === "true" })}
      >
        <NativeSelectOption value="">Recurring or not</NativeSelectOption>
        <NativeSelectOption value="true">Recurring only</NativeSelectOption>
        <NativeSelectOption value="false">Not recurring</NativeSelectOption>
      </NativeSelect>
      <Input type="date" aria-label="Reported from" className="w-auto" value={value.from ?? ""} onChange={(e) => patch({ from: orUndefined(e.target.value) })} />
      <Input type="date" aria-label="Reported to" className="w-auto" value={value.to ?? ""} onChange={(e) => patch({ to: orUndefined(e.target.value) })} />
      {hasActiveFilters(value) && (
        <Button variant="ghost" size="sm" onClick={() => onChange({})}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
