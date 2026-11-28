import type { User } from "@prisma/client";
import type { Role } from "@pothole/shared";
import type { RequestHandler, Response } from "express";
import { SESSION_COOKIE, verifySession } from "../auth/session";
import { AppError } from "../lib/errors";
import type { AppDeps } from "./app";

export type AuthUser = Omit<User, "passwordHash" | "updatedAt">;

/** Loads the user on every request, so deactivation takes effect immediately. */
export function requireAuth(deps: Pick<AppDeps, "prisma" | "jwtSecret">): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const userId = typeof token === "string" ? verifySession(token, deps.jwtSecret) : null;
    const user = userId
      ? await deps.prisma.user.findUnique({ where: { id: userId }, omit: { passwordHash: true, updatedAt: true } })
      : null;
    if (!user || !user.active) throw new AppError(401, "UNAUTHENTICATED", "Please sign in");
    res.locals.user = user;
    next();
  };
}

export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    if (currentUser(res).role !== role) throw new AppError(403, "FORBIDDEN", "You are not allowed to do this");
    next();
  };
}

export function currentUser(res: Response): AuthUser {
  return res.locals.user as AuthUser;
}
