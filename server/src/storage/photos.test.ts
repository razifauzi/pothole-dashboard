import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../lib/errors";
import { deletePhoto, savePhoto } from "./photos";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "photos-test-"));
});

const solid = () => sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 90, g: 90, b: 90 } } });

describe("savePhoto", () => {
  it("writes a re-encoded photo and a thumbnail", async () => {
    const stored = await savePhoto(dir, await solid().jpeg().toBuffer());
    expect(stored.photoPath).toMatch(/^[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/);
    const thumbMeta = await sharp(join(dir, stored.thumbPath)).metadata();
    expect(thumbMeta.width).toBeLessThanOrEqual(320);
    expect((await stat(join(dir, stored.photoPath))).size).toBeGreaterThan(0);
  });

  it("accepts PNG input and stores JPEG", async () => {
    const stored = await savePhoto(dir, await solid().png().toBuffer());
    expect((await sharp(join(dir, stored.photoPath)).metadata()).format).toBe("jpeg");
  });

  it("strips EXIF metadata", async () => {
    const input = await solid().jpeg().withMetadata({ exif: { IFD0: { Copyright: "secret" } } }).toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const stored = await savePhoto(dir, input);
    expect((await sharp(join(dir, stored.photoPath)).metadata()).exif).toBeUndefined();
  });

  it("rejects non-image bytes with a 400 AppError", async () => {
    await expect(savePhoto(dir, Buffer.from("hello world"))).rejects.toMatchObject({
      status: 400,
      fields: { photo: expect.any(String) },
    });
  });

  it("rejects a corrupt JPEG with a 400 AppError", async () => {
    const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 7)]);
    await expect(savePhoto(dir, corrupt)).rejects.toBeInstanceOf(AppError);
  });
});

describe("deletePhoto", () => {
  it("removes both files and tolerates missing files", async () => {
    const stored = await savePhoto(dir, await solid().jpeg().toBuffer());
    await deletePhoto(dir, stored);
    await expect(stat(join(dir, stored.photoPath))).rejects.toThrow();
    await expect(deletePhoto(dir, stored)).resolves.toBeUndefined();
  });
});
