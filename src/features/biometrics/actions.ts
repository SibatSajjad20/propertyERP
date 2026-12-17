"use server";

import { timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import {
  biometricVerifications,
  clientBiometrics,
  clientDocumentApprovals,
  type ApprovedDocumentSnapshotItem,
} from "@/db/schema/biometrics";
import type { BiometricVerificationPurpose, UserRole } from "@/db/schema/enums";
import {
  bookingParties,
  bookings,
  clientDocuments,
  clients,
  nextOfKin,
  reservations,
  saleParties,
  sales,
} from "@/db/schema/sales";
import { unitTransferAssignors, unitTransfers } from "@/db/schema/transfers";
import { requireSession } from "@/lib/auth";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { missingClientDocTypes, missingKinDocTypes } from "@/features/documents/required";
import {
  CHALLENGE_TTL_MS,
  MATCH_SCORE_THRESHOLD,
  MIN_ENROLL_MINUTIAE,
  MIN_VERIFY_MINUTIAE,
  PROBE_REPLAY_WINDOW_MS,
  VERIFY_FAIL_WINDOW_MS,
  VERIFY_LOCKOUT_MESSAGE,
  VERIFY_MAX_FAILURES,
  VERIFICATION_TTL_MS,
} from "./constants";
import { inspectIso19794Template } from "./iso-template";
import {
  decryptBiometricTemplate,
  encryptBiometricTemplate,
  generateChallengeNonce,
  hashBiometricTemplate,
  validateIsoTemplateBase64,
} from "./crypto";
import { assertBiometricGateInTx } from "./gate";
import {
  getBiometricGateSummary,
  getClientDocumentApprovalState,
  listActiveBiometricsForClients,
} from "./queries";
import {
  approveClientDocumentsSchema,
  completeBiometricChallengeSchema,
  enrollBiometricSchema,
  revokeBiometricSchema,
  startBiometricChallengeSchema,
} from "./schema";
import {
  assertBiometricVerifyAllowed,
  biometricVerifyLimitKey,
  BiometricVerifyLockoutError,
  clearBiometricVerifyFailures,
  recordBiometricVerifyFailure,
} from "./rate-limit";

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const res = schema.safeParse(input);
  if (!res.success) {
    throw new ValidationError(res.error.issues[0]?.message ?? "Invalid biometric input");
  }
  return res.data;
}

