import type { Zone } from "@pothole/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { FilterBar } from "./filter-bar";
import { filtersFromSearchParams, filtersToSearchParams } from "./filters";

const ZONE_ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const zones: Zone[] = [
  {
    id: ZONE_ID,
    name: "Bangsar",
    boundary: { type: "Polygon", coordinates: [[[101.65, 3.11], [101.68, 3.11], [101.68, 3.13], [101.65, 3.11]]] },
    createdAt: "2026-11-01T00:00:00.000Z",
  },
];

describe("filters <-> URL", () => {
  it("round-trips through search params", () => {
    const filters = { status: "NEW" as const, recurring: true, q: "ampang", zoneId: ZONE_ID, from: "2026-11-01" };
    expect(filtersFromSearchParams(filtersToSearchParams(filters))).toEqual(filters);
  });

  it("ignores unknown keys and drops invalid values", () => {
    expect(filtersFromSearchParams(new URLSearchParams("page=3&severity=HIGH"))).toEqual({ severity: "HIGH" });
    expect(filtersFromSearchParams(new URLSearchParams("status=BROKEN"))).toEqual({});
  });

  it("keeps the valid keys when one value is invalid", () => {
    expect(filtersFromSearchParams(new URLSearchParams("status=BOGUS&q=ampang&severity=HIGH"))).toEqual({ q: "ampang", severity: "HIGH" });
  });

  it("keeps spaces in the search text", () => {
    expect(filtersFromSearchParams(new URLSearchParams({ q: "Jalan " }))).toEqual({ q: "Jalan " });
  });
});

describe("FilterBar", () => {
  it("adds a status filter while keeping the others", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{ severity: "HIGH" }} onChange={onChange} zones={zones} />);
    await userEvent.setup().selectOptions(screen.getByLabelText("Status"), "VERIFIED");
    expect(onChange).toHaveBeenCalledWith({ severity: "HIGH", status: "VERIFIED" });
  });

  it("removes a filter when 'Any' is picked", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{ status: "NEW" }} onChange={onChange} zones={zones} />);
    await userEvent.setup().selectOptions(screen.getByLabelText("Status"), "");
    expect(onChange).toHaveBeenCalledWith({ status: undefined });
  });

  it("offers the given zones and the recurring switch", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{}} onChange={onChange} zones={zones} />);
    expect(screen.getByRole("option", { name: "Bangsar" })).toBeInTheDocument();
    await userEvent.setup().selectOptions(screen.getByLabelText("Recurring"), "true");
    expect(onChange).toHaveBeenCalledWith({ recurring: true });
  });

  it("reports search text once typing pauses", async () => {
    const onChange = vi.fn();
    render(<FilterBar value={{}} onChange={onChange} zones={zones} />);
    await userEvent.setup().type(screen.getByLabelText("Search"), "Jal");
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ q: "Jal" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("lets you type a multi-word search through the URL round-trip", async () => {
    const onChange = vi.fn();
    function UrlBackedBar() {
      const [params, setParams] = useState(new URLSearchParams());
      const change = (next: Parameters<typeof onChange>[0]) => {
        onChange(next);
        setParams(filtersToSearchParams(next));
      };
      return <FilterBar value={filtersFromSearchParams(params)} onChange={change} zones={zones} />;
    }
    render(<UrlBackedBar />);
    const user = userEvent.setup();
    const search = screen.getByLabelText("Search");
    await user.type(search, "Jalan ");
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ q: "Jalan " }));
    await user.type(search, "Ampang");
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ q: "Jalan Ampang" }));
    expect(search).toHaveValue("Jalan Ampang");
  });

  it("clears every filter, and hides the button when nothing is set", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<FilterBar value={{ status: "NEW", q: "x" }} onChange={onChange} zones={zones} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onChange).toHaveBeenCalledWith({});
    rerender(<FilterBar value={{}} onChange={onChange} zones={zones} />);
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });
});
