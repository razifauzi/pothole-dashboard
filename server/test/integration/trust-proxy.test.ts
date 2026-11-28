import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/http/app";
import { prisma } from "../helpers/db";

async function ipSeenBy(trustProxy?: boolean | number | string): Promise<string> {
  const app = createApp({ prisma, photoDir: "unused", deviceRateLimitPerMin: 60, trustProxy });
  app.get("/__ip", (req, res) => {
    res.json({ ip: req.ip });
  });
  const res = await request(app).get("/__ip").set("X-Forwarded-For", "203.0.113.7, 198.51.100.2");
  return res.body.ip;
}

describe("trust proxy", () => {
  it("trusts one hop by default", async () => {
    expect(await ipSeenBy()).toBe("198.51.100.2");
  });

  it("trusts two hops when configured (Cloudflare + Traefik)", async () => {
    expect(await ipSeenBy(2)).toBe("203.0.113.7");
  });

  it("ignores X-Forwarded-For when disabled", async () => {
    const ip = await ipSeenBy(false);
    expect(ip).not.toBe("198.51.100.2");
    expect(ip).not.toBe("203.0.113.7");
  });
});