function assertPurposePermission(role: UserRole, purpose: BiometricVerificationPurpose) {
  switch (purpose) {
    case "BUYBACK":
      assertCan(role, "sales.buyback");
      break;
    case "BOOKING_RETURN":
      assertCan(role, "bookings.return");
      break;
    case "RESERVATION_CANCEL":
      assertCan(role, "reservations.cancel");
      break;
    case "TRANSFER_APPROVAL":
    case "TRANSFER_COMPLETION":
      assertCan(role, "transfers.approve");
      break;
    case "DOCUMENT_APPROVAL":
      assertCan(role, "documents.approve");
      break;
    case "IDENTITY_CHECK":
      assertCan(role, "biometrics.verify");
      break;
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function assertNotLockedOutInTx(
  tx: Tx,
  opts: { clientId: string; purpose: BiometricVerificationPurpose; entityId: string },
) {
  const key = biometricVerifyLimitKey(opts);
  try {
    assertBiometricVerifyAllowed(key);
  } catch (err) {
    if (err instanceof BiometricVerifyLockoutError) {
      throw new ValidationError(VERIFY_LOCKOUT_MESSAGE);
    }
    throw err;
  }

  const cutoff = new Date(Date.now() - VERIFY_FAIL_WINDOW_MS);
  const failed = await tx
    .select({ id: biometricVerifications.id })
    .from(biometricVerifications)
    .where(
      and(
        eq(biometricVerifications.clientId, opts.clientId),
        eq(biometricVerifications.purpose, opts.purpose),
        eq(biometricVerifications.entityId, opts.entityId),
        eq(biometricVerifications.status, "FAILED"),
        gt(biometricVerifications.createdAt, cutoff),
      ),
    )
    .limit(VERIFY_MAX_FAILURES);
  if (failed.length >= VERIFY_MAX_FAILURES) {
    throw new ValidationError(VERIFY_LOCKOUT_MESSAGE);
  }
}

async function expireOpenChallengesInTx(
  tx: Tx,
  opts: {
    initiatedBy: string;
    purpose: BiometricVerificationPurpose;
    entityId: string;
  },
) {
  await tx
    .update(biometricVerifications)
    .set({
      status: "EXPIRED",
      failureReason: "Superseded by a new challenge",
    })
    .where(
      and(
        eq(biometricVerifications.initiatedBy, opts.initiatedBy),
        eq(biometricVerifications.purpose, opts.purpose),
        eq(biometricVerifications.entityId, opts.entityId),
        eq(biometricVerifications.status, "CHALLENGE"),
      ),
    );
}

async function assertEntityMatchesClientInTx(
  tx: Tx,
  opts: {
    purpose: BiometricVerificationPurpose;
    entityType: string;
    entityId: string;
    clientId: string;
  },
) {
  if (opts.purpose === "DOCUMENT_APPROVAL" || opts.purpose === "IDENTITY_CHECK") {
    const [client] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, opts.clientId))
      .limit(1);
    if (!client) throw new NotFoundError("Client not found.");
    return;
  }

  if (opts.purpose === "BOOKING_RETURN") {
    const [bk] = await tx
      .select({ id: bookings.id, clientId: bookings.clientId })
      .from(bookings)
      .where(eq(bookings.id, opts.entityId))
      .limit(1);
    if (!bk) throw new NotFoundError("Booking not found.");
    if (bk.clientId === opts.clientId) return;
    const [party] = await tx
      .select({ id: bookingParties.id })
      .from(bookingParties)
      .where(
        and(
          eq(bookingParties.bookingId, bk.id),
          eq(bookingParties.clientId, opts.clientId),
        ),
      )
      .limit(1);
    if (!party) {
      throw new ValidationError("Client does not match the selected booking.");
    }
    return;
  }

  if (opts.purpose === "RESERVATION_CANCEL") {
    const [res] = await tx
      .select({ id: reservations.id, clientId: reservations.clientId })
      .from(reservations)
      .where(eq(reservations.id, opts.entityId))
      .limit(1);
    if (!res) throw new NotFoundError("Reservation not found.");
    if (res.clientId !== opts.clientId) {
      throw new ValidationError("Client does not match the selected reservation.");
    }
    return;
  }

  if (opts.purpose === "BUYBACK") {
    const [sale] = await tx
      .select({ id: sales.id, clientId: sales.clientId })
      .from(sales)
      .where(and(eq(sales.unitId, opts.entityId), eq(sales.status, "ACTIVE")))
      .limit(1);
    if (sale) {
      if (sale.clientId === opts.clientId) return;
      const [party] = await tx
        .select({ id: saleParties.id })
        .from(saleParties)
        .where(
          and(eq(saleParties.saleId, sale.id), eq(saleParties.clientId, opts.clientId)),
        )
        .limit(1);
      if (!party) {
        throw new ValidationError("Client does not match the active sale on this unit.");
      }
      return;
    }
    const [bk] = await tx
      .select({ id: bookings.id, clientId: bookings.clientId })
      .from(bookings)
      .where(and(eq(bookings.unitId, opts.entityId), eq(bookings.status, "COMPLETED")))
      .limit(1);
    if (!bk)
      throw new NotFoundError("Active sale or completed booking not found for unit.");
    if (bk.clientId === opts.clientId) return;
    const [party] = await tx
      .select({ id: bookingParties.id })
      .from(bookingParties)
      .where(
        and(
          eq(bookingParties.bookingId, bk.id),
          eq(bookingParties.clientId, opts.clientId),
        ),
      )
      .limit(1);
    if (!party) {
      throw new ValidationError("Client does not match the sold unit owner.");
    }
    return;
  }

  if (opts.purpose === "TRANSFER_APPROVAL" || opts.purpose === "TRANSFER_COMPLETION") {
    const [tr] = await tx
      .select({
        id: unitTransfers.id,
        fromClientId: unitTransfers.fromClientId,
        toClientId: unitTransfers.toClientId,
      })
      .from(unitTransfers)
      .where(eq(unitTransfers.id, opts.entityId))
      .limit(1);
    if (!tr) throw new NotFoundError("Transfer request not found.");
    if (opts.purpose === "TRANSFER_APPROVAL") {
      if (tr.fromClientId === opts.clientId) return;
      const [assignor] = await tx
        .select({ id: unitTransferAssignors.id })
        .from(unitTransferAssignors)
        .where(
          and(
            eq(unitTransferAssignors.transferId, tr.id),
            eq(unitTransferAssignors.clientId, opts.clientId),
          ),
        )
        .limit(1);
      if (!assignor) {
        throw new ValidationError("Client is not an assignor on this transfer request.");
      }
      return;
    }
    const allowed = tr.toClientId === opts.clientId || tr.fromClientId === opts.clientId;
    if (!allowed) {
      throw new ValidationError("Client is not part of this transfer request.");
    }
  }
}

