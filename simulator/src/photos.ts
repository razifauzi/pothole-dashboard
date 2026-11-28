// Spec §12 deviation: the spec requests openly licensed photos in simulator/photos/ with
// ATTRIBUTION.md, but the no-downloads rule requires synthetic JPEGs instead.
// Both deviations are intentional; document them here so the seed script is aware.
import sharp from 'sharp';

const W = 320;
const H = 240;
const CHANNELS = 3;

type PhotoType = 'pothole' | 'speed_bump' | 'manhole';

function mkPixels(): Uint8Array {
  return new Uint8Array(W * H * CHANNELS);
}

function setPixel(pixels: Uint8Array, x: number, y: number, r: number, g: number, b: number): void {
  const i = (y * W + x) * CHANNELS;
  pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b;
}

function fillRect(pixels: Uint8Array, r: number, g: number, b: number): void {
  for (let i = 0; i < pixels.length; i += CHANNELS) {
    pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b;
  }
}

/** Grey asphalt background + dark irregular blob (pothole). */
function drawPothole(pixels: Uint8Array): void {
  fillRect(pixels, 110, 110, 110); // asphalt grey
  const cx = W / 2, cy = H / 2;
  const rx = 70, ry = 50;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx, dy = y - cy;
      // Irregular blob: stretched ellipse + small bump
      if (dx * dx / (rx * rx) + dy * dy / (ry * ry) <= 1 ||
          (dx - 20) * (dx - 20) / (25 * 25) + (dy + 15) * (dy + 15) / (20 * 20) <= 1) {
        setPixel(pixels, x, y, 25, 20, 20); // dark crack/void
      }
    }
  }
}

/** Grey background + yellow horizontal stripes (speed bump). */
function drawSpeedBump(pixels: Uint8Array): void {
  fillRect(pixels, 110, 110, 110);
  for (let y = 0; y < H; y++) {
    const stripe = Math.floor((y + 10) / 22) % 2 === 0;
    if (stripe) {
      for (let x = 0; x < W; x++) {
        setPixel(pixels, x, y, 220, 190, 0); // yellow stripe
      }
    }
  }
}

/** Grey background + dark cast-iron circle with lighter ring (manhole). */
function drawManhole(pixels: Uint8Array): void {
  fillRect(pixels, 115, 115, 115);
  const cx = W / 2, cy = H / 2;
  const outerR = 80, innerR = 65;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
      if (d <= outerR && d > innerR) {
        setPixel(pixels, x, y, 85, 85, 85); // ring
      } else if (d <= innerR) {
        setPixel(pixels, x, y, 55, 55, 55); // dark interior
      }
    }
  }
}

/** Generate a synthetic JPEG Buffer for the given road-feature type. */
export async function generatePhoto(type: PhotoType): Promise<Buffer> {
  const pixels = mkPixels();
  if (type === 'pothole') drawPothole(pixels);
  else if (type === 'speed_bump') drawSpeedBump(pixels);
  else drawManhole(pixels);

  return sharp(Buffer.from(pixels.buffer), {
    raw: { width: W, height: H, channels: CHANNELS },
  })
    .jpeg({ quality: 80 })
    .toBuffer();
}
