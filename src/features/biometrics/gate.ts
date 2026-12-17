import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { biometricVerifications, clientBiometrics } from "@/db/schema/biometrics";
import type {
  BiometricFinger,
  BiometricVerificationPurpose,
  UserRole,
} from "@/db/schema/enums";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { MATCH_SCORE_THRESHOLD, MIN_OVERRIDE_REASON_LEN } from "./constants";
import { generateChallengeNonce } from "./crypto";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface BiometricGateOptions {
  clientIds: string[];
  purpose: BiometricVerificationPurpose;
  entityType: string;
  entityId: string;
  actorId: string;
  actorRole: UserRole;
  consumedByAction: string;
  biometricVerificationId?: string | null;
  biometricOverrideReason?: string | null;
  /** When true, missing enrollment cannot skip the gate — Admin override is required. */
  requireEvenIfUnenrolled?: boolean;
}

export type BiometricGateResult =
  | {
      mode: "VERIFIED";
      verificationId: string;
      clientId: string;
      matchedFinger: BiometricFinger | null;
      matchScore: number | null;
      deviceSerial: string | null;
    }
  | {
      mode: "OVERRIDDEN";
      verificationId: string;
      clientId: string;
      overrideReason: string;
    }
  | {
      mode: "UNENROLLED_SKIPPED";
    };

export async function assertBiometricGateInTx(
  tx: Tx,
  opts: BiometricGateOptions,
): Promise<BiometricGateResult> {
  const clientIds = [...new Set(opts.clientIds.filter(Boolean))];
  if (clientIds.length === 0) {
    throw new ValidationError("Client identity is required for biometric verification.");
  }

  const now = new Date();
  const verificationId = opts.biometricVerificationId?.trim() || null;
  const overrideReason = opts.biometricOverrideReason?.trim() || null;

  if (verificationId) {
    const [row] = await tx
      .select()
      .from(biometricVerifications)
      .where(eq(biometricVerifications.id, verificationId))
      .for("update");

    if (!row) {
      throw new NotFoundError("Biometric verification record not found.");
    }
    if (row.status === "CONSUMED" || row.consumedAt !== null) {
      throw new ValidationError(
        "This biometric verification has already been used. Please scan again.",
      );
    }
    if (row.status !== "VERIFIED") {
      throw new ValidationError(
        `Biometric verification is not valid (status: ${row.status}). Please scan again.`,
      );
    }
    if (!row.verifiedExpiresAt || row.verifiedExpiresAt <= now) {
      await tx
        .update(biometricVerifications)
        .set({ status: "EXPIRED" })
        .where(eq(biometricVerifications.id, row.id));
      throw new ValidationError(
        "Biometric verification window has expired. Please scan the fingerprint again.",
      );
    }
    if (row.initiatedBy !== opts.actorId) {
      throw new ValidationError(
        "Biometric verification was completed by a different staff session.",
      );
    }
    if (row.purpose !== opts.purpose) {
      throw new ValidationError(
        "Biometric verification purpose does not match this action.",
      );
    }
    if (row.entityType !== opts.entityType || row.entityId !== opts.entityId) {
      throw new ValidationError("Biometric verification belongs to a different record.");
    }
    if (!clientIds.includes(row.clientId)) {
      throw new ValidationError(
        "Biometric verification does not belong to the client on this record.",
      );
    }

    await tx
      .update(biometricVerifications)
      .set({
        status: "CONSUMED",
        consumedAt: now,
        consumedByAction: opts.consumedByAction,
      })
      .where(eq(biometricVerifications.id, row.id));

    return {
      mode: "VERIFIED",
      verificationId: row.id,
      clientId: row.clientId,
      matchedFinger: row.matchedFinger,
      matchScore: row.matchScore,
      deviceSerial: row.deviceSerial,
    };
  }

  if (overrideReason) {
    assertCan(opts.actorRole, "biometrics.override");
    if (overrideReason.length < MIN_OVERRIDE_REASON_LEN) {
      throw new ValidationError(
        `Admin biometric override reason must be at least ${MIN_OVERRIDE_REASON_LEN} characters.`,
      );
    }

    const primaryClientId = clientIds[0]!;
    const [overrideRow] = await tx
      .insert(biometricVerifications)
      .values({
        clientId: primaryClientId,
        purpose: opts.purpose,
        entityType: opts.entityType,
        entityId: opts.entityId,
        status: "OVERRIDDEN",
        challengeNonce: generateChallengeNonce(),
        challengeExpiresAt: now,
        verifiedAt: now,
        verifiedExpiresAt: now,
        consumedAt: now,
        consumedByAction: opts.consumedByAction,
        matchThreshold: MATCH_SCORE_THRESHOLD,
        overrideReason,
        initiatedBy: opts.actorId,
      })
      .returning();

    if (!overrideRow) {
      throw new ValidationError("Failed to record biometric override.");
    }

    await tx.insert(auditLog).values({
      actorId: opts.actorId,
      entity: opts.entityType,
      entityId: opts.entityId,
      action: "BIOMETRIC_OVERRIDE",
      before: null,
      after: {
        verificationId: overrideRow.id,
        clientId: primaryClientId,
        purpose: opts.purpose,
        consumedByAction: opts.consumedByAction,
        overrideReason,
      },
    });

    return {
      mode: "OVERRIDDEN",
      verificationId: overrideRow.id,
      clientId: primaryClientId,
      overrideReason,
    };
  }

  // Lock any active enrolled biometrics for the target client(s) to close TOCTOU races.
  const enrolled = await tx
    .select({
      id: clientBiometrics.id,
      clientId: clientBiometrics.clientId,
      fingerPosition: clientBiometrics.fingerPosition,
    })
    .from(clientBiometrics)
    .where(
      and(
        inArray(clientBiometrics.clientId, clientIds),
        eq(clientBiometrics.ownerType, "CLIENT"),
        isNull(clientBiometrics.revokedAt),
      ),
    )
    .for("update");

  if (enrolled.length > 0) {
    throw new ValidationError(
      "Biometric fingerprint verification is required for this client before proceeding.",
    );
  }

  if (opts.requireEvenIfUnenrolled) {
    throw new ValidationError(
      "Enroll a client fingerprint before approving with biometric verification, or provide an Admin override reason.",
    );
  }

  return { mode: "UNENROLLED_SKIPPED" };
}