export async function enrollClientBiometric(input: unknown) {
  const parsed = parse(enrollBiometricSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "biometrics.enroll");

  const { normalized, bytes } = validateIsoTemplateBase64(
    parsed.templateBase64,
    parsed.templateFormat,
  );
  const iso = inspectIso19794Template(bytes);
  if (iso.parseTrusted && iso.minutiaeCount < MIN_ENROLL_MINUTIAE) {
    throw new ValidationError(
      `Fingerprint has too few ridge details (${iso.minutiaeCount} minutiae; need at least ${MIN_ENROLL_MINUTIAE}). Place the full finger pad flat and rescan.`,
    );
  }
  const templateSha256 = hashBiometricTemplate(normalized);
  const templateEncrypted = encryptBiometricTemplate(normalized);

  const saved = await db.transaction(async (tx) => {
    const [client] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, parsed.clientId))
      .limit(1);
    if (!client) throw new NotFoundError("Client not found.");

    if (parsed.ownerType === "KIN") {
      if (!parsed.kinId) {
        throw new ValidationError("Next of kin is required.");
      }
      const [kin] = await tx
        .select({ id: nextOfKin.id, clientId: nextOfKin.clientId })
        .from(nextOfKin)
        .where(eq(nextOfKin.id, parsed.kinId))
        .limit(1);
      if (!kin || kin.clientId !== parsed.clientId) {
        throw new NotFoundError("Next of kin not found for this client.");
      }
    }

    // Reject identical template bytes registered on a different client (anti-copy guard).
    const [duplicateOtherClient] = await tx
      .select({ id: clientBiometrics.id })
      .from(clientBiometrics)
      .where(
        and(
          eq(clientBiometrics.templateSha256, templateSha256),
          ne(clientBiometrics.clientId, parsed.clientId),
          isNull(clientBiometrics.revokedAt),
        ),
      )
      .limit(1);
    if (duplicateOtherClient) {
      throw new ValidationError(
        "This biometric template is already registered to a different client.",
      );
    }

    const now = new Date();
    const activeFilters = [
      eq(clientBiometrics.clientId, parsed.clientId),
      eq(clientBiometrics.ownerType, parsed.ownerType),
      eq(clientBiometrics.fingerPosition, parsed.fingerPosition),
      isNull(clientBiometrics.revokedAt),
    ];
    if (parsed.ownerType === "KIN" && parsed.kinId) {
      activeFilters.push(eq(clientBiometrics.kinId, parsed.kinId));
    }

    const previous = await tx
      .select({ id: clientBiometrics.id })
      .from(clientBiometrics)
      .where(and(...activeFilters))
      .for("update");

    if (previous.length > 0) {
      await tx
        .update(clientBiometrics)
        .set({
          revokedAt: now,
          revokedBy: session.user.id,
          revokeReason: parsed.revokeReason?.trim() || "Re-enrolled new template",
        })
        .where(and(...activeFilters));
    }

    const [created] = await tx
      .insert(clientBiometrics)
      .values({
        ownerType: parsed.ownerType,
        clientId: parsed.clientId,
        kinId: parsed.ownerType === "KIN" ? (parsed.kinId ?? null) : null,
        fingerPosition: parsed.fingerPosition,
        templateFormat: parsed.templateFormat,
        templateEncrypted,
        templateSha256,
        qualityScore: parsed.qualityScore,
        nfiq: parsed.nfiq,
        imageWidth: parsed.imageWidth ?? null,
        imageHeight: parsed.imageHeight ?? null,
        deviceSerial: parsed.deviceSerial,
        documentId: parsed.documentId ?? null,
        enrolledBy: session.user.id,
        enrolledAt: now,
      })
      .returning();

    if (!created) {
      throw new ValidationError("Failed to store biometric template.");
    }

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "client_biometric",
      entityId: created.id,
      action: "BIOMETRIC_ENROLL",
      before: previous[0] ? { replacedBiometricId: previous[0].id } : null,
      after: {
        clientId: created.clientId,
        ownerType: created.ownerType,
        kinId: created.kinId,
        fingerPosition: created.fingerPosition,
        qualityScore: created.qualityScore,
        nfiq: created.nfiq,
        deviceSerial: created.deviceSerial,
        documentId: created.documentId,
      },
    });

    return created;
  });

  revalidatePath(`/clients/${parsed.clientId}`);
  revalidatePath("/bookings");
  revalidatePath("/sold");
  revalidatePath("/transfers");

  return {
    id: saved.id,
    clientId: saved.clientId,
    ownerType: saved.ownerType,
    fingerPosition: saved.fingerPosition,
    qualityScore: saved.qualityScore,
    nfiq: saved.nfiq,
    deviceSerial: saved.deviceSerial,
    enrolledAt: saved.enrolledAt,
  };
}

