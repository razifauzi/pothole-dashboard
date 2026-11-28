import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { prepareImage } from "./image";

function solid(width: number, height: number, format: "jpeg" | "png") {
  return sharp({ create: { width, height, channels: 3, background: { r: 90, g: 90, b: 90 } } })[format]().toBuffer();
}

describe("prepareImage", () => {
  it("downscales the longest side to 512 px and outputs JPEG", async () => {
    const out = await prepareImage(await solid(2000, 1000, "png"));
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(256);
  });

  it("does not enlarge small images", async () => {
    const meta = await sharp(await prepareImage(await solid(320, 240, "jpeg"))).metadata();
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(240);
  });
});
