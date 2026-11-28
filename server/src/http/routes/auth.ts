import { LoginRequest, type AuthResponse } from "@pothole/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { burnPasswordCheck, verifyPassword } from "../../auth/password";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "../../auth/session";
import { AppError } from "../../lib/errors";
import { toUser } from "../../portal/serializers";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";
import { parseOr400 } from "../validate";

const wrongCredentials = () => new AppError(401, "UNAUTHENTICATED", "Wrong email or password");

export function authRouter(deps: AppDeps): Router {
  const router = Router();
  const loginLimiter = rateLimit({
    windowMs: 60_000,
    limit: deps.loginRateLimitPerMin,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many sign-in attempts, try again in a minute" } });
    },
  });

  router.post("/login", loginLimiter, async (req, res) => {
    const body = parseOr400(LoginRequest, req.body);
    const user = await deps.prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (!user) {
      await burnPasswordCheck(body.password);
      throw wrongCredentials();
    }
    if (!(await verifyPassword(body.password, user.passwordHash)) || !user.active) throw wrongCredentials();
    res.cookie(SESSION_COOKIE, signSession(user.id, deps.jwtSecret), sessionCookieOptions(deps.cookieSecure));
    res.json({ user: toUser(user) } satisfies AuthResponse);
  });

  router.post("/logout", (_req, res) => {
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions(deps.cookieSecure));
    res.status(204).end();
  });

  router.get("/me", requireAuth(deps), (_req, res) => {
    res.json({ user: toUser(currentUser(res)) } satisfies AuthResponse);
  });

  return router;
}
