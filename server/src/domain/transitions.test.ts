import { PotholeStatus } from "@pothole/shared";
import { describe, expect, it } from "vitest";
import { canTransition, transitionExists, type TransitionActor } from "./transitions";

type Status = PotholeStatus;

// Spec §4.5, written out by hand.
const TABLE: Record<Status, Status[]> = {
  NEW: ["VERIFIED", "REJECTED"],
  VERIFIED: ["ASSIGNED", "REJECTED"],
  ASSIGNED: ["VERIFIED", "IN_REPAIR", "REJECTED"],
  IN_REPAIR: ["FIXED", "REJECTED"],
  FIXED: ["NEW"],
  REJECTED: ["NEW"],
};
const ASSIGNEE_TABLE: Partial<Record<Status, Status[]>> = { ASSIGNED: ["IN_REPAIR"], IN_REPAIR: ["FIXED"] };

const admin: TransitionActor = { role: "ADMIN", isAssignee: false };
const assignee: TransitionActor = { role: "CREW", isAssignee: true };
const otherCrew: TransitionActor = { role: "CREW", isAssignee: false };

const pairs = PotholeStatus.options.flatMap((from) => PotholeStatus.options.map((to) => [from, to] as const));

describe("transition matrix", () => {
  it.each(pairs)("ADMIN %s → %s", (from, to) => {
    expect(canTransition(from, to, admin)).toBe(TABLE[from].includes(to));
  });

  it.each(pairs)("assigned CREW %s → %s", (from, to) => {
    expect(canTransition(from, to, assignee)).toBe(ASSIGNEE_TABLE[from]?.includes(to) ?? false);
  });

  it.each(pairs)("unassigned CREW %s → %s", (from, to) => {
    expect(canTransition(from, to, otherCrew)).toBe(false);
  });

  it.each(pairs)("transitionExists %s → %s", (from, to) => {
    expect(transitionExists(from, to)).toBe(TABLE[from].includes(to));
  });
});
