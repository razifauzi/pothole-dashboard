import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { CreateUserRequest } from "@pothole/shared";
import { AppError, zodFields } from "../src/lib/errors";
import { createUser } from "../src/portal/users";

const USAGE =
  'Usage: npm run user:create -w @pothole/server -- --email admin@example.my --name "Admin" [--role ADMIN|CREW] [--zone <zoneId>]\n' +
  "Password: NEW_USER_PASSWORD env, first line of piped stdin, or a hidden prompt in a terminal.";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "ADMIN" },
    zone: { type: "string" },
  },
});

function promptHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let password = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode?.(false);
      stdin.pause();
      process.stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          resolve(password);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          reject(new Error("Cancelled"));
          return;
        }
        password = ch === "\u007f" || ch === "\b" ? password.slice(0, -1) : password + ch;
      }
    };
    process.stdout.write(prompt);
    stdin.setEncoding("utf8");
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function readPassword(): Promise<string> {
  if (process.env.NEW_USER_PASSWORD) return process.env.NEW_USER_PASSWORD;
  if (process.stdin.isTTY) return promptHidden("Password (input hidden): ");
  let piped = "";
  for await (const chunk of process.stdin) piped += String(chunk);
  return piped.split(/\r?\n/)[0] ?? "";
}

if (!values.email || !values.name) {
  console.error(USAGE);
  process.exit(1);
}

const parsed = CreateUserRequest.safeParse({
  email: values.email,
  name: values.name,
  role: values.role?.toUpperCase(),
  zoneId: values.zone ?? null,
  password: await readPassword(),
});
if (!parsed.success) {
  // Messages only — never the submitted values.
  for (const [field, message] of Object.entries(zodFields(parsed.error))) console.error(`${field}: ${message}`);
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const user = await createUser(prisma, parsed.data);
  console.log(`User created: ${user.id} (${user.email}, ${user.role})`);
} catch (err) {
  if (!(err instanceof AppError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
