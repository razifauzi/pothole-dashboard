export const scoring = {
  severity: {
    referenceSpeedKmh: 30,
    minFactor: 0.5,
    maxFactor: 2,
    thresholds: { medium: 1.5, high: 2.5, critical: 3.5 },
  },
  priority: {
    weights: { severity: 40, reports: 20, area: 15, age: 15, ai: 10 },
    reportsSaturation: 10,
    areaSaturationCm2: 2000,
    ageSaturationDays: 30,
  },
} as const;

export const grouping = {
  radiusM: 10,
  maxHeadingDiffDeg: 45,
  maxAccuracyM: 25,
  recurringWindowDays: 90,
  lockCellM: 20,
} as const;

export const dashboard = {
  /** Open potholes older than this are "overdue" (spec §8). */
  slaDays: 14,
  /** Devices are offline after this long without a report or heartbeat (spec §5). */
  deviceOfflineAfterMin: 30,
} as const;