export async function revokeClientBiometric(input: unknown) {
  const parsed = parse(revokeBiometricSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "biometrics.revoke");

  const revoked = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(clientBiometrics)
      .where(
        and(
          eq(clientBiometrics.id, parsed.biometricId),
          isNull(clientBiometrics.revokedAt),
        ),
      )
      .for("update");
    if (!row) {
      throw new NotFoundError("Active biometric record not found.");
    }

    const now = new Date();
    const [updated] = await tx
      .update(clientBiometrics)
      .set({
        revokedAt: now,
        revokedBy: session.user.id,
        revokeReason: parsed.reason,
      })
      .where(eq(clientBiometrics.id, row.id))
      .returning();

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "client_biometric",
      entityId: row.id,
      action: "BIOMETRIC_REVOKE",
      before: {
        clientId: row.clientId,
        fingerPosition: row.fingerPosition,
        deviceSerial: row.deviceSerial,
      },
      after: {
        revokedAt: now.toISOString(),
        reason: parsed.reason,
      },
    });

    return updated!;
  });

  revalidatePath(`/clients/${revoked.clientId}`);
  revalidatePath("/bookings");
  revalidatePath("/sold");
  revalidatePath("/transfers");
  return { ok: true as const, id: revoked.id };
}

export async function startBiometricChallenge(input: unknown) {
  const parsed = parse(startBiometricChallengeSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "biometrics.verify");
  assertPurposePermission(session.user.role, parsed.purpose);

  return db.transaction(async (tx) => {
    await assertEntityMatchesClientInTx(tx, parsed);
    await assertNotLockedOutInTx(tx, parsed);
    await expireOpenChallengesInTx(tx, {
      initiatedBy: session.user.id,
      purpose: parsed.purpose,
      entityId: parsed.entityId,
    });

    const enrolled = await tx
      .select()
      .from(clientBiometrics)
      .where(
        and(
          eq(clientBiometrics.clientId, parsed.clientId),
          eq(clientBiometrics.ownerType, "CLIENT"),
          isNull(clientBiometrics.revokedAt),
        ),
      );

    if (enrolled.length === 0) {
      throw new ValidationError(
        "This client has no active enrolled fingerprint on file.",
      );
    }

    const candidates = enrolled.map((row) => ({
      biometricId: row.id,
      fingerPosition: row.fingerPosition,
      templateBase64: decryptBiometricTemplate(row.templateEncrypted),
    }));

    const now = new Date();
    const challengeNonce = generateChallengeNonce();
    const challengeExpiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);

    const [challenge] = await tx
      .insert(biometricVerifications)
      .values({
        clientId: parsed.clientId,
        purpose: parsed.purpose,
        entityType: parsed.entityType,
        entityId: parsed.entityId,
        status: "CHALLENGE",
        challengeNonce,
        challengeExpiresAt,
        matchThreshold: MATCH_SCORE_THRESHOLD,
        initiatedBy: session.user.id,
      })
      .returning();

    if (!challenge) {
      throw new ValidationError("Failed to issue biometric challenge.");
    }

    return {
      challengeId: challenge.id,
      challengeNonce,
      matchThreshold: challenge.matchThreshold,
      expiresAt: challengeExpiresAt.toISOString(),
      candidates,
    };
  });
}

