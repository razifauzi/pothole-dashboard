import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AiVerdictBadge, SeverityBadge, StatusBadge } from "./badges";

describe("StatusBadge", () => {
  it.each([
    ["NEW", "New"],
    ["VERIFIED", "Verified"],
    ["ASSIGNED", "Assigned"],
    ["IN_REPAIR", "In repair"],
    ["FIXED", "Fixed"],
    ["REJECTED", "Rejected"],
  ] as const)("renders %s as %s", (status, label) => {
    render(<StatusBadge status={status} />);
    const badge = screen.getByText(label);
    expect(badge).toHaveAttribute("data-status", status);
  });
});

describe("SeverityBadge", () => {
  it("renders the label with a coloured dot", () => {
    render(<SeverityBadge level="CRITICAL" />);
    const badge = screen.getByText("Critical").closest("[data-severity]");
    expect(badge).toHaveAttribute("data-severity", "CRITICAL");
    expect(badge?.querySelector("[aria-hidden]")).toHaveStyle({ backgroundColor: "#dc2626" });
  });
});

describe("AiVerdictBadge", () => {
  it.each([
    ["CONFIRMED", "AI confirmed"],
    ["SUSPECTED_FALSE", "AI: likely false"],
    ["NEEDS_REVIEW", "Needs review"],
    ["PENDING", "AI pending"],
    ["UNAVAILABLE", "AI unavailable"],
  ] as const)("renders %s as %s", (verdict, label) => {
    render(<AiVerdictBadge verdict={verdict} />);
    expect(screen.getByText(label)).toHaveAttribute("data-verdict", verdict);
  });
});
