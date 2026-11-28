import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { verifyPassword } from "../../src/auth/password";
import { runSeed, type SeedOptions } from "../../src/seed/run-seed";
import { prisma } from "../helpers/db";

// Idempotency is the key invariant — these tests run against the test DB
// which is TRUNCATED before each test by setup.ts.

let photoDir: string;

describe("runSeed", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    photoDir = await mkdtemp(join(tmpdir(), "seed-test-photos-"));
  });

  afterEach(async () => {
    await rm(photoDir, { recursive: true, force: true });
  });

  it("first run: creates 4 zones, 5 users (1 admin + 4 crew), N devices", async () => {
    const opts: SeedOptions = {
      adminEmail: "admin@agora.my",
      adminPassword: "admin-pass-test-1234",
      crewPassword: "crew-pass-test-1234",
      devices: "Car 1, Car 2",
    };
    const result = await runSeed(prisma, opts);

    // Zones
    expect(Object.keys(result.zones)).toHaveLength(4);
    for (const r of Object.values(result.zones)) expect(r.created).toBe(true);

    // Users
    expect(Object.keys(result.users)).toHaveLength(5); // 1 admin + 4 crew
    for (const r of Object.values(result.users)) expect(r.created).toBe(true);

    // Devices
    expect(Object.keys(result.devices)).toHaveLength(2);
    for (const r of Object.values(result.devices)) expect(r.created).toBe(true);

    // DB rows
    expect(await prisma.zone.count()).toBe(4);
    expect(await prisma.user.count()).toBe(5);
    expect(await prisma.device.count()).toBe(2);
  });

  it("second run: creates nothing — all records reported as exists", async () => {
    const opts: SeedOptions = {
      adminEmail: "admin@agora.my",
      adminPassword: "admin-pass-test-1234",
      crewPassword: "crew-pass-test-1234",
      devices: "Car 1",
    };
    // First run
    await runSeed(prisma, opts);
    const before = {
      zones: await prisma.zone.count(),
      users: await prisma.user.count(),
      devices: await prisma.device.count(),
    };

    // Second run
    const result = await runSeed(prisma, opts);

    for (const r of Object.values(result.zones)) expect(r.created).toBe(false);
    for (const r of Object.values(result.users)) expect(r.created).toBe(false);
    for (const r of Object.values(result.devices)) expect(r.created).toBe(false);

    expect(await prisma.zone.count()).toBe(before.zones);
    expect(await prisma.user.count()).toBe(before.users);
    expect(await prisma.device.count()).toBe(before.devices);
  });

  it("uses provided passwords and they verify correctly", async () => {
    const adminPass = "super-secret-admin-pw";
    const crewPass = "super-secret-crew-pw";
    await runSeed(prisma, {
      adminEmail: "admin@agora.my",
      adminPassword: adminPass,
      crewPassword: crewPass,
      devices: "Car A",
    });

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@agora.my" } });
    expect(await verifyPassword(adminPass, admin.passwordHash)).toBe(true);

    const crew = await prisma.user.findUniqueOrThrow({ where: { email: "crew1@agora.my" } });
    expect(await verifyPassword(crewPass, crew.passwordHash)).toBe(true);
  });

  it("generates random passwords when env vars are absent and returns them only for new users", async () => {
    // No password supplied → generated
    const result = await runSeed(prisma, { devices: "Gen Car" });

    for (const [email, r] of Object.entries(result.users)) {
      expect(r.created).toBe(true);
      expect(typeof r.secret).toBe("string");
      expect(r.secret!.length).toBeGreaterThan(16);
      // Verify it hashes correctly
      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(await verifyPassword(r.secret!, user.passwordHash)).toBe(true);
    }

    // Second run: no secrets returned
    const result2 = await runSeed(prisma, { devices: "Gen Car" });
    for (const r of Object.values(result2.users)) {
      expect(r.created).toBe(false);
      expect(r.secret).toBeUndefined();
    }
  });

  it("devices: generated keys returned only for new devices; existing devices are not re-keyed", async () => {
    const r1 = await runSeed(prisma, { devices: "Sensor 1", adminPassword: "pw1", crewPassword: "pw2" });
    const key1 = r1.devices["Sensor 1"]!.secret!;
    expect(typeof key1).toBe("string");
    expect(key1.length).toBeGreaterThan(20);

    const r2 = await runSeed(prisma, { devices: "Sensor 1", adminPassword: "pw1", crewPassword: "pw2" });
    expect(r2.devices["Sensor 1"]!.created).toBe(false);
    expect(r2.devices["Sensor 1"]!.secret).toBeUndefined();

    // apiKeyHash unchanged
    const device = await prisma.device.findFirstOrThrow({ where: { name: "Sensor 1" } });
    const { hashDeviceKey } = await import("../../src/lib/device-key");
    expect(device.apiKeyHash).toBe(hashDeviceKey(key1));
  });

  it("--demo: creates reports/potholes with mixed statuses and photo files persist on disk", async () => {
    await runSeed(prisma, {
      adminPassword: "pw",
      crewPassword: "pw",
      devices: "Demo Car",
      demo: true,
      photoDir,
    });

    const reportCount = await prisma.report.count();
    expect(reportCount).toBeGreaterThan(20);

    const statuses = await prisma.pothole.groupBy({ by: ["status"], _count: true });
    const statusMap = Object.fromEntries(statuses.map((s) => [s.status, s._count]));
    // At least 2 distinct statuses (some NEW + at least one of VERIFIED/ASSIGNED/IN_REPAIR/FIXED)
    expect(Object.keys(statusMap).length).toBeGreaterThanOrEqual(2);

    // Every report's photoPath and thumbPath must exist on disk under photoDir
    const reports = await prisma.report.findMany({ select: { photoPath: true, thumbPath: true } });
    for (const r of reports) {
      const photoStat = await stat(join(photoDir, r.photoPath));
      expect(photoStat.isFile()).toBe(true);
      const thumbStat = await stat(join(photoDir, r.thumbPath));
      expect(thumbStat.isFile()).toBe(true);
    }
  });

  it("--demo: skipped on second run when reports already exist", async () => {
    await runSeed(prisma, {
      adminPassword: "pw",
      crewPassword: "pw",
      devices: "Skip Car",
      demo: true,
      photoDir,
    });
    const countAfterFirst = await prisma.report.count();

    const result2 = await runSeed(prisma, {
      adminPassword: "pw",
      crewPassword: "pw",
      devices: "Skip Car",
      demo: true,
      photoDir,
    });
    expect(result2.demoReports.skipped).toBe(true);
    expect(result2.demoReports.created).toBe(0);
    expect(await prisma.report.count()).toBe(countAfterFirst);
  });
});