export async function completeBiometricChallenge(input: unknown) {
  const parsed = parse(completeBiometricChallengeSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "biometrics.verify");

  const { normalized: probeNormalized, bytes: probeBytes } = validateIsoTemplateBase64(
    parsed.probeTemplateBase64,
    "ISO_19794_2",
  );
  const probeIso = inspectIso19794Template(probeBytes);
  if (probeIso.parseTrusted && probeIso.minutiaeCount < MIN_VERIFY_MINUTIAE) {
    throw new ValidationError(
      `Live scan has too few ridge details (${probeIso.minutiaeCount} minutiae; need at least ${MIN_VERIFY_MINUTIAE}). Place the full finger pad and try again.`,
    );
  }
  const probeSha256 = hashBiometricTemplate(probeNormalized);

  return db.transaction(async (tx) => {
    const [challenge] = await tx
      .select()
      .from(biometricVerifications)
      .where(eq(biometricVerifications.id, parsed.challengeId))
      .for("update");

    if (!challenge) {
      throw new NotFoundError("Biometric challenge not found.");
    }
    if (challenge.initiatedBy !== session.user.id) {
      throw new ValidationError(
        "Biometric challenge belongs to a different staff session.",
      );
    }
    assertPurposePermission(session.user.role, challenge.purpose);
    await assertNotLockedOutInTx(tx, {
      clientId: challenge.clientId,
      purpose: challenge.purpose,
      entityId: challenge.entityId,
    });
    if (challenge.status !== "CHALLENGE") {
      throw new ValidationError(
        `Biometric challenge is no longer active (status: ${challenge.status}).`,
      );
    }

    const nonceMatch =
      challenge.challengeNonce.length === parsed.challengeNonce.length &&
      timingSafeEqual(
        Buffer.from(challenge.challengeNonce, "utf8"),
        Buffer.from(parsed.challengeNonce, "utf8"),
      );
    if (!nonceMatch) {
      throw new ValidationError("Invalid biometric challenge nonce.");
    }

    const now = new Date();
    if (challenge.challengeExpiresAt <= now) {
      await tx
        .update(biometricVerifications)
        .set({ status: "EXPIRED", failureReason: "Challenge timed out" })
        .where(eq(biometricVerifications.id, challenge.id));
      throw new ValidationError(
        "Biometric challenge expired before scan completed. Please try again.",
      );
    }

    const [enrolled] = await tx
      .select()
      .from(clientBiometrics)
      .where(
        and(
          eq(clientBiometrics.id, parsed.biometricId),
          eq(clientBiometrics.clientId, challenge.clientId),
          isNull(clientBiometrics.revokedAt),
        ),
      )
      .limit(1);

    if (!enrolled) {
      throw new ValidationError("Matched biometric record is no longer active.");
    }
    if (parsed.matchedFinger !== enrolled.fingerPosition) {
      throw new ValidationError(
        "Matched finger position does not belong to the selected enrolled template.",
      );
    }

    // Anti-replay 1: Optical sensor live captures never produce byte-identical ISO templates.
    if (probeSha256 === enrolled.templateSha256) {
      await tx
        .update(biometricVerifications)
        .set({
          status: "FAILED",
          biometricId: enrolled.id,
          deviceSerial: parsed.deviceSerial,
          probeTemplateSha256: probeSha256,
          failureReason: "Replay rejected: probe matched enrolled template byte-for-byte",
        })
        .where(eq(biometricVerifications.id, challenge.id));

      await tx.insert(auditLog).values({
        actorId: session.user.id,
        entity: challenge.entityType,
        entityId: challenge.entityId,
        action: "BIOMETRIC_VERIFY_FAIL",
        before: null,
        after: {
          verificationId: challenge.id,
          clientId: challenge.clientId,
          purpose: challenge.purpose,
          reason: "REPLAY_IDENTICAL_TEMPLATE",
        },
      });

      recordBiometricVerifyFailure(
        biometricVerifyLimitKey({
          clientId: challenge.clientId,
          purpose: challenge.purpose,
          entityId: challenge.entityId,
        }),
      );
      throw new ValidationError(
        "Live scan rejected: template is identical to stored reference. Please place finger on scanner again.",
      );
    }

    // Anti-replay 2: Reject reuse of a previously captured probe template within 24h.
    const replayCutoff = new Date(now.getTime() - PROBE_REPLAY_WINDOW_MS);
    const [priorProbe] = await tx
      .select({ id: biometricVerifications.id })
      .from(biometricVerifications)
      .where(
        and(
          eq(biometricVerifications.probeTemplateSha256, probeSha256),
          inArray(biometricVerifications.status, ["VERIFIED", "CONSUMED"]),
          gt(biometricVerifications.createdAt, replayCutoff),
        ),
      )
      .limit(1);

    if (priorProbe) {
      await tx
        .update(biometricVerifications)
        .set({
          status: "FAILED",
          biometricId: enrolled.id,
          deviceSerial: parsed.deviceSerial,
          probeTemplateSha256: probeSha256,
          failureReason: "Replay rejected: duplicate probe template reused",
        })
        .where(eq(biometricVerifications.id, challenge.id));

      await tx.insert(auditLog).values({
        actorId: session.user.id,
        entity: challenge.entityType,
        entityId: challenge.entityId,
        action: "BIOMETRIC_VERIFY_FAIL",
        before: null,
        after: {
          verificationId: challenge.id,
          clientId: challenge.clientId,
          purpose: challenge.purpose,
          reason: "REPLAY_DUPLICATE_PROBE",
        },
      });

      recordBiometricVerifyFailure(
        biometricVerifyLimitKey({
          clientId: challenge.clientId,
          purpose: challenge.purpose,
          entityId: challenge.entityId,
        }),
      );
      throw new ValidationError(
        "Live scan rejected: probe template was already used. Capture a fresh scan.",
      );
    }

    if (parsed.matchScore < challenge.matchThreshold) {
      await tx
        .update(biometricVerifications)
        .set({
          status: "FAILED",
          biometricId: enrolled.id,
          matchedFinger: parsed.matchedFinger,
          matchScore: parsed.matchScore,
          probeQuality: parsed.probeQuality,
          probeNfiq: parsed.probeNfiq,
          probeTemplateSha256: probeSha256,
          deviceSerial: parsed.deviceSerial,
          failureReason: `Score ${parsed.matchScore} below threshold ${challenge.matchThreshold}`,
        })
        .where(eq(biometricVerifications.id, challenge.id));

      await tx.insert(auditLog).values({
        actorId: session.user.id,
        entity: challenge.entityType,
        entityId: challenge.entityId,
        action: "BIOMETRIC_VERIFY_FAIL",
        before: null,
        after: {
          verificationId: challenge.id,
          clientId: challenge.clientId,
          purpose: challenge.purpose,
          matchedFinger: parsed.matchedFinger,
          matchScore: parsed.matchScore,
          threshold: challenge.matchThreshold,
          deviceSerial: parsed.deviceSerial,
        },
      });

      recordBiometricVerifyFailure(
        biometricVerifyLimitKey({
          clientId: challenge.clientId,
          purpose: challenge.purpose,
          entityId: challenge.entityId,
        }),
      );

      return {
        verified: false as const,
        matchScore: parsed.matchScore,
        threshold: challenge.matchThreshold,
      };
    }

    const verifiedExpiresAt = new Date(now.getTime() + VERIFICATION_TTL_MS);

    await tx
      .update(biometricVerifications)
      .set({
        status: "EXPIRED",
        failureReason: "Superseded by a newer verification",
      })
      .where(
        and(
          eq(biometricVerifications.initiatedBy, session.user.id),
          eq(biometricVerifications.purpose, challenge.purpose),
          eq(biometricVerifications.entityId, challenge.entityId),
          eq(biometricVerifications.status, "VERIFIED"),
          ne(biometricVerifications.id, challenge.id),
        ),
      );

    await tx
      .update(biometricVerifications)
      .set({
        status: "VERIFIED",
        biometricId: enrolled.id,
        matchedFinger: enrolled.fingerPosition,
        matchScore: parsed.matchScore,
        probeQuality: parsed.probeQuality,
        probeNfiq: parsed.probeNfiq,
        probeTemplateSha256: probeSha256,
        deviceSerial: parsed.deviceSerial,
        verifiedAt: now,
        verifiedExpiresAt,
      })
      .where(eq(biometricVerifications.id, challenge.id));

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: challenge.entityType,
      entityId: challenge.entityId,
      action: "BIOMETRIC_VERIFY",
      before: null,
      after: {
        verificationId: challenge.id,
        clientId: challenge.clientId,
        purpose: challenge.purpose,
        matchedFinger: enrolled.fingerPosition,
        matchScore: parsed.matchScore,
        threshold: challenge.matchThreshold,
        probeQuality: parsed.probeQuality,
        probeNfiq: parsed.probeNfiq,
        deviceSerial: parsed.deviceSerial,
      },
    });

    clearBiometricVerifyFailures(
      biometricVerifyLimitKey({
        clientId: challenge.clientId,
        purpose: challenge.purpose,
        entityId: challenge.entityId,
      }),
    );

    return {
      verified: true as const,
      verificationId: challenge.id,
      matchedFinger: enrolled.fingerPosition,
      matchScore: parsed.matchScore,
      threshold: challenge.matchThreshold,
      deviceSerial: parsed.deviceSerial,
      expiresAt: verifiedExpiresAt.toISOString(),
    };
  });
}

