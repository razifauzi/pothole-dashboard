import type { PotholeStatus, Role } from "@pothole/shared";

export interface TransitionActor {
  role: Role;
  /** true when the actor is the pothole's assignedTo user. */
  isAssignee: boolean;
}

interface Rule {
  from: readonly PotholeStatus[];
  to: PotholeStatus;
  /** The assigned CREW may also perform it (ADMIN always may). */
  assigneeAllowed: boolean;
}

// Spec §4.5. Order defines the order of buttons in the UI.
const RULES: readonly Rule[] = [
  { from: ["NEW"], to: "VERIFIED", assigneeAllowed: false },
  { from: ["ASSIGNED"], to: "VERIFIED", assigneeAllowed: false }, // unassign
  { from: ["VERIFIED"], to: "ASSIGNED", assigneeAllowed: false },
  { from: ["ASSIGNED"], to: "IN_REPAIR", assigneeAllowed: true },
  { from: ["IN_REPAIR"], to: "FIXED", assigneeAllowed: true },
  { from: ["NEW", "VERIFIED", "ASSIGNED", "IN_REPAIR"], to: "REJECTED", assigneeAllowed: false },
  { from: ["FIXED", "REJECTED"], to: "NEW", assigneeAllowed: false }, // reopen
];

function permits(rule: Rule, actor: TransitionActor): boolean {
  return actor.role === "ADMIN" || (rule.assigneeAllowed && actor.role === "CREW" && actor.isAssignee);
}

export function canTransition(from: PotholeStatus, to: PotholeStatus, actor: TransitionActor): boolean {
  return RULES.some((r) => r.to === to && r.from.includes(from) && permits(r, actor));
}

export function allowedTransitions(from: PotholeStatus, actor: TransitionActor): PotholeStatus[] {
  return RULES.filter((r) => r.from.includes(from) && permits(r, actor)).map((r) => r.to);
}
