import { describe, expect, it } from "vitest";
import { allowedTransitions, canTransition } from "./transitions";

const admin = { role: "ADMIN" as const, isAssignee: false };
const assignee = { role: "CREW" as const, isAssignee: true };
const otherCrew = { role: "CREW" as const, isAssignee: false };

describe("allowedTransitions", () => {
  it.each([
    ["NEW", ["VERIFIED", "REJECTED"]],
    ["VERIFIED", ["ASSIGNED", "REJECTED"]],
    ["ASSIGNED", ["VERIFIED", "IN_REPAIR", "REJECTED"]],
    ["IN_REPAIR", ["FIXED", "REJECTED"]],
    ["FIXED", ["NEW"]],
    ["REJECTED", ["NEW"]],
  ] as const)("ADMIN from %s → %j", (from, expected) => {
    expect(allowedTransitions(from, admin)).toEqual(expected);
  });

  it("lets the assigned crew start and finish the repair only", () => {
    expect(allowedTransitions("ASSIGNED", assignee)).toEqual(["IN_REPAIR"]);
    expect(allowedTransitions("IN_REPAIR", assignee)).toEqual(["FIXED"]);
    expect(allowedTransitions("NEW", assignee)).toEqual([]);
    expect(allowedTransitions("FIXED", assignee)).toEqual([]);
  });

  it("gives crew that is not assigned nothing", () => {
    expect(allowedTransitions("ASSIGNED", otherCrew)).toEqual([]);
    expect(allowedTransitions("IN_REPAIR", otherCrew)).toEqual([]);
  });
});

describe("canTransition", () => {
  it("rejects transitions that are not in the table", () => {
    expect(canTransition("NEW", "FIXED", admin)).toBe(false);
    expect(canTransition("NEW", "ASSIGNED", admin)).toBe(false);
    expect(canTransition("FIXED", "VERIFIED", admin)).toBe(false);
    expect(canTransition("NEW", "NEW", admin)).toBe(false);
  });

  it("never lets crew verify, assign, reject or reopen", () => {
    expect(canTransition("NEW", "VERIFIED", assignee)).toBe(false);
    expect(canTransition("VERIFIED", "ASSIGNED", assignee)).toBe(false);
    expect(canTransition("IN_REPAIR", "REJECTED", assignee)).toBe(false);
    expect(canTransition("FIXED", "NEW", assignee)).toBe(false);
  });
});
