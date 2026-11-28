import { createRand } from "./random";

/** Generated road photo as an SVG data URL: a dark pothole, or a fresh asphalt patch after repair. */
export function placeholderPhoto(seed: number, caption: string, variant: "pothole" | "patched" = "pothole"): string {
  const rand = createRand(seed);
  const cx = Math.round(320 + (rand() - 0.5) * 160);
  const cy = Math.round(300 + (rand() - 0.5) * 80);
  const rx = Math.round(60 + rand() * 80);
  const ry = Math.round(25 + rand() * 35);
  const grey = Math.round(80 + rand() * 30);
  const mark =
    variant === "pothole"
      ? `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#hole)"/>`
      : `<rect x="${cx - rx}" y="${cy - ry}" width="${rx * 2}" height="${ry * 2}" rx="6" fill="#262626"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
<defs><radialGradient id="hole" cx="50%" cy="40%" r="65%"><stop offset="0%" stop-color="#0a0a0a"/><stop offset="100%" stop-color="#3f3f3f"/></radialGradient></defs>
<rect width="640" height="140" fill="#9cc3e6"/>
<rect y="140" width="640" height="340" fill="rgb(${grey},${grey},${grey})"/>
<rect x="312" y="140" width="16" height="340" fill="#f2d35b" opacity="0.85"/>
${mark}
<rect y="440" width="640" height="40" fill="#000" opacity="0.45"/>
<text x="16" y="467" font-family="sans-serif" font-size="18" fill="#fff">${caption}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
