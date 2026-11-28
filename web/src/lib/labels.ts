import type {
  AiVerdict, AuditAction, DamageType, MeasurementMethod, PotholeStatus, RejectionReason, SeverityLevel,
} from "@pothole/shared";

export const STATUS_LABEL: Record<PotholeStatus, string> = {
  NEW: "New",
  VERIFIED: "Verified",
  ASSIGNED: "Assigned",
  IN_REPAIR: "In repair",
  FIXED: "Fixed",
  REJECTED: "Rejected",
};

export const SEVERITY_LABEL: Record<SeverityLevel, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
};

/** Used for badge dots, map markers and charts. */
export const SEVERITY_COLOR: Record<SeverityLevel, string> = {
  LOW: "#16a34a",
  MEDIUM: "#ca8a04",
  HIGH: "#ea580c",
  CRITICAL: "#dc2626",
};

export const AI_VERDICT_LABEL: Record<AiVerdict, string> = {
  PENDING: "AI pending",
  CONFIRMED: "AI confirmed",
  SUSPECTED_FALSE: "AI: likely false",
  NEEDS_REVIEW: "Needs review",
  UNAVAILABLE: "AI unavailable",
};

export const REJECTION_REASON_LABEL: Record<RejectionReason, string> = {
  SPEED_BUMP: "Speed bump",
  MANHOLE: "Manhole",
  DUPLICATE: "Duplicate",
  NOT_POTHOLE: "Not a pothole",
  OTHER: "Other",
};

export const MEASUREMENT_METHOD_LABEL: Record<MeasurementMethod, string> = {
  ULTRASONIC: "Ultrasonic",
  TOF: "Time-of-flight",
  VISION: "Camera (vision)",
  ACCEL_ESTIMATE: "Accelerometer estimate",
  MANUAL: "Manual",
};

export const DAMAGE_TYPE_LABEL: Record<DamageType, string> = {
  POTHOLE: "Pothole",
  CRACK: "Crack",
  DEPRESSION: "Depression",
  PATCH_FAILURE: "Patch failure",
  SPEED_BUMP: "Speed bump",
  MANHOLE: "Manhole",
  OTHER: "Other",
  NONE: "No damage",
};

export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  CREATED: "Pothole created",
  REPORT_ADDED: "Report added",
  STATUS_CHANGED: "Status changed",
  ASSIGNED: "Assigned",
  UNASSIGNED: "Unassigned",
  NOTE_ADDED: "Note added",
  AI_ANALYZED: "AI analysis",
  REOPENED: "Reopened",
};
