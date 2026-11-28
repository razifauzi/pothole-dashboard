import type { SensorContext } from "./analyzer";

export const SYSTEM_PROMPT = `You check road photos taken by a vehicle-mounted pothole sensor. Classify only what is visible and answer with JSON matching the schema.
- isPothole: true only for a pothole (a hole or bowl-shaped break in the road surface). Cracks, patches, speed bumps, manhole covers, drains, shadows and puddles are not potholes.
- confidence: 0 to 1, how sure you are about isPothole.
- damageType: the main thing visible at the road surface; NONE if the road looks intact.
- visualSeverity: how dangerous the damage looks for vehicles; LOW if there is no damage.
- photoQuality: GOOD if the road surface is clearly visible, POOR if blurry, dark or partly blocked, UNUSABLE if the road surface cannot be judged.
- description: one short sentence, at most 20 words.
Do not estimate or invent dimensions. Sensor readings are context only and may be wrong.`;

const fmt = (v: number | null, unit: string) => (v == null ? "unknown" : `${v} ${unit}`);

export function describeContext(c: SensorContext): string {
  const size =
    c.lengthCm == null && c.widthCm == null && c.depthCm == null
      ? "not measured"
      : `${c.lengthCm ?? "?"} x ${c.widthCm ?? "?"} cm, depth ${c.depthCm ?? "?"} cm (${c.measurementMethod ?? "unknown method"})`;
  return [
    "Sensor context for this photo:",
    `trigger: ${c.trigger}`,
    `peak acceleration: ${fmt(c.peakG, "g")}`,
    `speed: ${fmt(c.speedKmh, "km/h")}`,
    `measured size: ${size}`,
  ].join("\n");
}
