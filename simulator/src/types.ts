export interface SimConfig {
  url: string;
  keys: string[];
  totalReports: number;
  center: { lat: number; lng: number };
  radiusM: number;
  intervalMs: number;
  falseRate: number;
  retryDup: boolean;
  offlineBurst: boolean;
  seed?: number;
}

export interface PotholeLocation {
  lat: number;
  lng: number;
  baseSeverityG: number; // per-pothole base, 1.0–4.5
  roadHeadingDeg: number; // 0–179 (road direction; passes go this or +180)
  baseLengthCm: number;
  baseWidthCm: number;
  baseDepthCm: number;
}

export interface VehiclePass {
  clientReportId: string;
  deviceKey: string;
  photoType: 'pothole' | 'speed_bump' | 'manhole';
  lat: number;
  lng: number;
  accuracyM: number;
  headingDeg: number;
  speedKmh: number;
  peakG: number;
  capturedAt: Date;
  measurement?: {
    lengthCm: number;
    widthCm: number;
    depthCm: number;
    method: 'ULTRASONIC' | 'TOF' | 'VISION' | 'ACCEL_ESTIMATE' | 'MANUAL';
    confidence: number;
  };
}

export interface ReportOutcome {
  clientReportId: string;
  deviceKey: string;
  httpStatus: number;
  reportId?: string;
  potholeId?: string;
  isNewPothole?: boolean;
  error?: string;
}

export interface SimSummary {
  total: number;
  created: number;    // 201
  duplicate: number;  // 200
  errors: number;     // 4xx/5xx after retries
}
