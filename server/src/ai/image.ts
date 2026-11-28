import sharp from "sharp";
import { ai } from "../config/ai";

/** Cost control: the model only ever sees a ≤512 px JPEG (spec section 7). */
export async function prepareImage(photo: Buffer): Promise<Buffer> {
  const px = ai.request.maxImagePx;
  return sharp(photo)
    .rotate()
    .resize(px, px, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: ai.request.jpegQuality })
    .toBuffer();
}
