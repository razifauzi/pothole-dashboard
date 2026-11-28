import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Button } from "@/components/ui/button";
import { renderWithProviders } from "./render";

it("renders a shadcn button inside the test providers", () => {
  renderWithProviders(<Button>Verify</Button>);
  expect(screen.getByRole("button", { name: "Verify" })).toBeInTheDocument();
});
