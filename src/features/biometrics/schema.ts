import { z } from "zod";
import {
  biometricFingers,
  biometricVerificationPurposes,
  documentOwnerTypes,
} from "@/db/schema/enums";
import {
  MAX_ENROLL_NFIQ,
  MAX_VERIFY_NFIQ,
  MIN_ENROLL_QUALITY,
  MIN_OVERRIDE_REASON_LEN,
  MIN_VERIFY_QUALITY,
} from "./constants";

export const biometricFingerSchema = z.enum(biometricFingers);
export const biometricPurposeSchema = z.enum(biometricVerificationPurposes);

export const deviceSerialSchema = z
  .string()
  .trim()
  .min(3, "Device serial number is required")
  .max(64, "Device serial number is too long")
  .regex(/^[A-Za-z0-9._-]+$/, "Invalid device serial format");

export const enrollBiometricSchema = z
  .object({
    ownerType: z.enum(documentOwnerTypes).default("CLIENT"),
    clientId: z.string().uuid(),
    kinId: z.string().uuid().optional().nullable(),
    fingerPosition: biometricFingerSchema,
    templateFormat: z.enum(["ISO_19794_2"]).default("ISO_19794_2"),
    templateBase64: z
      .string()
      .trim()
      .min(40, "Valid biometric template is required")
      .max(8192),
    qualityScore: z
      .number()
      .int()
      .min(
        MIN_ENROLL_QUALITY,
        `Fingerprint quality must be at least ${MIN_ENROLL_QUALITY}/100 for enrollment.`,
      )
      .max(100),
    nfiq: z
      .number()
      .int()
      .min(1)
      .max(
        MAX_ENROLL_NFIQ,
        `NFIQ score must be ${MAX_ENROLL_NFIQ} or better (1 = best) for enrollment.`,
      ),
    imageWidth: z.number().int().positive().max(2000).optional().nullable(),
    imageHeight: z.number().int().positive().max(2000).optional().nullable(),
    deviceSerial: deviceSerialSchema,
    documentId: z.string().uuid().optional().nullable(),
    revokeReason: z.string().trim().max(250).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.ownerType === "KIN" && !data.kinId) {
      ctx.addIssue({
        code: "custom",
        path: ["kinId"],
        message: "Next of kin ID is required when enrolling a nominee fingerprint.",
      });
    }
  });

export const revokeBiometricSchema = z.object({
  biometricId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(8, "Revocation reason must be at least 8 characters")
    .max(300),
});

export const startBiometricChallengeSchema = z.object({
  clientId: z.string().uuid(),
  purpose: biometricPurposeSchema,
  entityType: z.string().trim().min(2).max(40),
  entityId: z.string().trim().min(1).max(80),
});

export const completeBiometricChallengeSchema = z.object({
  challengeId: z.string().uuid(),
  challengeNonce: z.string().trim().length(64),
  biometricId: z.string().uuid(),
  matchedFinger: biometricFingerSchema,
  matchScore: z.number().int().min(0).max(199),
  probeQuality: z
    .number()
    .int()
    .min(
      MIN_VERIFY_QUALITY,
      `Live scan quality must be at least ${MIN_VERIFY_QUALITY}/100.`,
    )
    .max(100),
  probeNfiq: z
    .number()
    .int()
    .min(1)
    .max(MAX_VERIFY_NFIQ, `Live scan NFIQ must be ${MAX_VERIFY_NFIQ} or better.`),
  probeTemplateBase64: z.string().trim().min(40).max(8192),
  deviceSerial: deviceSerialSchema,
});

export const biometricOverrideInputSchema = z.object({
  biometricVerificationId: z.string().uuid().optional().nullable(),
  biometricOverrideReason: z.string().trim().max(400).optional().nullable(),
});

export const approveClientDocumentsSchema = z
  .object({
    clientId: z.string().uuid(),
    kinId: z.string().uuid().optional().nullable(),
    notes: z.string().trim().max(400).optional().nullable(),
    biometricVerificationId: z.string().uuid().optional().nullable(),
    biometricOverrideReason: z.string().trim().max(400).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (
      !data.biometricVerificationId &&
      data.biometricOverrideReason &&
      data.biometricOverrideReason.trim().length < MIN_OVERRIDE_REASON_LEN
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["biometricOverrideReason"],
        message: `Admin override reason must be at least ${MIN_OVERRIDE_REASON_LEN} characters.`,
      });
    }
  });

export type EnrollBiometricInput = z.infer<typeof enrollBiometricSchema>;
export type StartBiometricChallengeInput = z.infer<typeof startBiometricChallengeSchema>;
export type CompleteBiometricChallengeInput = z.infer<
  typeof completeBiometricChallengeSchema
>;