export async function approveClientDocuments(input: unknown) {
  const parsed = parse(approveClientDocumentsSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "documents.approve");

  const result = await db.transaction(async (tx) => {
    const [client] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, parsed.clientId))
      .limit(1);
    if (!client) throw new NotFoundError("Client not found.");

    const docs = await tx
      .select({
        id: clientDocuments.id,
        ownerType: clientDocuments.ownerType,
        docType: clientDocuments.docType,
        storagePath: clientDocuments.storagePath,
      })
      .from(clientDocuments)
      .where(
        and(
          eq(clientDocuments.clientId, parsed.clientId),
          isNull(clientDocuments.replacedAt),
        ),
      );

    const presence = docs.map((d) => ({
      ownerType: d.ownerType,
      docType: d.docType,
      replacedAt: null,
    }));
    const missingClient = missingClientDocTypes(presence);
    const missingKin = parsed.kinId ? missingKinDocTypes(presence) : [];
    if (missingClient.length > 0 || missingKin.length > 0) {
      throw new ValidationError(
        "Upload all required buyer and nominee documents before approving.",
      );
    }

    const gate = await assertBiometricGateInTx(tx, {
      clientIds: [parsed.clientId],
      purpose: "DOCUMENT_APPROVAL",
      entityType: "client_document",
      entityId: parsed.clientId,
      actorId: session.user.id,
      actorRole: session.user.role,
      consumedByAction: "approveClientDocuments",
      biometricVerificationId: parsed.biometricVerificationId,
      biometricOverrideReason: parsed.biometricOverrideReason,
      requireEvenIfUnenrolled: true,
    });

    const now = new Date();
    await tx
      .update(clientDocumentApprovals)
      .set({ supersededAt: now })
      .where(
        and(
          eq(clientDocumentApprovals.clientId, parsed.clientId),
          isNull(clientDocumentApprovals.supersededAt),
        ),
      );

    const snapshot: ApprovedDocumentSnapshotItem[] = docs.map((d) => ({
      id: d.id,
      ownerType: d.ownerType,
      docType: d.docType,
      storagePath: d.storagePath,
    }));

    const approvalMethod = gate.mode === "OVERRIDDEN" ? "ADMIN_OVERRIDE" : "BIOMETRIC";

    const [approval] = await tx
      .insert(clientDocumentApprovals)
      .values({
        clientId: parsed.clientId,
        kinId: parsed.kinId ?? null,
        verificationId:
          gate.mode === "VERIFIED" || gate.mode === "OVERRIDDEN"
            ? gate.verificationId
            : null,
        approvalMethod,
        overrideReason: gate.mode === "OVERRIDDEN" ? gate.overrideReason : null,
        notes: parsed.notes?.trim() || null,
        documentSnapshot: snapshot,
        approvedBy: session.user.id,
        approvedAt: now,
      })
      .returning();

    if (!approval) {
      throw new ValidationError("Failed to record document approval.");
    }

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "client_document",
      entityId: parsed.clientId,
      action: "DOCUMENT_APPROVE",
      before: null,
      after: {
        approvalId: approval.id,
        approvalMethod,
        verificationId: approval.verificationId,
        documentCount: snapshot.length,
        overrideReason: approval.overrideReason,
      },
    });

    return approval;
  });

  revalidatePath(`/clients/${parsed.clientId}`);
  revalidatePath("/bookings");
  revalidatePath("/sold");

  return { id: result.id, approvalMethod: result.approvalMethod };
}

export async function getBiometricGateContextAction(input: { clientIds: string[] }) {
  const session = await requireSession();
  assertCan(session.user.role, "biometrics.read");
  const ids = z.array(z.string().uuid()).min(1).max(10).parse(input.clientIds);
  return getBiometricGateSummary(ids);
}

export async function getClientDocumentsBiometricStateAction(input: {
  clientIds: string[];
  primaryClientId: string;
  kinId?: string | null;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "biometrics.read");
  const parsed = z
    .object({
      clientIds: z.array(z.string().uuid()).min(1).max(10),
      primaryClientId: z.string().uuid(),
      kinId: z.string().uuid().nullable().optional(),
    })
    .parse(input);

  const [biometrics, approval] = await Promise.all([
    listActiveBiometricsForClients(parsed.clientIds),
    getClientDocumentApprovalState(parsed.primaryClientId, parsed.kinId),
  ]);

  return { biometrics, approval };
}
