import type { RouteObject } from "react-router";
import { HomeRedirect, RequireAuth, RequireRole } from "@/auth/guards";
import { LoginPage } from "@/auth/login-page";
import { AppShell } from "./app-shell";
import { NotFoundPage } from "./not-found-page";
import { JobDetailPage } from "@/features/crew/job-detail-page";
import { MyJobsPage } from "@/features/crew/my-jobs-page";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { MapPage } from "@/features/map/map-page";
import { PotholeDetailPage } from "@/features/potholes/pothole-detail-page";
import { PotholesPage } from "@/features/potholes/potholes-page";
import { DevicesPage } from "@/features/devices/devices-page";
import { ZonesPage } from "@/features/zones/zones-page";
import { UsersPage } from "@/features/users/users-page";

/** ADMIN screens (Plan 5b appends here), rendered inside the shell. Paths are relative, e.g. "dashboard". */
export const adminRoutes: RouteObject[] = [
  { path: "dashboard", Component: DashboardPage },
  { path: "map", Component: MapPage },
  { path: "potholes", Component: PotholesPage },
  { path: "potholes/:id", Component: PotholeDetailPage },
  { path: "devices", Component: DevicesPage },
  { path: "zones", Component: ZonesPage },
  { path: "users", Component: UsersPage },
];

/** CREW screens (Plan 5b appends here). */
export const crewRoutes: RouteObject[] = [
  { path: "jobs", Component: MyJobsPage },
  { path: "jobs/:id", Component: JobDetailPage },
];

export const routes: RouteObject[] = [
  { path: "/login", Component: LoginPage },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, Component: HomeRedirect },
          { element: <RequireRole role="ADMIN" />, children: adminRoutes },
          { element: <RequireRole role="CREW" />, children: crewRoutes },
          { path: "*", Component: NotFoundPage },
        ],
      },
    ],
  },
];
