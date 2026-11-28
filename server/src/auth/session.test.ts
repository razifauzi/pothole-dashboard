import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE, sessionCookieOptions, signSession, verifySession } from "./session";

const SECRET = "s".repeat(40);
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("session tokens", () => {
  it("round-trips the user id", () => {
    expect(SESSION_COOKIE).toBe("pothole_session");
    expect(verifySession(signSession("user-1", SECRET), SECRET)).toBe("user-1");
  });

  it("expires 8 hours after issue", () => {
    const { exp, iat } = jwt.decode(signSession("user-1", SECRET)) as { exp: number; iat: number };
    expect(exp - iat).toBe(8 * 60 * 60);
  });

  it("rejects wrong-secret, expired, unsigned and garbage tokens", () => {
    expect(verifySession(signSession("u", SECRET), "x".repeat(40))).toBeNull();
    expect(verifySession(jwt.sign({}, SECRET, { subject: "u", expiresIn: -10 }), SECRET)).toBeNull();
    const unsigned = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: "u", exp: Math.floor(Date.now() / 1000) + 60 })}.`;
    expect(verifySession(unsigned, SECRET)).toBeNull();
    expect(verifySession("garbage", SECRET)).toBeNull();
  });

  it("builds httpOnly SameSite=Lax cookie options", () => {
    expect(sessionCookieOptions(true)).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 28_800_000 });
    expect(sessionCookieOptions(false).secure).toBe(false);
  });
});
