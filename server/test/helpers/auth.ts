import type { Role } from "@prisma/client";
import bcrypt from "bcrypt";
import type { Express } from "express";
import request from "supertest";
import { prisma } from "./db";

export const TEST_PASSWORD = "password123";

// Cost 4 keeps tests fast; login compares against any cost.
let testHash: Promise<string> | undefined;
const hashTestPassword = () => (testHash ??= bcrypt.hash(TEST_PASSWORD, 4));

let seq = 0;

export interface TestUserOptions {
  role?: Role;
  zoneId?: string | null;
  active?: boolean;
  email?: string;
  name?: string;
}

export async function createUser(o: TestUserOptions = {}) {
  seq += 1;
  return prisma.user.create({
    data: {
      name: o.name ?? `User ${seq}`,
      email: o.email ?? `user${seq}@test.my`,
      passwordHash: await hashTestPassword(),
      role: o.role ?? "ADMIN",
      zoneId: o.zoneId ?? null,
      active: o.active ?? true,
    },
  });
}

/** Signs in through the API and returns a `Cookie` header value. */
export async function loginCookie(app: Express, email: string, password = TEST_PASSWORD): Promise<string> {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const setCookie = res.headers["set-cookie"] as unknown as string[];
  return setCookie.map((c) => c.split(";")[0]).join("; ");
}

export async function signedIn(app: Express, o: TestUserOptions = {}) {
  const user = await createUser(o);
  return { user, cookie: await loginCookie(app, user.email) };
}
