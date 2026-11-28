import type { User } from "@pothole/shared";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthContextValue } from "./auth-context";
import { HomeRedirect, RequireAuth, RequireRole } from "./guards";

const base = { email: "x@demo.my", zoneId: null, active: true, createdAt: "2026-11-01T00:00:00.000Z" };
const admin: User = { ...base, id: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", name: "Admin", role: "ADMIN" };
const crew: User = { ...base, id: "7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", name: "Crew", role: "CREW" };

function renderAt(path: string, user: User | null) {
  const value: AuthContextValue = { user, isLoading: false, login: vi.fn(), logout: vi.fn() };
  const router = createMemoryRouter(
    [
      { path: "/login", element: <p>login page</p> },
      {
        element: <RequireAuth />,
        children: [
          { index: true, element: <HomeRedirect /> },
          { element: <RequireRole role="ADMIN" />, children: [{ path: "dashboard", element: <p>admin dashboard</p> }] },
          { element: <RequireRole role="CREW" />, children: [{ path: "jobs", element: <p>crew jobs</p> }] },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <AuthContext.Provider value={value}>
      <RouterProvider router={router} />
    </AuthContext.Provider>,
  );
}

describe("route guards", () => {
  it("sends anonymous visitors to the login page", async () => {
    renderAt("/dashboard", null);
    expect(await screen.findByText("login page")).toBeInTheDocument();
  });

  it("sends crew away from admin pages to their jobs", async () => {
    renderAt("/dashboard", crew);
    expect(await screen.findByText("crew jobs")).toBeInTheDocument();
  });

  it("sends admins away from crew pages to the dashboard", async () => {
    renderAt("/jobs", admin);
    expect(await screen.findByText("admin dashboard")).toBeInTheDocument();
  });

  it("redirects / to the role's home page", async () => {
    renderAt("/", admin);
    expect(await screen.findByText("admin dashboard")).toBeInTheDocument();
  });
});
