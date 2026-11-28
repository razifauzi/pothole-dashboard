import type { PotholeLocation, VehiclePass } from './types';
import { randomPointInCircle, addGPSNoise, normalizeHeading } from './geometry';
import { gaussianNoise, uuidv4FromPrng } from './prng';

/** Seed N pothole locations within radiusM of center. Each gets a stable base severity and road heading. */
export function seedPotholes(
  center: { lat: number; lng: number },
  radiusM: number,
  count: number,
  prng: () => number,
): PotholeLocation[] {
  return Array.from({ length: count }, () => {
    const { lat, lng } = randomPointInCircle(center.lat, center.lng, radiusM, prng);
    const baseSeverityG = 1.0 + prng() * 3.5; // [1.0, 4.5]
    const roadHeadingDeg = Math.floor(prng() * 180); // [0, 179] — both directions inferred
    const baseLengthCm = 20 + prng() * 60; // 20–80 cm
    const baseWidthCm = 15 + prng() * 40;
    const baseDepthCm = 3 + prng() * 15;
    return { lat, lng, baseSeverityG, roadHeadingDeg, baseLengthCm, baseWidthCm, baseDepthCm };
  });
}

type FalseType = 'speed_bump' | 'manhole';

function pickFalseType(prng: () => number): FalseType {
  return prng() < 0.5 ? 'speed_bump' : 'manhole';
}

/**
 * Build totalReports vehicle passes distributed across the given device keys.
 * falseRate fraction of passes use false-trigger photos (speed_bump/manhole).
 * peakG is calibrated to the per-pothole baseSeverityG and inversely to speed
 * so that server-side speed normalisation (peakG × clamp(30/speed,0.5,2.0))
 * recovers approximately the base severity score.
 */
export function buildPasses(
  potholes: PotholeLocation[],
  keys: string[],
  totalReports: number,
  falseRate: number,
  prng: () => number,
): VehiclePass[] {
  const now = Date.now();
  return Array.from({ length: totalReports }, () => {
    const pothole = potholes[Math.floor(prng() * potholes.length)];
    const isFalse = prng() < falseRate;
    const photoType = isFalse ? pickFalseType(prng) : 'pothole';

    // GPS: pothole position + noise (sigma 5 m) + GPS accuracy 3–12 m
    const { lat, lng } = addGPSNoise(pothole.lat, pothole.lng, 5, prng);
    const accuracyM = 3 + prng() * 9; // [3, 12]

    // Heading: road direction or opposite direction, with ±10° noise
    const reversed = prng() < 0.5;
    const baseHeading = reversed ? pothole.roadHeadingDeg + 180 : pothole.roadHeadingDeg;
    const headingDeg = normalizeHeading(baseHeading + gaussianNoise(prng, 10));

    // Speed 15–70 km/h
    const speedKmh = 15 + prng() * 55;

    // peakG inversely proportional to speed so server recovers baseSeverityG
    // Server: score = peakG × clamp(30/speed, 0.5, 2.0)
    // We want: score ≈ baseSeverityG → peakG = baseSeverityG / clamp(30/speed, 0.5, 2.0)
    const speedFactor = Math.min(Math.max(30 / Math.max(speedKmh, 1), 0.5), 2.0);
    const peakG = (pothole.baseSeverityG / speedFactor) * (0.9 + prng() * 0.2); // ±10% noise

    // capturedAt: recent time (last 30 minutes).
    // Note: `now` is captured from Date.now() outside the loop, so capturedAt is NOT
    // deterministic across runs even with the same --seed. IDs, positions and severities
    // are deterministic; timestamps are intentionally wall-clock relative.
    const capturedAt = new Date(now - Math.floor(prng() * 30 * 60 * 1000));

    // Measurements: ~30% of true-pothole passes include sensor measurements
    let measurement: VehiclePass['measurement'];
    if (!isFalse && prng() < 0.3) {
      const methods = ['ULTRASONIC', 'TOF', 'VISION', 'ACCEL_ESTIMATE', 'MANUAL'] as const;
      measurement = {
        lengthCm: pothole.baseLengthCm * (0.85 + prng() * 0.3),
        widthCm: pothole.baseWidthCm * (0.85 + prng() * 0.3),
        depthCm: pothole.baseDepthCm * (0.85 + prng() * 0.3),
        method: methods[Math.floor(prng() * methods.length)],
        confidence: 0.5 + prng() * 0.45,
      };
    }

    return {
      clientReportId: uuidv4FromPrng(prng),
      deviceKey: keys[Math.floor(prng() * keys.length)],
      photoType,
      lat,
      lng,
      accuracyM,
      headingDeg,
      speedKmh,
      peakG,
      capturedAt,
      measurement,
    } satisfies VehiclePass;
  });
}
