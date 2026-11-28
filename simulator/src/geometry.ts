/** Parse a radius string like "2km", "500m" or bare metres number. Returns metres. */
export function parseRadius(input: string): number {
  const kmMatch = input.match(/^(\d+(?:\.\d+)?)\s*km$/i);
  if (kmMatch) return parseFloat(kmMatch[1]) * 1000;
  const mMatch = input.match(/^(\d+(?:\.\d+)?)\s*m?$/i);
  if (mMatch) return parseFloat(mMatch[1]);
  throw new Error(`Cannot parse radius: "${input}". Use "2km" or "500m".`);
}

/** Haversine distance in metres between two lat/lng points. */
export function haversineDistance(
  lat1: number, lng1: number,
  lat2: number, lng2: number,
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Generate a uniformly distributed random point inside a circle. */
export function randomPointInCircle(
  centerLat: number,
  centerLng: number,
  radiusM: number,
  prng: () => number,
): { lat: number; lng: number } {
  // sqrt(U) * R gives uniform distribution in circle (not just on circumference)
  const r = Math.sqrt(prng()) * radiusM;
  const theta = prng() * 2 * Math.PI;
  const dLat = (r * Math.cos(theta)) / 111320;
  const dLng =
    (r * Math.sin(theta)) /
    (111320 * Math.cos((centerLat * Math.PI) / 180));
  return { lat: centerLat + dLat, lng: centerLng + dLng };
}

/** Add Gaussian GPS noise (sigma metres) to a lat/lng position. */
export function addGPSNoise(
  lat: number,
  lng: number,
  sigmaM: number,
  prng: () => number,
): { lat: number; lng: number } {
  const u1 = Math.max(prng(), 1e-10);
  const u2 = prng();
  const nLat = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sigmaM;
  const nLng = Math.sqrt(-2 * Math.log(u1)) * Math.sin(2 * Math.PI * u2) * sigmaM;
  const dLat = nLat / 111320;
  const dLng = nLng / (111320 * Math.cos((lat * Math.PI) / 180));
  return { lat: lat + dLat, lng: lng + dLng };
}

/** Normalize a heading to [0, 360). */
export function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360;
}
