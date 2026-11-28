import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import bcrypt from "bcrypt";
import { describe, expect, it } from "vitest";
import { prisma } from "../helpers/db";
import { TEST_DATABASE_URL } from "../test-env";

const serverDir = fileURLToPath(new URL("../..", import.meta.url));
const { NEW_USER_PASSWORD: _ignored, ...baseEnv } = process.env;

function runCli(args: string, opts: { password?: string; stdin?: string } = {}): string {
  return execSync(`node --import tsx scripts/create-user.ts ${args}`, {
    cwd: serverDir,
    env: { ...baseEnv, DATABASE_URL: TEST_DATABASE_URL, ...(opts.password ? { NEW_USER_PASSWORD: opts.password } : {}) },
    input: opts.stdin ?? "",
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function cliError(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    return `${e.stdout ?? ""}${e.stderr ?? ""}`;
  }
  throw new Error("expected the CLI to fail");
}

// Each case spawns the CLI (a few seconds per tsx start on Windows).
describe("user:create CLI", { timeout: 60_000 }, () => {
  it("creates an ADMIN from NEW_USER_PASSWORD without echoing it", async () => {
    const out = runCli('--email Boss@Test.my --name "Boss" --role ADMIN', { password: "cli-secret-123" });
    expect(out).toMatch(/User created: [0-9a-f-]{36} \(boss@test\.my, ADMIN\)/);
    expect(out).not.toContain("cli-secret-123");
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "boss@test.my" } });
    expect(user.role).toBe("ADMIN");
    expect(user.passwordHash).toMatch(/^\$2b\$12\$/);
    expect(await bcrypt.compare("cli-secret-123", user.passwordHash)).toBe(true);
  });

  it("reads the password from piped stdin", async () => {
    const out = runCli("--email piped@test.my --name Piped", { stdin: "piped-secret-1\n" });
    expect(out).not.toContain("piped-secret-1");
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "piped@test.my" } });
    expect(await bcrypt.compare("piped-secret-1", user.passwordHash)).toBe(true);
  });

  it("rejects a short password and a duplicate email", async () => {
    expect(cliError(() => runCli("--email short@test.my --name S", { password: "short" }))).toMatch(/password:/);
    expect(await prisma.user.count()).toBe(0);
    runCli("--email dup@test.my --name D", { password: "long-enough-1" });
    expect(cliError(() => runCli("--email DUP@test.my --name D", { password: "long-enough-1" }))).toMatch(/Email already in use/);
  });
});
