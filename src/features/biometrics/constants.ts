import type { BiometricFinger, BiometricVerificationPurpose } from "@/db/schema/enums";

export const BIOMETRIC_FINGER_LABELS: Record<BiometricFinger, string> = {
  RIGHT_THUMB: "Right Thumb",
  LEFT_THUMB: "Left Thumb",
  RIGHT_INDEX: "Right Index",
  LEFT_INDEX: "Left Index",
};

export const BIOMETRIC_PURPOSE_LABELS: Record<BiometricVerificationPurpose, string> = {
  DOCUMENT_APPROVAL: "Documents Approval",
  BOOKING_RETURN: "Booking Return & Refund",
  BUYBACK: "Unit Buyback",
  TRANSFER_APPROVAL: "Transfer Approval",
  TRANSFER_COMPLETION: "Transfer Completion",
  RESERVATION_CANCEL: "Reservation Cancellation",
  IDENTITY_CHECK: "Identity Check",
};

export const MIN_ENROLL_QUALITY = 60;
export const MAX_ENROLL_NFIQ = 3;
export const MIN_ENROLL_MINUTIAE = 16;
export const MIN_ENROLL_RIDGE_COVERAGE = 0.16;

export const MIN_VERIFY_QUALITY = 50;
export const MAX_VERIFY_NFIQ = 4;
export const MIN_VERIFY_MINUTIAE = 12;
export const MIN_VERIFY_RIDGE_COVERAGE = 0.1;

// SecuGen SGIMatchScore returns 0-199; >= 100 corresponds to high-security (FAR < 0.001%).
export const MATCH_SCORE_THRESHOLD = 100;

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const VERIFICATION_TTL_MS = 15 * 60 * 1000;
export const PROBE_REPLAY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MIN_OVERRIDE_REASON_LEN = 15;

export const VERIFY_FAIL_WINDOW_MS = 15 * 60 * 1000;
export const VERIFY_MAX_FAILURES = 5;
export const VERIFY_LOCKOUT_MESSAGE =
  "Too many failed fingerprint attempts for this record. An Admin override with a written reason is required, or wait 15 minutes and retry.";

export const SECUGEN_DEFAULT_ENDPOINTS = [
  "https://localhost:8443",
  "https://localhost:8000",
] as const;

export const SECUGEN_ENDPOINT_STORAGE_KEY = "propertyerp:secugen-endpoint";

export const SECUGEN_ERROR_MESSAGES: Record<number, string> = {
  0: "Success",
  51: "System file load failure in SecuGen WebAPI. Reinstall the SecuGen WebAPI service.",
  52: "Fingerprint sensor chip initialization failed. Replug the scanner USB cable.",
  53: "SecuGen scanner not found. Plug in the HU20-A and verify it is not held by another app.",
  54: "Fingerprint capture timed out. Place the finger firmly on the glass prism and try again.",
  55: "No biometric device available.",
  56: "SecuGen driver load failed. Install the official FDx SDK Pro / HU20-A driver.",
  57: "Captured image was unclear or partial. Wipe the prism and press flat.",
  58: "Insufficient USB bandwidth. Plug the scanner directly into a PC USB port (avoid unpowered hubs).",
  59: "Fingerprint device is busy. Wait a moment and retry.",
  60: "Cannot read device serial number. Reconnect the scanner.",
  61: "Unsupported SecuGen device model.",
  63: "Captured fingerprint quality was below the required threshold. Press firmer and retry.",
  10001: "SecuGen WebAPI license is missing or invalid for this domain.",
  10002:
    "SecuGen WebAPI trial period expired for this domain; configure NEXT_PUBLIC_SECUGEN_LICSTR.",
  10003: "SecuGen WebAPI domain mismatch in license string.",
};
