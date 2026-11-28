import type { CookieOptions } from "express";
import jwt from "jsonwebtoken";

export const SESSION_COOKIE = "pothole_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

export function signSession(userId: string, secret: string): string {
  return jwt.sign({}, secret, { subject: userId, expiresIn: SESSION_TTL_SECONDS, algorithm: "HS256" });
}

/** The user id, or null for any invalid, expired or non-HS256 token. */
export function verifySession(token: string, secret: string): string | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    return typeof payload === "object" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: SESSION_TTL_SECONDS * 1000 };
}
