import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { AppError } from "../lib/errors";

export interface StoredPhoto {
  photoPath: string;
  thumbPath: string;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isSupportedImage(buf: Buffer): boolean {
  const jpeg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf.length > 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE);
  return jpeg || png;
}

function invalidPhoto(): AppError {
  return new AppError(400, "VALIDATION_ERROR", "Invalid photo", {
    photo: "Photo must be a valid JPEG or PNG image",
  });
}

/** Re-encodes to JPEG (which drops EXIF/GPS metadata), applies orientation, and writes a thumbnail. */
export async function savePhoto(dir: string, buf: Buffer): Promise<StoredPhoto> {
  if (!isSupportedImage(buf)) throw invalidPhoto();

  const id = randomUUID();
  const sub = id.slice(0, 2);
  await mkdir(join(dir, sub), { recursive: true });
  const stored: StoredPhoto = { photoPath: `${sub}/${id}.jpg`, thumbPath: `${sub}/${id}_thumb.jpg` };

  try {
    await sharp(buf).rotate().jpeg({ quality: 85 }).toFile(join(dir, stored.photoPath));
    await sharp(buf).rotate().resize(320, 320, { fit: "inside" }).jpeg({ quality: 75 }).toFile(join(dir, stored.thumbPath));
  } catch {
    await deletePhoto(dir, stored);
    throw invalidPhoto();
  }
  return stored;
}

export async function deletePhoto(dir: string, stored: StoredPhoto): Promise<void> {
  await Promise.all([
    rm(join(dir, stored.photoPath), { force: true }),
    rm(join(dir, stored.thumbPath), { force: true }),
  ]);
}
