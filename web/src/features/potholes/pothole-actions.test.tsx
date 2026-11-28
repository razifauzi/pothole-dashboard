import type { PotholeStatus, PotholeSummary, User } from "@pothole/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { transitionPothole } from "@/api/endpoints";
import { renderWithProviders } from "@/test/render";
import { PotholeActions } from "./pothole-actions";

vi.mock("@/api/endpoints", () => ({
  transitionPothole: vi.fn(),
  bulkTransition: vi.fn(),
  addNote: vi.fn(),
  listUsers: vi.fn().mockResolvedValue([]),
}));

const POTHOLE_ID = "11111111-1111-4111-8111-111111111111";
const ZONE_ID = "22222222-2222-4222-8222-222222222222";
const base = { email: "x@demo.my", active: true, createdAt: "2026-11-01T00:00:00.000Z" };
const admin: User = { ...base, id: "33333333-3333-4333-8333-333333333333", name: "Admin", role: "ADMIN", zoneId: null };
const crew: User = { ...base, id: "44444444-4444-4444-8444-444444444444", name: "Crew", role: "CREW", zoneId: ZONE_ID };

const pothole = (status: PotholeStatus, assignedToId: string | null = null) => ({ id: POTHOLE_ID, status, zoneId: ZONE_ID, assignedToId });
const buttonNames = () => screen.queryAllByRole("button").map((b) => b.textContent);

beforeEach(() => {
  vi.mocked(transitionPothole).mockReset();
});

describe("PotholeActions", () => {
  it.each([
    ["NEW", ["Verify", "Reject"]],
    ["VERIFIED", ["Assign", "Reject"]],
    ["ASSIGNED", ["Unassign", "Start repair", "Reject"]],
    ["IN_REPAIR", ["Mark fixed", "Reject"]],
    ["FIXED", ["Reopen"]],
    ["REJECTED", ["Reopen"]],
  ] as const)("ADMIN on a %s pothole sees %j", (status, expected) => {
    renderWithProviders(<PotholeActions pothole={pothole(status, crew.id)} user={admin} />);
    expect(buttonNames()).toEqual(expected);
  });

  it("gives the assigned crew member only the repair steps", () => {
    const { unmount } = renderWithProviders(<PotholeActions pothole={pothole("ASSIGNED", crew.id)} user={crew} />);
    expect(buttonNames()).toEqual(["Start repair"]);
    unmount();
    renderWithProviders(<PotholeActions pothole={pothole("IN_REPAIR", crew.id)} user={crew} />);
    expect(buttonNames()).toEqual(["Mark fixed"]);
  });

  it("shows nothing to crew that is not assigned", () => {
    renderWithProviders(<PotholeActions pothole={pothole("ASSIGNED", admin.id)} user={crew} />);
    expect(buttonNames()).toEqual([]);
  });

  it("verifies through the API", async () => {
    vi.mocked(transitionPothole).mockResolvedValue({ id: POTHOLE_ID, status: "VERIFIED" } as PotholeSummary);
    renderWithProviders(<PotholeActions pothole={pothole("NEW")} user={admin} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(transitionPothole).toHaveBeenCalledWith(POTHOLE_ID, { to: "VERIFIED" }));
  });

  it("lets the crew start the repair", async () => {
    vi.mocked(transitionPothole).mockResolvedValue({ id: POTHOLE_ID, status: "IN_REPAIR" } as PotholeSummary);
    renderWithProviders(<PotholeActions pothole={pothole("ASSIGNED", crew.id)} user={crew} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Start repair" }));
    await waitFor(() => expect(transitionPothole).toHaveBeenCalledWith(POTHOLE_ID, { to: "IN_REPAIR" }));
  });
});
