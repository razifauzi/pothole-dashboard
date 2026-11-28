import { randomUUID } from 'node:crypto';
import type { PotholeLocation, VehiclePass } from './types';
import { randomPointInCircle, addGPSNoise, normalizeHeading, haversineDistance } from './geometry';
import { gaussianNoise } from './prng';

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

/** A seeded false-trigger site (speed bump or manhole location). */
interface FalseSite {
  lat: number;
  lng: number;
  roadHeadingDeg: number;
  baseSeverityG: number; // mild severity [0.3, 1.0]
}

/**
 * Seed false-trigger sites that are each at least minDistM from every true pothole.
 * Uses the PRNG so the site layout is deterministic with --seed.
 */
function seedFalseSites(
  center: { lat: number; lng: number },
  radiusM: number,
  count: number,
  potholes: PotholeLocation[],
  minDistM: number,
  prng: () => number,
): FalseSite[] {
  const sites: FalseSite[] = [];
  const maxAttempts = count * 300;
  let attempts = 0;
  while (sites.length < count && attempts < maxAttempts) {
    attempts++;
    const { lat, lng } = randomPointInCircle(center.lat, center.lng, radiusM, prng);
    const tooClose = potholes.some(p => haversineDistance(p.lat, p.lng, lat, lng) < minDistM);
    if (tooClose) continue;
    const roadHeadingDeg = Math.floor(prng() * 180);
    const baseSeverityG = 0.3 + prng() * 0.7; // [0.3, 1.0] — mild, speed bumps / manholes
    sites.push({ lat, lng, roadHeadingDeg, baseSeverityG });
  }
  if (sites.length < count) {
    console.warn(
      `seedFalseSites: could only place ${sites.length} of ${count} requested false-trigger sites ` +
      `(radiusM=${radiusM}, minDistM=${minDistM}, potholes=${potholes.length}). ` +
      `False-trigger rate will be lower than requested.`,
    );
  }
  return sites;
}

type FalseType = 'speed_bump' | 'manhole';

function pickFalseType(prng: () => number): FalseType {
  return prng() < 0.5 ? 'speed_bump' : 'manhole';
}

/**
 * Build totalReports vehicle passes distributed across the given device keys.
 * falseRate fraction of passes use false-trigger photos (speed_bump/manhole).
 * False-trigger passes are placed at their own seeded locations (each at least 30 m
 * from every true pothole) so the server does not merge them into real potholes.
 * peakG is calibrated to the per-site baseSeverityG and inversely to speed
 * so that server-side speed normalisation (peakG × clamp(30/speed,0.5,2.0))
 * recovers approximately the base severity score.
 * clientReportId uses crypto.randomUUID() (not seeded) so re-running a seeded
 * demo always adds fresh data; --seed controls geometry/scenario only.
 */
export function buildPasses(
  potholes: PotholeLocation[],
  center: { lat: number; lng: number },
  radiusM: number,
  keys: string[],
  totalReports: number,
  falseRate: number,
  prng: () => number,
): VehiclePass[] {
  // Seed false-trigger sites at least 30 m from every true pothole
  const falseSiteCount = Math.max(5, Math.ceil(totalReports * falseRate) + 2);
  const falseSites = seedFalseSites(center, radiusM, falseSiteCount, potholes, 30, prng);

  const now = Date.now();
  return Array.from({ length: totalReports }, () => {
    const isFalse = prng() < falseRate && falseSites.length > 0;
    const photoType = isFalse ? pickFalseType(prng) : 'pothole';

    let baseLat: number, baseLng: number, roadHeadingDeg: number, baseSeverityG: number;
    let selectedPothole: PotholeLocation | undefined;

    if (isFalse) {
      const site = falseSites[Math.floor(prng() * falseSites.length)];
      baseLat = site.lat;
      baseLng = site.lng;
      roadHeadingDeg = site.roadHeadingDeg;
      baseSeverityG = site.baseSeverityG;
    } else {
      selectedPothole = potholes[Math.floor(prng() * potholes.length)];
      baseLat = selectedPothole.lat;
      baseLng = selectedPothole.lng;
      roadHeadingDeg = selectedPothole.roadHeadingDeg;
      baseSeverityG = selectedPothole.baseSeverityG;
    }

    // GPS: position + noise (σ ≈ 3 m per axis) + GPS accuracy 3–12 m
    const { lat, lng } = addGPSNoise(baseLat, baseLng, 3, prng);
    const accuracyM = 3 + prng() * 9; // [3, 12]

    // Heading: road direction or opposite direction, with ±10° noise
    const reversed = prng() < 0.5;
    const baseHeading = reversed ? roadHeadingDeg + 180 : roadHeadingDeg;
    const headingDeg = normalizeHeading(baseHeading + gaussianNoise(prng, 10));

    // Speed 15–70 km/h
    const speedKmh = 15 + prng() * 55;

    // peakG inversely proportional to speed so server recovers baseSeverityG
    // Server: score = peakG × clamp(30/speed, 0.5, 2.0)
    // We want: score ≈ baseSeverityG → peakG = baseSeverityG / clamp(30/speed, 0.5, 2.0)
    const speedFactor = Math.min(Math.max(30 / Math.max(speedKmh, 1), 0.5), 2.0);
    const peakG = (baseSeverityG / speedFactor) * (0.9 + prng() * 0.2); // ±10% noise

    // capturedAt: recent time (last 30 minutes).
    // Note: `now` is captured from Date.now() outside the loop, so capturedAt is NOT
    // deterministic across runs even with the same --seed. IDs, positions and severities
    // are deterministic; timestamps are intentionally wall-clock relative.
    const capturedAt = new Date(now - Math.floor(prng() * 30 * 60 * 1000));

    // Measurements: ~30% of true-pothole passes include sensor measurements
    let measurement: VehiclePass['measurement'];
    if (!isFalse && selectedPothole && prng() < 0.3) {
      const methods = ['ULTRASONIC', 'TOF', 'VISION', 'ACCEL_ESTIMATE', 'MANUAL'] as const;
      measurement = {
        lengthCm: selectedPothole.baseLengthCm * (0.85 + prng() * 0.3),
        widthCm: selectedPothole.baseWidthCm * (0.85 + prng() * 0.3),
        depthCm: selectedPothole.baseDepthCm * (0.85 + prng() * 0.3),
        method: methods[Math.floor(prng() * methods.length)],
        confidence: 0.5 + prng() * 0.45,
      };
    }

    return {
      clientReportId: randomUUID(),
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
