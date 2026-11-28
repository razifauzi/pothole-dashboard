import type { Role } from "@pothole/shared";
import { Navigate, Outlet } from "react-router";
import { useAuth } from "./auth-context";
import { homePathFor } from "./home-path";

export function RequireAuth() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <div className="grid min-h-svh place-items-center text-sm text-muted-foreground">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

export function RequireRole({ role }: { role: Role }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to={homePathFor(user.role)} replace />;
  return <Outlet />;
}

export function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user ? homePathFor(user.role) : "/login"} replace />;
}
