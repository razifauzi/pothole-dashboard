/**
 * Seed CLI shim — a thin wrapper around runSeed.
 *
 * Usage:
 *   npm run seed -w @pothole/server
 *   npm run seed -w @pothole/server -- --demo
 *
 * Env vars:
 *   DATABASE_URL           (required; also set by --env-file-if-exists=.env)
 *   SEED_ADMIN_EMAIL       default: admin@agora.my
 *   SEED_ADMIN_PASSWORD    if unset, a strong random password is generated and printed once
 *   SEED_CREW_PASSWORD     if unset, a strong random password is generated per new crew member
 *   SEED_DEVICES           comma-separated names, default: "Car 1"
 */

import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { runSeed } from "../src/seed/run-seed.js";

const { values } = parseArgs({ options: { demo: { type: "boolean", default: false } } });

const prisma = new PrismaClient();

try {
  const result = await runSeed(prisma, {
    demo: values.demo ?? false,
    photoDir: process.env.PHOTO_DIR ?? "./data/photos",
  });

  // ── Print summary table ──────────────────────────────────────────────────
  const secrets: { kind: string; name: string; secret: string }[] = [];

  console.log("\n┌─ SEED SUMMARY ──────────────────────────────────────────────┐");
  console.log("│                                                               │");
  console.log("│  Zones                                                        │");
  for (const [name, r] of Object.entries(result.zones)) {
    const tag = r.created ? "created" : "exists ";
    console.log(`│    ${tag}  ${name}`);
  }

  console.log("│                                                               │");
  console.log("│  Users                                                        │");
  for (const [email, r] of Object.entries(result.users)) {
    const tag = r.created ? "created" : "exists ";
    console.log(`│    ${tag}  ${email}`);
    if (r.created && r.secret) {
      secrets.push({ kind: "password", name: email, secret: r.secret });
    }
  }

  console.log("│                                                               │");
  console.log("│  Devices                                                      │");
  for (const [name, r] of Object.entries(result.devices)) {
    const tag = r.created ? "created" : "exists ";
    console.log(`│    ${tag}  ${name}`);
    if (r.created && r.secret) {
      secrets.push({ kind: "api key", name, secret: r.secret });
    }
  }

  if (values.demo) {
    console.log("│                                                               │");
    console.log("│  Demo reports                                                 │");
    if (result.demoReports.skipped) {
      console.log("│    skipped   (reports already exist — keeping existing data)  │");
    } else {
      console.log(`│    created   ${result.demoReports.created} reports ingested`);
    }
  }

  console.log("│                                                               │");
  console.log("└───────────────────────────────────────────────────────────────┘");

  // ── Print secrets in a warning box ──────────────────────────────────────
  if (secrets.length > 0) {
    console.log("");
    console.log("╔═══════════════════════════════════════════════════════════════╗");
    console.log("║  ⚠  STORE THESE NOW — they will NOT be shown again            ║");
    console.log("╠═══════════════════════════════════════════════════════════════╣");
    for (const s of secrets) {
      console.log(`║  ${s.kind.padEnd(10)}  ${s.name}`);
      console.log(`║              ${s.secret}`);
      console.log("║                                                               ║");
    }
    console.log("╚═══════════════════════════════════════════════════════════════╝");
    console.log("");
  } else {
    console.log("\n  All records already existed; nothing was created.\n");
  }
} catch (err) {
  console.error("Seed failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
