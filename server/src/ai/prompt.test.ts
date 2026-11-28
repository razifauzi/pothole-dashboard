import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT, describeContext } from "./prompt";

describe("prompt", () => {
  it("asks for classification only and forbids inventing dimensions", () => {
    expect(SYSTEM_PROMPT).toMatch(/do not estimate or invent dimensions/i);
    expect(SYSTEM_PROMPT).toMatch(/photoQuality/);
  });

  it("describes full sensor context", () => {
    const text = describeContext({
      trigger: "ACCEL_SPIKE",
      peakG: 2.7,
      speedKmh: 32,
      lengthCm: 40,
      widthCm: 25,
      depthCm: 5,
      measurementMethod: "ULTRASONIC",
    });
    expect(text).toContain("trigger: ACCEL_SPIKE");
    expect(text).toContain("peak acceleration: 2.7 g");
    expect(text).toContain("speed: 32 km/h");
    expect(text).toContain("measured size: 40 x 25 cm, depth 5 cm (ULTRASONIC)");
  });

  it("says unknown when readings are missing", () => {
    const text = describeContext({
      trigger: "MANUAL",
      peakG: null,
      speedKmh: null,
      lengthCm: null,
      widthCm: null,
      depthCm: null,
      measurementMethod: null,
    });
    expect(text).toContain("peak acceleration: unknown");
    expect(text).toContain("speed: unknown");
    expect(text).toContain("measured size: not measured");
  });
});
