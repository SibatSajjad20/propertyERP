/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
"use server";

import { and, asc, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { revalidatePath, revalidateTag } from "next/cache";
import type { z } from "zod";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import {
  bookingParties,
  bookings,
  buybacks,
  clientDocuments,
  clients,
  commissionPayments,
  commissions,
  installments,
  nextOfKin,
  payments,
  receipts,
  refunds,
  reservationPayments,
  reservations,
  saleParties,
  sales,
} from "@/db/schema/sales";
import { assertBiometricGateInTx } from "@/features/biometrics/gate";
import type { CommissionStatus } from "@/db/schema/enums";
import { upsertClientAndKin } from "./client-upsert";
import { insertBookingParties, insertSaleParties, upsertDealBuyers } from "./parties";
import { resolveOptionalPaymentProof } from "@/features/documents/payment-proof-helpers";
import { assertNoOpenTransfer } from "@/features/transfers/lock";
import {
  allocateBookingNumber,
  allocateDocumentNumbers,
  allocatePaymentReceiptNumber,
  allocateReceiptNumber,
  allocateTokenReceiptNumber,
} from "./document-numbers";
import { requiredDocumentErrorMessage } from "@/features/documents/required";
import {
  cancelReservationInvoicesInTx,
  syncBookingInvoicesInTx,
  syncReservationInvoicesInTx,
} from "@/features/billing/sync";
import { recalculateInstallmentAllocations } from "@/features/installments/calculator";
import { computeDownPaymentRollover } from "./down-payment-rollover";
import { units } from "@/db/schema/units";
import { invalidateDashboardBundleCache } from "@/features/dashboard/queries";
import { formatCnic } from "./schema";
import { requireSession } from "@/lib/auth";
import { assertCan, can } from "@/lib/permissions";

export async function findClientByCnic(cnic: string) {
  const session = await requireSession();
  if (
    !can(session.user.role, "bookings.create") &&
    !can(session.user.role, "sales.create") &&
    !can(session.user.role, "reservations.create")
  ) {
    assertCan(session.user.role, "bookings.create");
  }

  const trimmed = cnic.trim();
  if (!trimmed) return null;
  const normalized = formatCnic(trimmed);

  const [client] = await db
    .select()
    .from(clients)
    .where(or(eq(clients.cnic, normalized), eq(clients.cnic, trimmed)))
    .limit(1);

  if (!client) return null;

  const [kin] = await db
    .select()
    .from(nextOfKin)
    .where(eq(nextOfKin.clientId, client.id))
    .limit(1);

  const documents = await db
    .select({
      id: clientDocuments.id,
      ownerType: clientDocuments.ownerType,
      clientId: clientDocuments.clientId,
      kinId: clientDocuments.kinId,
      docType: clientDocuments.docType,
      mimeType: clientDocuments.mimeType,
      replacedAt: clientDocuments.replacedAt,
    })
    .from(clientDocuments)
    .where(
      and(eq(clientDocuments.clientId, client.id), isNull(clientDocuments.replacedAt)),
    );

  return { client, nextOfKin: kin ?? null, documents };
}

function parseInput<T>(
  schema: z.ZodType<T>,
  input: unknown,
  defaultMessage = "Invalid input data",
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const message = issue ? issue.message : defaultMessage;
    throw new ValidationError(message);
  }
  return result.data;
}
import {
  errorMessage,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { logger } from "@/lib/logger";

function formatActionError(err: unknown): string {
  const pgCode =
    typeof err === "object" && err !== null
      ? ((err as { code?: string; cause?: { code?: string } }).code ??
        (err as { cause?: { code?: string } }).cause?.code)
      : undefined;
  if (pgCode === "23505") {
    return "A duplicate record conflict occurred. Please retry.";
  }
  return errorMessage(err);
}
import { effectivePricingArea } from "@/lib/area";
import { computeTotalPrice, formatDecimal, parseDecimal } from "@/lib/money";
import { changeUnitStatusInTx } from "@/features/units/status-service";
import { isImportedPlaceholderSale } from "@/features/import/sold-placeholder";
import { noteAutoExpirableReservation } from "./cron";
import { recordInstallmentPayment } from "@/features/installments/actions";
import {
  allocatePayment,
  calculateBuyback,
  calculateBuybackWithCommission,
  calculateCommission,
  calculateDiscount,
  calculateRefund,
  generateSchedule,
  MAX_SALES_DISCOUNT_PERCENT,
} from "./calculator";
import {
  adjustDownPaymentShortfallSchema,
  buybackSaleSchema,
  approveDiscountSchema,
  correctImportedSaleSchema,
  cancelReservationSchema,
  createBookingSchema,
  createDirectSaleSchema,
  createReservationSchema,
  extendReservationSchema,
  recordCommissionPayoutSchema,
  recordPaymentSchema,
  recordReservationTokenPaymentSchema,
  rejectDiscountSchema,
  returnBookingSchema,
  voidCommissionPaymentSchema,
  voidReservationTokenPaymentSchema,
} from "./schema";

function deriveCommissionStatus(
  commissionAmountPaisa: bigint,
  paidPaisa: bigint,
  recoveredPaisa: bigint,
): CommissionStatus {
  if (recoveredPaisa > 0n && recoveredPaisa >= paidPaisa) return "RECOVERED";
  if (commissionAmountPaisa > 0n && paidPaisa >= commissionAmountPaisa) return "PAID";
  if (paidPaisa > 0n) return "PARTIAL";
  return "PENDING";
}

function revalidateSalesPaths(unitId?: string, bookingId?: string) {
  invalidateDashboardBundleCache();
  revalidateTag("dashboard", "max");
  revalidateTag("report-summary", "max");
  revalidatePath("/inventory");
  revalidatePath("/bookings");
  revalidatePath("/reservations");
  revalidatePath("/billing");
  revalidatePath("/sold");
  revalidatePath("/reports/commissions");
  revalidatePath("/requests");
  revalidatePath("/");
  if (unitId) revalidatePath(`/units/${unitId}`);
  if (bookingId) {
    revalidatePath(`/bookings/${bookingId}`);
    revalidatePath(`/sold/${bookingId}`);
  }
}

async function requireClientDocuments(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  clientId: string,
  kinId: string,
) {
  const docs = await tx
    .select({
      ownerType: clientDocuments.ownerType,
      docType: clientDocuments.docType,
      replacedAt: clientDocuments.replacedAt,
      kinId: clientDocuments.kinId,
    })
    .from(clientDocuments)
    .where(
      and(eq(clientDocuments.clientId, clientId), isNull(clientDocuments.replacedAt)),
    );

  const relevant = docs.filter(
    (doc) =>
      doc.ownerType === "CLIENT" || (doc.ownerType === "KIN" && doc.kinId === kinId),
  );
  const message = requiredDocumentErrorMessage(relevant);
  if (message) throw new ValidationError(message);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function requireDealDocuments(
  tx: Tx,
  buyers: Array<{ client: { id: string }; kin: { id: string } | null }>,
) {
  for (const [index, buyer] of buyers.entries()) {
    if (!buyer.kin) continue;
    try {
      await requireClientDocuments(tx, buyer.client.id, buyer.kin.id);
    } catch (err) {
      if (err instanceof ValidationError && buyers.length > 1) {
        const who = index === 0 ? "Buyer 1" : `Co-buyer ${index + 1}`;
        throw new ValidationError(`${who}: ${err.message}`);
      }
      throw err;
    }
  }
}

async function nextBookingNumber(tx: Tx, date = new Date()): Promise<string> {
  return allocateBookingNumber(tx, date);
}

async function nextReceiptNumber(tx: Tx, date = new Date()): Promise<string> {
  return allocatePaymentReceiptNumber(tx, date);
}

async function nextTokenReceiptNumber(tx: Tx, date = new Date()): Promise<string> {
  return allocateTokenReceiptNumber(tx, date);
}

export async function createReservation(input: unknown) {
  const parsed = parseInput(createReservationSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "reservations.create");

  const created = await db.transaction(async (tx) => {
    const { client } = await upsertClientAndKin(tx, parsed.client, parsed.nextOfKin);

    const [unit] = await tx
      .select()
      .from(units)
      .where(and(eq(units.id, parsed.unitId), isNull(units.archivedAt)))
      .for("update");

    if (!unit) {
      throw new NotFoundError("Unit not found");
    }

    if (!unit.isSellable) {
      throw new ValidationError("This unit is not sellable.");
    }

    if (unit.status !== "AVAILABLE") {
      throw new ValidationError(
        `Unit ${unit.unitCode} is not available for reservation (current status: ${unit.status}).`,
      );
    }

    const startAt = new Date();
    let expiresAt: Date;
    if (parsed.customExpiryDate) {
      expiresAt = new Date(parsed.customExpiryDate);
      if (isNaN(expiresAt.getTime()) || expiresAt <= startAt) {
        throw new ValidationError("Custom expiry date must be in the future.");
      }
    } else {
      expiresAt = new Date(startAt.getTime() + parsed.durationDays * 24 * 60 * 60 * 1000);
    }

    // Change unit status: AVAILABLE -> RESERVED
    await changeUnitStatusInTx(
      tx,
      {
        unitId: unit.id,
        expectedVersion: unit.version,
        toStatus: "RESERVED",
        reason: `Reserved for ${client.fullName} until ${expiresAt.toISOString().slice(0, 10)}`,
        bookingRef: `RES-${unit.unitCode}`,
      },
      session.user,
    );

    const tokenPaisa =
      parsed.tokenAmount && parsed.tokenAmount.trim() !== ""
        ? parseDecimal(parsed.tokenAmount)
        : 0n;
    const targetDpPaisa =
      parsed.targetDownPayment && parsed.targetDownPayment.trim() !== ""
        ? parseDecimal(parsed.targetDownPayment)
        : 0n;
    const hasToken = tokenPaisa > 0n;
    if (hasToken && !parsed.tokenPaymentMethod) {
      throw new ValidationError("Select a payment method for the token amount.");
    }
    const tokenReceiptNo = hasToken ? await nextTokenReceiptNumber(tx) : null;

    const [reservation] = await tx
      .insert(reservations)
      .values({
        unitId: unit.id,
        clientId: client.id,
        startAt,
        expiresAt,
        durationDays: parsed.durationDays,
        status: "ACTIVE",
        tokenAmount: formatDecimal(tokenPaisa),
        targetDownPayment: targetDpPaisa > 0n ? formatDecimal(targetDpPaisa) : null,
        tokenPaymentMethod: hasToken ? (parsed.tokenPaymentMethod ?? "CASH") : null,
        tokenChequeNo: hasToken ? parsed.tokenChequeNo?.trim() || null : null,
        tokenBank: hasToken ? parsed.tokenBank?.trim() || null : null,
        tokenReference: hasToken ? parsed.tokenReference?.trim() || null : null,
        tokenReceiptNo,
        tokenPaidAt: hasToken ? startAt : null,
        notes: parsed.notes?.trim() || null,
        createdBy: session.user.id,
      })
      .returning();

    if (!reservation) throw new Error("Failed to create reservation");

    if (hasToken && tokenReceiptNo) {
      const tokenProof = resolveOptionalPaymentProof(
        parsed.tokenProofPath,
        parsed.tokenProofMimeType,
      );
      await tx.insert(reservationPayments).values({
        reservationId: reservation.id,
        receiptNo: tokenReceiptNo,
        paymentType: parsed.tokenPaymentType,
        amount: formatDecimal(tokenPaisa),
        method: parsed.tokenPaymentMethod ?? "CASH",
        chequeNo: parsed.tokenChequeNo?.trim() || null,
        bank: parsed.tokenBank?.trim() || null,
        reference: parsed.tokenReference?.trim() || null,
        paidAt: startAt,
        proofPath: tokenProof.proofPath,
        proofMimeType: tokenProof.proofMimeType,
        proofUploadedAt: tokenProof.proofUploadedAt,
        notes:
          parsed.notes?.trim() ||
          (parsed.tokenPaymentType === "DOWN_PAYMENT"
            ? "Initial partial down payment"
            : "Initial token payment"),
        receivedBy: session.user.id,
      });
    }

    return reservation;
  });

  logger.info(
    { reservationId: created.id, actorId: session.user.id },
    "reservation created",
  );
  if (parseDecimal(created.tokenAmount ?? "0") <= 0n) {
    noteAutoExpirableReservation(created.expiresAt);
  }
  revalidateSalesPaths(parsed.unitId);
  return created;
}

export async function cancelReservation(input: unknown) {
  const parsed = parseInput(cancelReservationSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "reservations.cancel");

  const cancelled = await db.transaction(async (tx) => {
    const [res] = await tx
      .select()
      .from(reservations)
      .where(eq(reservations.id, parsed.reservationId))
      .for("update");

    if (!res) {
      throw new NotFoundError("Reservation not found");
    }

    if (res.status !== "ACTIVE") {
      throw new ValidationError(`Reservation is already ${res.status.toLowerCase()}.`);
    }

    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, res.unitId))
      .for("update");

    if (!unit) {
      throw new NotFoundError("Unit not found");
    }

    await assertBiometricGateInTx(tx, {
      clientIds: [res.clientId],
      purpose: "RESERVATION_CANCEL",
      entityType: "reservation",
      entityId: res.id,
      actorId: session.user.id,
      actorRole: session.user.role,
      consumedByAction: "cancelReservation",
      biometricVerificationId: parsed.biometricVerificationId,
      biometricOverrideReason: parsed.biometricOverrideReason,
      requireEvenIfUnenrolled: true,
    });

    // Change unit status: RESERVED -> AVAILABLE
    await changeUnitStatusInTx(
      tx,
      {
        unitId: unit.id,
        expectedVersion: unit.version,
        toStatus: "AVAILABLE",
        reason: parsed.reason,
      },
      session.user,
    );

    const [updatedRes] = await tx
      .update(reservations)
      .set({
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledReason: parsed.reason,
        updatedAt: new Date(),
      })
      .where(eq(reservations.id, res.id))
      .returning();

    if (!updatedRes) throw new Error("Failed to cancel reservation");
    await cancelReservationInvoicesInTx(
      tx,
      res.id,
      `Reservation cancelled: ${parsed.reason}`,
    );
    return updatedRes;
  });

  logger.info(
    { reservationId: cancelled.id, actorId: session.user.id },
    "reservation cancelled",
  );
  revalidateSalesPaths(cancelled.unitId);
  return cancelled;
}

export async function extendReservation(input: unknown) {
  const parsed = parseInput(extendReservationSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "reservations.extend");

  const updated = await db.transaction(async (tx) => {
    const [res] = await tx
      .select()
      .from(reservations)
      .where(eq(reservations.id, parsed.reservationId))
      .for("update");

    if (!res) throw new NotFoundError("Reservation not found");
    if (res.status !== "ACTIVE") {
      throw new ValidationError("Can only extend active reservations.");
    }
    const now = new Date();
    const currentExpiry = new Date(res.expiresAt);
    if (currentExpiry <= now) {
      throw new ValidationError("Cannot extend an already expired reservation.");
    }

    const newExpiry = new Date(
      currentExpiry.getTime() + parsed.additionalDays * 24 * 60 * 60 * 1000,
    );

    const [row] = await tx
      .update(reservations)
      .set({
        expiresAt: newExpiry,
        durationDays: res.durationDays + parsed.additionalDays,
        updatedAt: now,
      })
      .where(and(eq(reservations.id, res.id), eq(reservations.status, "ACTIVE")))
      .returning();

    if (!row) throw new Error("Failed to extend reservation");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "reservation",
      entityId: row.id,
      action: "RESERVATION_EXTEND",
      before: {
        expiresAt: res.expiresAt,
        durationDays: res.durationDays,
      },
      after: {
        expiresAt: row.expiresAt,
        durationDays: row.durationDays,
        additionalDays: parsed.additionalDays,
      },
    });

    return row;
  });

  logger.info(
    { reservationId: updated.id, actorId: session.user.id },
    "reservation extended",
  );
  revalidateSalesPaths(updated.unitId);
  return updated;
}

function resolveBookingDate(bookingDate?: string): Date {
  if (!bookingDate || bookingDate.trim() === "") {
    return new Date();
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bookingDate.trim());
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    if (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() + 1 === m &&
      dt.getUTCDate() === d
    ) {
      return dt;
    }
  }
  throw new ValidationError("Please provide a valid booking date.");
}

export async function createBooking(input: unknown) {
  try {
    const parsed = parseInput(createBookingSchema, input);
    const session = await requireSession();
    assertCan(session.user.role, "bookings.create");

    const created = await db.transaction(async (tx) => {
      const savedBuyers = await upsertDealBuyers(
        tx,
        { client: parsed.client, nextOfKin: parsed.nextOfKin },
        parsed.jointBuyers ?? [],
      );
      const { client, kin } = savedBuyers[0]!;
      if (!kin) {
        throw new ValidationError("Next of kin is required");
      }
      if (savedBuyers.some((b) => !b.kin)) {
        throw new ValidationError("Next of kin is required for every buyer.");
      }
      await requireDealDocuments(tx, savedBuyers);
      const partyClientIds = savedBuyers.map((b) => b.client.id);

      const [unit] = await tx
        .select()
        .from(units)
        .where(and(eq(units.id, parsed.unitId), isNull(units.archivedAt)))
        .for("update");

      if (!unit) {
        throw new NotFoundError("Unit not found");
      }

      if (!unit.isSellable) {
        throw new ValidationError("This unit is not sellable.");
      }

      const [openBooking] = await tx
        .select({ id: bookings.id, status: bookings.status })
        .from(bookings)
        .where(
          and(
            eq(bookings.unitId, unit.id),
            sql`${bookings.status} in ('ACTIVE', 'PENDING_DISCOUNT')`,
          ),
        )
        .limit(1);
      if (openBooking) {
        throw new ValidationError(
          openBooking.status === "PENDING_DISCOUNT"
            ? "This unit already has a booking waiting for discount approval."
            : "This unit already has an active booking.",
        );
      }

      let activeReservation: typeof reservations.$inferSelect | undefined;
      if (parsed.reservationId) {
        const [lockedReservation] = await tx
          .select()
          .from(reservations)
          .where(eq(reservations.id, parsed.reservationId))
          .for("update");
        if (!lockedReservation) {
          throw new NotFoundError("Reservation not found");
        }
        if (lockedReservation.unitId !== unit.id) {
          throw new ValidationError("Reservation does not match the selected unit.");
        }
        if (lockedReservation.status !== "ACTIVE") {
          throw new ValidationError(
            `Cannot convert a ${lockedReservation.status.toLowerCase()} reservation.`,
          );
        }
        if (lockedReservation.expiresAt <= new Date()) {
          throw new ValidationError("Reservation has expired.");
        }
        if (lockedReservation.clientId !== client.id) {
          throw new ValidationError("Client CNIC does not match the reservation holder.");
        }
        activeReservation = lockedReservation;
      } else {
        const [matchedReservation] = await tx
          .select()
          .from(reservations)
          .where(
            and(
              eq(reservations.unitId, unit.id),
              eq(reservations.clientId, client.id),
              eq(reservations.status, "ACTIVE"),
              gt(reservations.expiresAt, new Date()),
            ),
          )
          .for("update");
        activeReservation = matchedReservation;
      }

      // Unit must be AVAILABLE or RESERVED by this client
      if (unit.status !== "AVAILABLE") {
        if (unit.status === "RESERVED") {
          if (!activeReservation) {
            throw new ValidationError(
              `Unit is currently reserved by another client or reservation expired.`,
            );
          }
        } else {
          throw new ValidationError(`Unit is not available (status: ${unit.status}).`);
        }
      }

      const listPricePkr = computeTotalPrice(
        unit.ratePerSqftPkr,
        effectivePricingArea(unit.grossAreaSqft, unit.netAreaSqft),
        unit.priceAdjustmentPkr,
      );

      // Calculate discount & enforce permissions
      const discountCalc = calculateDiscount(
        listPricePkr,
        parsed.discountType,
        parsed.discountValue,
      );

      if (discountCalc.requiresAdmin) {
        if (!parsed.discountReason || parsed.discountReason.trim().length === 0) {
          throw new ValidationError("A reason is required for discounts exceeding 10%.");
        }
      }
      const pendingDiscountApproval =
        discountCalc.requiresAdmin && !can(session.user.role, "sales.large_discount");

      const netPricePkr = discountCalc.netPricePkr;
      const netPricePaisa = parseDecimal(netPricePkr);

      const useDownValue =
        parsed.downPaymentValue && parsed.downPaymentValue.trim() !== "";
      const effectiveDownType = useDownValue ? parsed.downPaymentType : "AMOUNT";
      const effectiveDownValue = useDownValue
        ? parsed.downPaymentValue!
        : (parsed.downPaymentPkr ?? "0");

      const usePossValue = parsed.possessionValue && parsed.possessionValue.trim() !== "";
      const effectivePossType = usePossValue ? parsed.possessionType : "AMOUNT";
      const effectivePossValue = usePossValue
        ? parsed.possessionValue!
        : (parsed.possessionAmountPkr ?? "0");

      const milestoneMode = parsed.optionalMilestoneMode;
      const effectiveBalloonType = parsed.balloonType ?? "PERCENT";
      const effectiveBalloonValue =
        milestoneMode === "NONE" || milestoneMode === "POST_POSSESSION"
          ? "0"
          : (parsed.balloonValue ?? "0");

      const effectivePostPossType = parsed.postPossessionType ?? "PERCENT";
      const effectivePostPossValue =
        milestoneMode === "NONE" || milestoneMode === "BALLOON"
          ? "0"
          : (parsed.postPossessionValue ?? "0");

      const hasBalloonInput =
        effectiveBalloonValue.trim() !== "" && parseDecimal(effectiveBalloonValue) > 0n;
      const hasPostPossInput =
        effectivePostPossValue.trim() !== "" && parseDecimal(effectivePostPossValue) > 0n;

      if (hasBalloonInput && hasPostPossInput) {
        throw new ValidationError(
          "Select either Balloon Payment or Post-Possession Amount, not both.",
        );
      }

      let parsedPostPossDueDate: Date | null = null;
      if (hasPostPossInput) {
        if (!parsed.postPossessionDueDate?.trim()) {
          throw new ValidationError(
            "Please select a due date for the Post-Possession payment.",
          );
        }
        const dt = new Date(parsed.postPossessionDueDate);
        if (isNaN(dt.getTime())) {
          throw new ValidationError(
            "Please provide a valid due date for the Post-Possession payment.",
          );
        }
        parsedPostPossDueDate = dt;
      }

      // Check token adjustment from reservation
      const availableTokenPaisa =
        activeReservation && parsed.adjustTokenAmount !== false
          ? parseDecimal(activeReservation.tokenAmount || "0")
          : 0n;

      const schedule = generateSchedule({
        listPricePkr,
        discountType: parsed.discountType,
        discountValue: parsed.discountValue,
        downPaymentType: effectiveDownType,
        downPaymentValue: effectiveDownValue,
        possessionType: effectivePossType,
        possessionValue: effectivePossValue,
        postPossessionType: hasPostPossInput ? effectivePostPossType : null,
        postPossessionValue: hasPostPossInput ? effectivePostPossValue : "0",
        postPossessionDueDate: parsedPostPossDueDate,
        balloonType: hasBalloonInput ? effectiveBalloonType : null,
        balloonValue: hasBalloonInput ? effectiveBalloonValue : "0",
        tokenAdjustedPkr: formatDecimal(availableTokenPaisa),
        plan: parsed.plan,
        installmentCount: parsed.installmentCount,
        installmentRounding: parsed.installmentRounding,
        startDate: new Date(parsed.startDate),
      });

      const downPaymentPaisa = parseDecimal(schedule.downPaymentPkr);
      const possessionPaisa = parseDecimal(schedule.possessionAmountPkr);

      if (downPaymentPaisa <= 0n) {
        throw new ValidationError("Down payment must be greater than 0.");
      }
      if (possessionPaisa <= 0n) {
        throw new ValidationError(
          "Possession payment is required and must be greater than 0.",
        );
      }
      if (!schedule.isValid) {
        throw new ValidationError(
          schedule.validationError ||
            "Down payment, balloon payments, and possession amount exceed net price.",
        );
      }

      const bookedAt = resolveBookingDate(parsed.bookingDate);
      const bookingNo = await nextBookingNumber(tx, bookedAt);
      const receiptNo = await nextReceiptNumber(tx, bookedAt);
      const numbers = await allocateDocumentNumbers(tx, unit.unitCode, bookedAt);

      const netDownPaymentPayablePaisa = parseDecimal(schedule.payableDownPaymentNowPkr);
      const tokenAdjustedPaisa = parseDecimal(schedule.tokenAdjustedPkr);
      const receivedNowPaisa =
        parsed.amountReceivedNowPkr !== undefined &&
        parsed.amountReceivedNowPkr.trim() !== ""
          ? parseDecimal(parsed.amountReceivedNowPkr)
          : netDownPaymentPayablePaisa;

      if (receivedNowPaisa < 0n) {
        throw new ValidationError("Amount received today cannot be negative.");
      }
      if (receivedNowPaisa > netDownPaymentPayablePaisa) {
        throw new ValidationError(
          `Amount received today (${formatDecimal(receivedNowPaisa)}) cannot exceed the down payment payable now (${formatDecimal(netDownPaymentPayablePaisa)}). Record additional payments after creating the booking.`,
        );
      }

      const initialPaidTotalPaisa = tokenAdjustedPaisa + receivedNowPaisa;
      const isFullyPaid = initialPaidTotalPaisa >= netPricePaisa;

      const persistedBalloonType =
        effectiveBalloonType === "REMAINING_PERCENT" ? "AMOUNT" : effectiveBalloonType;
      const persistedBalloonInputValue =
        effectiveBalloonType === "REMAINING_PERCENT"
          ? schedule.balloonTotalAmountPkr
          : effectiveBalloonValue || "0";

      // Insert booking
      const [booking] = await tx
        .insert(bookings)
        .values({
          unitId: unit.id,
          clientId: client.id,
          bookingNo,
          serialNo: numbers.serialNo,
          applicationFormNo: numbers.applicationFormNo,
          registrationNo: numbers.registrationNo,
          listPrice: listPricePkr,
          discountType: parsed.discountType || null,
          discountValue: parsed.discountValue || "0.00",
          discountReason: parsed.discountReason?.trim() || null,
          netPrice: netPricePkr,
          downPaymentType: effectiveDownType,
          downPaymentInputValue: effectiveDownValue,
          downPayment: schedule.downPaymentPkr,
          possessionType: effectivePossType,
          possessionInputValue: effectivePossValue,
          possessionAmount: schedule.possessionAmountPkr,
          postPossessionType: effectivePostPossType,
          postPossessionInputValue: hasPostPossInput ? effectivePostPossValue : "0",
          postPossessionAmount: schedule.postPossessionAmountPkr,
          postPossessionDueDate: schedule.postPossessionDueDate,
          balloonType: persistedBalloonType,
          balloonInputValue: hasBalloonInput ? persistedBalloonInputValue : "0",
          balloonAmountPerYear: schedule.balloonAmountPerYearPkr,
          balloonTotalAmount: schedule.balloonTotalAmountPkr,
          tokenAdjustedAmount: schedule.tokenAdjustedPkr,
          reservationId: activeReservation?.id ?? null,
          plan: parsed.plan,
          installmentCount: parsed.installmentCount,
          startDate: new Date(parsed.startDate),
          status: pendingDiscountApproval
            ? "PENDING_DISCOUNT"
            : isFullyPaid
              ? "COMPLETED"
              : "ACTIVE",
          paidTotal: formatDecimal(initialPaidTotalPaisa),
          salesAgent: session.user.name,
          bookingOffice: "SARDAR'S MALL",
          createdBy: session.user.id,
          createdAt: bookedAt,
        })
        .returning();

      if (!booking) throw new Error("Failed to create booking");

      await insertBookingParties(tx, booking.id, partyClientIds);

      // Convert existing active reservation and link token adjustment
      if (activeReservation) {
        await tx
          .update(reservations)
          .set({
            status: "CONVERTED",
            tokenAdjustedToBookingId:
              parseDecimal(schedule.tokenAdjustedPkr) > 0n ? booking.id : null,
            updatedAt: new Date(),
          })
          .where(eq(reservations.id, activeReservation.id));
        await syncReservationInvoicesInTx(tx, activeReservation.id);
      }

      // Insert installments (REGULAR + BALLOON + POSSESSION)
      if (schedule.installments.length > 0) {
        await tx.insert(installments).values(
          schedule.installments.map((inst) => ({
            bookingId: booking.id,
            seq: inst.seq,
            type: inst.type,
            label: inst.label,
            dueDate: inst.dueDate,
            amount: inst.amountPkr,
            paidAmount: "0.00",
            status: "PENDING" as const,
          })),
        );
      }

      // Insert down payment transaction for the actual amount collected today
      // (Token amount is already recorded on the reservation and adjusted above so reports never double-count)
      if (receivedNowPaisa > 0n) {
        const tokenNote =
          tokenAdjustedPaisa > 0n
            ? ` (after Rs ${schedule.tokenAdjustedPkr} token adjustment)`
            : "";
        const partialNote =
          receivedNowPaisa < netDownPaymentPayablePaisa ? " [Partial Down Payment]" : "";
        const dpProof = resolveOptionalPaymentProof(
          parsed.proofPath,
          parsed.proofMimeType,
        );
        await tx.insert(payments).values({
          bookingId: booking.id,
          receiptNo,
          category: "DOWN_PAYMENT",
          amount: formatDecimal(receivedNowPaisa),
          surchargeAmount: "0.00",
          method: parsed.paymentMethod,
          chequeNo: parsed.chequeNo?.trim() || null,
          bank: parsed.bank?.trim() || null,
          reference: parsed.notes?.trim() || parsed.chequeNo?.trim() || "Down payment",
          paidAt: bookedAt,
          proofPath: dpProof.proofPath,
          proofMimeType: dpProof.proofMimeType,
          proofUploadedAt: dpProof.proofUploadedAt,
          notes: `${parsed.notes?.trim() || "Down payment on booking"}${partialNote}${tokenNote}`,
          receivedBy: session.user.id,
        });
      }

      // Insert commission (strictly internal; never touches client netPrice, schedule, or payments)
      if (parsed.commission?.enabled) {
        assertCan(session.user.role, "commissions.manage");
        const commInput = parsed.commission;
        const commCalc = calculateCommission(
          netPricePkr,
          commInput.commissionType,
          commInput.commissionValue,
        );
        const commissionPaisa = parseDecimal(commCalc.commissionAmountPkr);
        if (commissionPaisa <= 0n) {
          throw new ValidationError("Commission amount must be greater than 0.");
        }
        if (commissionPaisa > netPricePaisa) {
          throw new ValidationError(
            "Commission amount cannot exceed the net unit price.",
          );
        }

        const paidNowPaisa =
          commInput.paidNowPkr !== undefined && commInput.paidNowPkr.trim() !== ""
            ? parseDecimal(commInput.paidNowPkr)
            : 0n;
        if (paidNowPaisa < 0n) {
          throw new ValidationError("Commission paid amount cannot be negative.");
        }
        if (paidNowPaisa > commissionPaisa) {
          throw new ValidationError(
            `Commission paid today (${formatDecimal(paidNowPaisa)}) cannot exceed total commission (${commCalc.commissionAmountPkr}).`,
          );
        }

        const initialStatus = deriveCommissionStatus(commissionPaisa, paidNowPaisa, 0n);

        const [commissionRow] = await tx
          .insert(commissions)
          .values({
            bookingId: booking.id,
            unitId: unit.id,
            brokerName: commInput.brokerName.trim(),
            brokerCnic: commInput.brokerCnic,
            brokerPhone: commInput.brokerPhone.trim(),
            commissionType: commInput.commissionType,
            commissionInputValue: commInput.commissionValue,
            commissionAmount: commCalc.commissionAmountPkr,
            paidAmount: formatDecimal(paidNowPaisa),
            recoveredAmount: "0.00",
            status: initialStatus,
            notes: commInput.notes?.trim() || null,
            createdBy: session.user.id,
          })
          .returning();

        if (!commissionRow) {
          throw new Error("Failed to save commission");
        }

        if (paidNowPaisa > 0n) {
          const commProof = resolveOptionalPaymentProof(
            commInput.proofPath,
            commInput.proofMimeType,
          );
          await tx.insert(commissionPayments).values({
            commissionId: commissionRow.id,
            amount: formatDecimal(paidNowPaisa),
            method: commInput.method,
            receiptNo: commInput.receiptNo?.trim() || null,
            chequeNo: commInput.chequeNo?.trim() || null,
            bank: commInput.bank?.trim() || null,
            paidAt: bookedAt,
            proofPath: commProof.proofPath,
            proofMimeType: commProof.proofMimeType,
            proofUploadedAt: commProof.proofUploadedAt,
            notes: commInput.notes?.trim() || "Initial commission payout on booking",
            paidBy: session.user.id,
          });
        }

        await tx.insert(auditLog).values({
          actorId: session.user.id,
          entity: "commission",
          entityId: commissionRow.id,
          action: "COMMISSION_CREATE",
          after: {
            bookingId: booking.id,
            bookingNo,
            unitCode: unit.unitCode,
            brokerName: commissionRow.brokerName,
            brokerCnic: commissionRow.brokerCnic,
            commissionAmount: commissionRow.commissionAmount,
            paidAmount: commissionRow.paidAmount,
            status: commissionRow.status,
          },
        });
      }

      // Unit status transition. A pending discount holds the unit as BOOKED
      // until an administrator approves the concession.
      if (!pendingDiscountApproval && isFullyPaid) {
        // Auto SOLD when paid 100%
        await changeUnitStatusInTx(
          tx,
          {
            unitId: unit.id,
            expectedVersion: unit.version,
            toStatus: "SOLD",
            bookingRef: bookingNo,
            soldPricePkr: netPricePkr,
            reason: `100% paid on booking (${bookingNo})`,
          },
          session.user,
        );

        // Create sales record
        const [saleRecord] = await tx
          .insert(sales)
          .values({
            unitId: unit.id,
            clientId: client.id,
            bookingId: booking.id,
            serialNo: numbers.serialNo,
            applicationFormNo: numbers.applicationFormNo,
            registrationNo: numbers.registrationNo,
            salePrice: netPricePkr,
            soldAt: bookedAt,
            notes: `Completed booking ${bookingNo}`,
            status: "ACTIVE",
            createdBy: session.user.id,
          })
          .returning({ id: sales.id });
        if (saleRecord) {
          await insertSaleParties(tx, saleRecord.id, partyClientIds);
        }
      } else {
        // Unit -> BOOKED
        await changeUnitStatusInTx(
          tx,
          {
            unitId: unit.id,
            expectedVersion: unit.version,
            toStatus: "BOOKED",
            bookingRef: bookingNo,
            reason: pendingDiscountApproval
              ? `Pending discount approval under ${bookingNo}`
              : `Booked under ${bookingNo}`,
          },
          session.user,
        );
      }

      return booking;
    });

    logger.info({ bookingId: created.id, actorId: session.user.id }, "booking created");
    revalidateSalesPaths(parsed.unitId, created.id);
    return { ok: true as const, data: created };
  } catch (err) {
    logger.error({ err }, "createBooking failed");
    return { ok: false as const, error: formatActionError(err) };
  }
}

export async function recordPayment(input: unknown) {
  const parsed = parseInput(recordPaymentSchema, input);
  const recorded = await recordInstallmentPayment({
    bookingId: parsed.bookingId,
    amountPkr: parsed.amountPkr,
    method: parsed.method,
    chequeNo: parsed.chequeNo ?? null,
    bank: parsed.bank ?? null,
    paidAt: parsed.paidAt ?? null,
    proofPath: parsed.proofPath ?? null,
    proofMimeType: parsed.proofMimeType ?? null,
    notes: parsed.notes ?? null,
  });
  return recorded.payment;
}

export async function returnBooking(input: unknown) {
  const parsed = parseInput(returnBookingSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "bookings.return");

  const refunded = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    if (booking.status !== "ACTIVE") {
      throw new ValidationError(`Cannot return a booking with status ${booking.status}.`);
    }

    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, booking.unitId))
      .for("update");

    if (!unit) {
      throw new NotFoundError("Unit not found");
    }
    await assertNoOpenTransfer(tx, unit.id);

    const partyRows = await tx
      .select({ clientId: bookingParties.clientId })
      .from(bookingParties)
      .where(eq(bookingParties.bookingId, booking.id))
      .for("update");
    const returnClientIds = [booking.clientId, ...partyRows.map((p) => p.clientId)];

    const biometricGate = await assertBiometricGateInTx(tx, {
      clientIds: returnClientIds,
      purpose: "BOOKING_RETURN",
      entityType: "booking",
      entityId: booking.id,
      actorId: session.user.id,
      actorRole: session.user.role,
      consumedByAction: "returnBooking",
      biometricVerificationId: parsed.biometricVerificationId,
      biometricOverrideReason: parsed.biometricOverrideReason,
      requireEvenIfUnenrolled: true,
    });

    const [commissionRow] = await tx
      .select()
      .from(commissions)
      .where(eq(commissions.bookingId, booking.id))
      .for("update");

    const requestedCommDeductPaisa =
      parsed.commissionDeductedPkr && parsed.commissionDeductedPkr.trim() !== ""
        ? parseDecimal(parsed.commissionDeductedPkr)
        : 0n;

    if (requestedCommDeductPaisa > 0n) {
      if (!commissionRow) {
        throw new ValidationError("No middleman commission exists on this booking.");
      }
      const paidCommPaisa = parseDecimal(commissionRow.paidAmount);
      const alreadyRecoveredPaisa = parseDecimal(commissionRow.recoveredAmount);
      const recoverablePaisa =
        paidCommPaisa > alreadyRecoveredPaisa
          ? paidCommPaisa - alreadyRecoveredPaisa
          : 0n;
      if (requestedCommDeductPaisa > recoverablePaisa) {
        throw new ValidationError(
          `Commission deduction (${formatDecimal(requestedCommDeductPaisa)}) cannot exceed paid commission (${formatDecimal(recoverablePaisa)}).`,
        );
      }
    }

    const { deductionPkr, commissionDeductedPkr, refundAmountPkr } = calculateRefund({
      paidTotalPkr: booking.paidTotal,
      deductionType: parsed.deductionType,
      deductionValue: parsed.deductionValue,
      commissionDeductedPkr: formatDecimal(requestedCommDeductPaisa),
    });

    const [refundRecord] = await tx
      .insert(refunds)
      .values({
        bookingId: booking.id,
        unitId: unit.id,
        clientId: booking.clientId,
        paidTotal: booking.paidTotal,
        deduction: deductionPkr,
        commissionDeducted: commissionDeductedPkr,
        refundAmount: refundAmountPkr,
        method: parsed.method,
        chequeNo: parsed.chequeNo?.trim() || null,
        bank: parsed.bank?.trim() || null,
        reason: parsed.reason,
        paidAt: new Date(),
        approvedBy: session.user.id,
      })
      .returning();

    if (commissionRow && commissionRow.commissionAmount !== undefined) {
      const appliedCommPaisa = parseDecimal(commissionDeductedPkr);
      const paidCommPaisa = parseDecimal(commissionRow.paidAmount ?? "0");
      const newRecoveredPaisa =
        parseDecimal(commissionRow.recoveredAmount ?? "0") + appliedCommPaisa;
      const nextCommStatus =
        paidCommPaisa === 0n
          ? ("CANCELLED" as const)
          : deriveCommissionStatus(
              parseDecimal(commissionRow.commissionAmount),
              paidCommPaisa,
              newRecoveredPaisa,
            );
      await tx
        .update(commissions)
        .set({
          recoveredAmount: formatDecimal(newRecoveredPaisa),
          status: nextCommStatus,
          updatedAt: new Date(),
        })
        .where(eq(commissions.id, commissionRow.id));
    }

    // Mark booking RETURNED
    await tx
      .update(bookings)
      .set({
        status: "RETURNED",
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, booking.id));

    // Cancel pending installments
    await tx
      .update(installments)
      .set({
        status: "CANCELLED",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(installments.bookingId, booking.id),
          sql`${installments.status} IN ('PENDING', 'PARTIAL')`,
        ),
      );

    // Unit status -> AVAILABLE
    await changeUnitStatusInTx(
      tx,
      {
        unitId: unit.id,
        expectedVersion: unit.version,
        toStatus: "AVAILABLE",
        reason: `Booking ${booking.bookingNo} returned: ${parsed.reason}`,
      },
      session.user,
    );

    if (!refundRecord) throw new Error("Failed to refund booking");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "booking",
      entityId: booking.id,
      action: "BOOKING_RETURN",
      before: {
        bookingNo: booking.bookingNo,
        status: booking.status,
        paidTotal: booking.paidTotal,
        unitId: unit.id,
      },
      after: {
        refundId: refundRecord.id,
        status: "RETURNED",
        deduction: deductionPkr,
        commissionDeducted: commissionDeductedPkr,
        refundAmount: refundAmountPkr,
        reason: parsed.reason,
        biometricMode: biometricGate.mode,
        biometricVerificationId:
          "verificationId" in biometricGate ? biometricGate.verificationId : null,
      },
    });

    await syncBookingInvoicesInTx(tx, booking.id);

    return refundRecord;
  });

  logger.info({ refundId: refunded.id, actorId: session.user.id }, "booking returned");
  revalidateSalesPaths(refunded.unitId ?? undefined, parsed.bookingId);
  return refunded;
}

export async function createDirectSale(input: unknown) {
  try {
    const parsed = parseInput(createDirectSaleSchema, input);
    const session = await requireSession();
    assertCan(session.user.role, "sales.create");

    const created = await db.transaction(async (tx) => {
      const savedBuyers = await upsertDealBuyers(
        tx,
        { client: parsed.client, nextOfKin: parsed.nextOfKin },
        parsed.jointBuyers ?? [],
      );
      const { client, kin } = savedBuyers[0]!;
      if (!kin) {
        throw new ValidationError("Next of kin is required");
      }
      if (savedBuyers.some((b) => !b.kin)) {
        throw new ValidationError("Next of kin is required for every buyer.");
      }
      await requireDealDocuments(tx, savedBuyers);
      const partyClientIds = savedBuyers.map((b) => b.client.id);

      const [unit] = await tx
        .select()
        .from(units)
        .where(and(eq(units.id, parsed.unitId), isNull(units.archivedAt)))
        .for("update");

      if (!unit) {
        throw new NotFoundError("Unit not found");
      }

      if (!unit.isSellable) {
        throw new ValidationError("This unit is not sellable.");
      }

      if (unit.status !== "AVAILABLE") {
        throw new ValidationError(
          `Unit is not available (current status: ${unit.status}).`,
        );
      }

      const computedPrice = computeTotalPrice(
        unit.ratePerSqftPkr,
        effectivePricingArea(unit.grossAreaSqft, unit.netAreaSqft),
        unit.priceAdjustmentPkr,
      );

      // If sale price differs from computed price, enforce discount authorization
      const priceDiff = parseDecimal(computedPrice) - parseDecimal(parsed.salePricePkr);
      if (priceDiff !== 0n) {
        if (
          !parsed.priceAdjustmentReason ||
          parsed.priceAdjustmentReason.trim().length === 0
        ) {
          throw new ValidationError(
            "A reason is required when sale price differs from asking price.",
          );
        }
        // Discounts exceeding 10% strictly require ADMIN authorization
        if (priceDiff > 0n && priceDiff * 10n > parseDecimal(computedPrice)) {
          assertCan(session.user.role, "sales.large_discount");
        } else {
          assertCan(session.user.role, "units.manage");
        }
      }

      const soldAt = new Date();
      const numbers = await allocateDocumentNumbers(tx, unit.unitCode, soldAt);
      const saleRef = numbers.applicationFormNo;

      // Unit -> SOLD
      await changeUnitStatusInTx(
        tx,
        {
          unitId: unit.id,
          expectedVersion: unit.version,
          toStatus: "SOLD",
          bookingRef: saleRef,
          soldPricePkr: parsed.salePricePkr,
          reason: parsed.notes || `Direct sale to ${client.fullName}`,
        },
        session.user,
      );

      const saleProof = resolveOptionalPaymentProof(
        parsed.proofPath,
        parsed.proofMimeType,
      );
      const [saleRecord] = await tx
        .insert(sales)
        .values({
          unitId: unit.id,
          clientId: client.id,
          serialNo: numbers.serialNo,
          applicationFormNo: numbers.applicationFormNo,
          registrationNo: numbers.registrationNo,
          salePrice: parsed.salePricePkr,
          soldAt,
          notes: parsed.notes?.trim() || null,
          paymentMethod: parsed.paymentMethod,
          chequeNo: parsed.chequeNo?.trim() || null,
          bank: parsed.bank?.trim() || null,
          proofPath: saleProof.proofPath,
          proofMimeType: saleProof.proofMimeType,
          proofUploadedAt: saleProof.proofUploadedAt,
          reference: parsed.notes?.trim() || parsed.chequeNo?.trim() || "Full payment",
          salesAgent: session.user.name,
          bookingOffice: "SARDAR'S MALL",
          status: "ACTIVE",
          createdBy: session.user.id,
        })
        .returning();

      if (!saleRecord) throw new Error("Failed to create sale");

      await insertSaleParties(tx, saleRecord.id, partyClientIds);

      await tx.insert(receipts).values({
        saleId: saleRecord.id,
        receiptNo: numbers.applicationFormNo,
        type: "DOWN_PAYMENT",
        createdBy: session.user.id,
      });

      return saleRecord;
    });

    logger.info({ saleId: created.id, actorId: session.user.id }, "direct sale created");
    revalidateSalesPaths(parsed.unitId);
    return { ok: true as const, data: created };
  } catch (err) {
    logger.error({ err }, "createDirectSale failed");
    return { ok: false as const, error: formatActionError(err) };
  }
}

export async function buybackSale(input: unknown) {
  const parsed = parseInput(buybackSaleSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "sales.buyback");

  const created = await db.transaction(async (tx) => {
    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, parsed.unitId))
      .for("update");

    if (!unit) {
      throw new NotFoundError("Unit not found");
    }

    if (unit.status !== "SOLD") {
      throw new ValidationError(
        `Only SOLD units can be bought back (current status: ${unit.status}).`,
      );
    }
    await assertNoOpenTransfer(tx, unit.id);

    let clientId: string | null = null;
    let originalPricePkr = unit.soldPricePkr || "0.00";
    let resolvedSaleId: string | null = null;
    let resolvedBookingId: string | null = null;

    if (parsed.saleId) {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(
          and(
            eq(sales.id, parsed.saleId),
            eq(sales.unitId, unit.id),
            eq(sales.status, "ACTIVE"),
          ),
        )
        .for("update");

      if (!sale) {
        throw new ValidationError(
          "Selected sale record does not match an active sale for this unit.",
        );
      }

      clientId = sale.clientId;
      originalPricePkr = sale.salePrice;
      resolvedSaleId = sale.id;
      resolvedBookingId = sale.bookingId ?? null;
      await tx.update(sales).set({ status: "BOUGHT_BACK" }).where(eq(sales.id, sale.id));
    } else if (parsed.bookingId) {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.id, parsed.bookingId),
            eq(bookings.unitId, unit.id),
            eq(bookings.status, "COMPLETED"),
          ),
        )
        .for("update");

      if (!booking) {
        throw new ValidationError(
          "Selected booking does not match a completed booking for this unit.",
        );
      }

      clientId = booking.clientId;
      originalPricePkr = booking.netPrice;
      resolvedBookingId = booking.id;

      // Also mark any associated ACTIVE sale row for this completed booking as BOUGHT_BACK
      const [linkedSale] = await tx
        .select({ id: sales.id })
        .from(sales)
        .where(and(eq(sales.bookingId, booking.id), eq(sales.status, "ACTIVE")))
        .for("update");
      if (linkedSale) {
        resolvedSaleId = linkedSale.id;
        await tx
          .update(sales)
          .set({ status: "BOUGHT_BACK" })
          .where(eq(sales.id, linkedSale.id));
      }
    }

    if (!clientId) {
      // Find latest active sale or completed booking for this unit
      const [latestSale] = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.unitId, unit.id), eq(sales.status, "ACTIVE")))
        .orderBy(desc(sales.soldAt))
        .limit(1);

      if (latestSale) {
        clientId = latestSale.clientId;
        originalPricePkr = latestSale.salePrice;
        resolvedSaleId = latestSale.id;
        resolvedBookingId = latestSale.bookingId ?? null;
        await tx
          .update(sales)
          .set({ status: "BOUGHT_BACK" })
          .where(eq(sales.id, latestSale.id));
      } else {
        const [latestBooking] = await tx
          .select()
          .from(bookings)
          .where(and(eq(bookings.unitId, unit.id), eq(bookings.status, "COMPLETED")))
          .orderBy(desc(bookings.updatedAt))
          .limit(1);

        if (latestBooking) {
          clientId = latestBooking.clientId;
          originalPricePkr = latestBooking.netPrice;
          resolvedBookingId = latestBooking.id;
        }
      }
    }

    if (!clientId) {
      throw new ValidationError(
        "Could not identify the client of the sold unit for buyback.",
      );
    }

    const buybackClientIds = [clientId];
    if (resolvedSaleId) {
      const sParties = await tx
        .select({ clientId: saleParties.clientId })
        .from(saleParties)
        .where(eq(saleParties.saleId, resolvedSaleId))
        .for("update");
      buybackClientIds.push(...sParties.map((p) => p.clientId));
    }
    if (resolvedBookingId) {
      const bParties = await tx
        .select({ clientId: bookingParties.clientId })
        .from(bookingParties)
        .where(eq(bookingParties.bookingId, resolvedBookingId))
        .for("update");
      buybackClientIds.push(...bParties.map((p) => p.clientId));
    }

    const biometricGate = await assertBiometricGateInTx(tx, {
      clientIds: buybackClientIds,
      purpose: "BUYBACK",
      entityType: "unit",
      entityId: unit.id,
      actorId: session.user.id,
      actorRole: session.user.role,
      consumedByAction: "buybackSale",
      biometricVerificationId: parsed.biometricVerificationId,
      biometricOverrideReason: parsed.biometricOverrideReason,
      requireEvenIfUnenrolled: true,
    });

    const [commissionRow] = resolvedBookingId
      ? await tx
          .select()
          .from(commissions)
          .where(eq(commissions.bookingId, resolvedBookingId))
          .for("update")
      : [];

    const hasGrossInput =
      parsed.grossBuybackAmountPkr !== undefined &&
      parsed.grossBuybackAmountPkr.trim() !== "";
    const grossBuybackPkr = hasGrossInput
      ? parsed.grossBuybackAmountPkr!
      : parsed.buybackAmountPkr;
    const grossBuybackPaisa = parseDecimal(grossBuybackPkr);
    const requestedCommDeductPaisa =
      parsed.commissionDeductedPkr && parsed.commissionDeductedPkr.trim() !== ""
        ? parseDecimal(parsed.commissionDeductedPkr)
        : 0n;

    if (requestedCommDeductPaisa > 0n) {
      if (!commissionRow) {
        throw new ValidationError(
          "No middleman commission exists on the linked booking.",
        );
      }
      const paidCommPaisa = parseDecimal(commissionRow.paidAmount);
      const alreadyRecoveredPaisa = parseDecimal(commissionRow.recoveredAmount);
      const recoverablePaisa =
        paidCommPaisa > alreadyRecoveredPaisa
          ? paidCommPaisa - alreadyRecoveredPaisa
          : 0n;
      if (requestedCommDeductPaisa > recoverablePaisa) {
        throw new ValidationError(
          `Commission deduction (${formatDecimal(requestedCommDeductPaisa)}) cannot exceed paid commission (${formatDecimal(recoverablePaisa)}).`,
        );
      }
      if (requestedCommDeductPaisa > grossBuybackPaisa) {
        throw new ValidationError(
          `Commission deduction (${formatDecimal(requestedCommDeductPaisa)}) cannot exceed gross buyback amount (${formatDecimal(grossBuybackPaisa)}).`,
        );
      }
    }

    const buybackWithComm = calculateBuybackWithCommission({
      originalPricePkr,
      grossBuybackAmountPkr: grossBuybackPkr,
      commissionDeductedPkr: formatDecimal(requestedCommDeductPaisa),
    });

    const netBuybackAmountPkr = hasGrossInput
      ? buybackWithComm.netBuybackAmountPkr
      : formatDecimal(parseDecimal(parsed.buybackAmountPkr));

    const [buybackRecord] = await tx
      .insert(buybacks)
      .values({
        unitId: unit.id,
        clientId,
        saleId: resolvedSaleId,
        bookingId: resolvedBookingId,
        originalPrice: originalPricePkr,
        grossBuybackAmount: buybackWithComm.grossBuybackAmountPkr,
        commissionDeducted: buybackWithComm.commissionDeductedPkr,
        buybackAmount: netBuybackAmountPkr,
        method: parsed.method,
        chequeNo: parsed.chequeNo?.trim() || null,
        bank: parsed.bank?.trim() || null,
        reason: parsed.reason,
        paidAt: parsed.paidAt ? new Date(parsed.paidAt) : new Date(),
        approvedBy: session.user.id,
      })
      .returning();

    if (commissionRow && commissionRow.commissionAmount !== undefined) {
      const appliedCommPaisa = parseDecimal(buybackWithComm.commissionDeductedPkr);
      const paidCommPaisa = parseDecimal(commissionRow.paidAmount ?? "0");
      const newRecoveredPaisa =
        parseDecimal(commissionRow.recoveredAmount ?? "0") + appliedCommPaisa;
      const nextCommStatus =
        paidCommPaisa === 0n
          ? ("CANCELLED" as const)
          : deriveCommissionStatus(
              parseDecimal(commissionRow.commissionAmount),
              paidCommPaisa,
              newRecoveredPaisa,
            );
      await tx
        .update(commissions)
        .set({
          recoveredAmount: formatDecimal(newRecoveredPaisa),
          status: nextCommStatus,
          updatedAt: new Date(),
        })
        .where(eq(commissions.id, commissionRow.id));
    }

    if (resolvedBookingId) {
      await tx
        .update(bookings)
        .set({
          status: "RETURNED",
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, resolvedBookingId));
      await tx
        .update(installments)
        .set({
          status: "CANCELLED",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(installments.bookingId, resolvedBookingId),
            sql`${installments.status} IN ('PENDING', 'PARTIAL', 'OVERDUE')`,
          ),
        );
      await syncBookingInvoicesInTx(tx, resolvedBookingId);
    }

    // Unit status: SOLD -> AVAILABLE
    await changeUnitStatusInTx(
      tx,
      {
        unitId: unit.id,
        expectedVersion: unit.version,
        toStatus: "AVAILABLE",
        reason: `Buyback: ${parsed.reason}`,
      },
      session.user,
    );

    if (!buybackRecord) throw new Error("Failed to create buyback");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "buyback",
      entityId: buybackRecord.id,
      action: "BUYBACK",
      before: {
        unitId: unit.id,
        unitCode: unit.unitCode,
        saleId: resolvedSaleId,
        bookingId: resolvedBookingId,
        originalPrice: originalPricePkr,
      },
      after: {
        buybackId: buybackRecord.id,
        clientId,
        grossBuybackAmount: buybackRecord.grossBuybackAmount,
        commissionDeducted: buybackRecord.commissionDeducted,
        buybackAmount: buybackRecord.buybackAmount,
        reason: parsed.reason,
        biometricMode: biometricGate.mode,
        biometricVerificationId:
          "verificationId" in biometricGate ? biometricGate.verificationId : null,
      },
    });

    return buybackRecord;
  });

  logger.info({ buybackId: created.id, actorId: session.user.id }, "buyback completed");
  revalidateSalesPaths(parsed.unitId);
  return created;
}

export async function correctImportedSale(input: unknown) {
  const parsed = parseInput(correctImportedSaleSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "sales.correct_imported");

  const result = await db.transaction(async (tx) => {
    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, parsed.unitId))
      .for("update");

    if (!unit) {
      throw new NotFoundError("Unit not found");
    }
    if (unit.status !== "SOLD") {
      throw new ValidationError(
        `Only imported sold units can be corrected (current status: ${unit.status}).`,
      );
    }
    if (unit.version !== parsed.expectedVersion) {
      throw new ValidationError(
        "This unit was changed by someone else. Reload to see the latest.",
      );
    }

    const [sale] = await tx
      .select()
      .from(sales)
      .where(and(eq(sales.unitId, unit.id), eq(sales.status, "ACTIVE")))
      .for("update");

    if (!sale) {
      throw new ValidationError(
        "Only Excel-imported sold units can be corrected this way. Use buyback for a real sale.",
      );
    }

    const [client] = await tx
      .select({ cnic: clients.cnic })
      .from(clients)
      .where(eq(clients.id, sale.clientId))
      .limit(1);

    if (
      !isImportedPlaceholderSale({
        bookingId: sale.bookingId,
        reference: sale.reference,
        clientCnic: client?.cnic,
      })
    ) {
      throw new ValidationError(
        "Only Excel-imported sold units can be corrected this way. Use buyback for a real sale.",
      );
    }

    await tx.update(sales).set({ status: "CORRECTED" }).where(eq(sales.id, sale.id));

    await changeUnitStatusInTx(
      tx,
      {
        unitId: unit.id,
        expectedVersion: unit.version,
        toStatus: "AVAILABLE",
        reason: `Imported sale correction: ${parsed.reason}`,
      },
      session.user,
      { importedSaleCorrection: true },
    );

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "sale",
      entityId: sale.id,
      action: "IMPORT_SALE_CORRECT",
      before: {
        unitId: unit.id,
        unitCode: unit.unitCode,
        saleId: sale.id,
        status: sale.status,
      },
      after: {
        unitId: unit.id,
        saleStatus: "CORRECTED",
        unitStatus: "AVAILABLE",
        reason: parsed.reason,
      },
    });

    return { unitId: unit.id, saleId: sale.id, unitCode: unit.unitCode };
  });

  logger.info(
    { unitId: result.unitId, saleId: result.saleId, actorId: session.user.id },
    "imported sale corrected",
  );
  revalidateSalesPaths(result.unitId);
  revalidatePath(`/sold/${result.saleId}`);
  return result;
}

export async function recordReservationTokenPayment(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "reservations.create");

  const parsed = parseInput(recordReservationTokenPaymentSchema, input);
  const amountPaisa = parseDecimal(parsed.amountPkr);
  if (amountPaisa <= 0n) {
    throw new ValidationError("Token payment amount must be greater than zero.");
  }

  const paidAt = parsed.paidAt ? new Date(parsed.paidAt) : new Date();
  if (Number.isNaN(paidAt.getTime())) {
    throw new ValidationError("Invalid payment date.");
  }

  const result = await db.transaction(async (tx) => {
    const [res] = await tx
      .select()
      .from(reservations)
      .where(eq(reservations.id, parsed.reservationId))
      .for("update");

    if (!res) throw new NotFoundError("Reservation not found");
    if (res.status !== "ACTIVE") {
      throw new ValidationError(
        "Token tranches can only be recorded on an active reservation.",
      );
    }

    const receiptNo = await nextTokenReceiptNumber(tx);
    const tokenProof = resolveOptionalPaymentProof(
      parsed.proofPath,
      parsed.proofMimeType,
    );
    const [payment] = await tx
      .insert(reservationPayments)
      .values({
        reservationId: res.id,
        receiptNo,
        paymentType: parsed.paymentType,
        amount: formatDecimal(amountPaisa),
        method: parsed.method,
        chequeNo: parsed.chequeNo?.trim() || null,
        bank: parsed.bank?.trim() || null,
        reference: parsed.reference?.trim() || null,
        paidAt,
        proofPath: tokenProof.proofPath,
        proofMimeType: tokenProof.proofMimeType,
        proofUploadedAt: tokenProof.proofUploadedAt,
        notes: parsed.notes?.trim() || null,
        receivedBy: session.user.id,
      })
      .returning();

    if (!payment) throw new Error("Failed to record token payment");

    // Recompute exact total from all non-voided tranches
    const activeTranches = await tx
      .select({ amount: reservationPayments.amount })
      .from(reservationPayments)
      .where(
        and(
          eq(reservationPayments.reservationId, res.id),
          eq(reservationPayments.isVoided, false),
        ),
      );
    const newTotalPaisa = activeTranches.reduce(
      (sum, row) => sum + parseDecimal(row.amount || "0"),
      0n,
    );

    const now = new Date();
    let nextExpiresAt = res.expiresAt;
    let nextDurationDays = res.durationDays;
    if (parsed.extendHold) {
      const baseMs = Math.max(now.getTime(), new Date(res.expiresAt).getTime());
      const addDays = parsed.extendDays ?? 7;
      nextExpiresAt = new Date(baseMs + addDays * 24 * 60 * 60 * 1000);
      nextDurationDays = res.durationDays + addDays;
    }

    await tx
      .update(reservations)
      .set({
        tokenAmount: formatDecimal(newTotalPaisa),
        tokenPaymentMethod: parsed.method,
        tokenChequeNo: parsed.chequeNo?.trim() || res.tokenChequeNo,
        tokenBank: parsed.bank?.trim() || res.tokenBank,
        tokenReference: parsed.reference?.trim() || res.tokenReference,
        tokenReceiptNo: res.tokenReceiptNo || receiptNo,
        tokenPaidAt: paidAt,
        expiresAt: nextExpiresAt,
        durationDays: nextDurationDays,
        updatedAt: now,
      })
      .where(eq(reservations.id, res.id));

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "reservation_payments",
      entityId: payment.id,
      action: "RESERVATION_PAYMENT_RECORD",
      before: {
        reservationId: res.id,
        tokenAmount: res.tokenAmount,
        expiresAt: res.expiresAt.toISOString(),
      },
      after: {
        reservationId: res.id,
        receiptNo,
        paymentType: payment.paymentType,
        trancheAmount: payment.amount,
        newTotalTokenAmount: formatDecimal(newTotalPaisa),
        method: parsed.method,
        extendedHold: Boolean(parsed.extendHold),
        expiresAt: nextExpiresAt.toISOString(),
      },
    });

    await syncReservationInvoicesInTx(tx, res.id);

    return {
      payment,
      newTotalTokenAmount: formatDecimal(newTotalPaisa),
      unitId: res.unitId,
      reservationId: res.id,
    };
  });

  revalidateSalesPaths(result.unitId);
  revalidatePath(`/reservations/${result.reservationId}`);
  return result;
}

export async function voidReservationTokenPayment(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "reservations.void_payment");

  const parsed = parseInput(voidReservationTokenPaymentSchema, input);

  const result = await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(reservationPayments)
      .where(eq(reservationPayments.id, parsed.paymentId))
      .for("update");

    if (!payment) throw new NotFoundError("Token payment not found");
    if (payment.isVoided) {
      throw new ValidationError("This token payment is already voided.");
    }

    const [res] = await tx
      .select()
      .from(reservations)
      .where(eq(reservations.id, payment.reservationId))
      .for("update");

    if (!res) throw new NotFoundError("Reservation not found");
    if (res.status === "CONVERTED") {
      throw new ValidationError(
        "Cannot void a token tranche after the reservation has been converted to a booking.",
      );
    }

    const now = new Date();
    await tx
      .update(reservationPayments)
      .set({
        isVoided: true,
        voidedAt: now,
        voidedReason: parsed.reason.trim(),
        voidedBy: session.user.id,
        updatedAt: now,
      })
      .where(eq(reservationPayments.id, payment.id));

    const remaining = await tx
      .select()
      .from(reservationPayments)
      .where(
        and(
          eq(reservationPayments.reservationId, res.id),
          eq(reservationPayments.isVoided, false),
        ),
      )
      .orderBy(asc(reservationPayments.paidAt));

    const newTotalPaisa = remaining.reduce(
      (sum, row) => sum + parseDecimal(row.amount || "0"),
      0n,
    );
    const latest = remaining[remaining.length - 1] ?? null;

    await tx
      .update(reservations)
      .set({
        tokenAmount: formatDecimal(newTotalPaisa),
        tokenPaymentMethod: latest ? latest.method : null,
        tokenChequeNo: latest ? latest.chequeNo : null,
        tokenBank: latest ? latest.bank : null,
        tokenReference: latest ? latest.reference : null,
        tokenPaidAt: latest ? latest.paidAt : null,
        updatedAt: now,
      })
      .where(eq(reservations.id, res.id));

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "reservation_payments",
      entityId: payment.id,
      action: "RESERVATION_PAYMENT_VOID",
      before: {
        reservationId: res.id,
        receiptNo: payment.receiptNo,
        amount: payment.amount,
        previousTotal: res.tokenAmount,
      },
      after: {
        isVoided: true,
        reason: parsed.reason.trim(),
        newTotal: formatDecimal(newTotalPaisa),
      },
    });

    await syncReservationInvoicesInTx(tx, res.id);

    return {
      unitId: res.unitId,
      reservationId: res.id,
      newTotalTokenAmount: formatDecimal(newTotalPaisa),
    };
  });

  revalidateSalesPaths(result.unitId);
  revalidatePath(`/reservations/${result.reservationId}`);
  return result;
}

export async function adjustDownPaymentShortfall(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "bookings.adjust_down_payment");

  const parsed = parseInput(adjustDownPaymentShortfallSchema, input);

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) throw new NotFoundError("Booking not found");
    if (booking.status !== "ACTIVE") {
      throw new ValidationError(
        "Down payment shortfall can only be adjusted on an active booking.",
      );
    }
    await assertNoOpenTransfer(tx, booking.unitId);

    const bookingInsts = await tx
      .select()
      .from(installments)
      .where(eq(installments.bookingId, booking.id))
      .orderBy(asc(installments.seq));

    const rollover = computeDownPaymentRollover({
      netPricePkr: booking.netPrice,
      currentDownPaymentPkr: booking.downPayment,
      paidTotalPkr: booking.paidTotal,
      rolloverAmountPkr: parsed.rolloverAmountPkr,
      strategy: parsed.strategy,
      dedicatedDueDate: parsed.dedicatedDueDate,
      installments: bookingInsts.map((i) => ({
        id: i.id,
        seq: i.seq,
        type: i.type,
        label: i.label,
        dueDate: i.dueDate,
        amount: i.amount,
        paidAmount: i.paidAmount,
        status: i.status,
      })),
    });

    if (!rollover.invariantValid) {
      throw new ValidationError(
        "Schedule adjustment failed the exact price invariant check. Please review the existing schedule first.",
      );
    }

    const now = new Date();

    // Update booking down payment to the adjusted figure
    await tx
      .update(bookings)
      .set({
        downPayment: rollover.newDownPaymentPkr,
        downPaymentType: "AMOUNT",
        downPaymentInputValue: rollover.newDownPaymentPkr,
        updatedAt: now,
      })
      .where(eq(bookings.id, booking.id));

    // Apply installment amount updates
    for (const upd of rollover.updatedInstallments) {
      await tx
        .update(installments)
        .set({ amount: upd.newAmountPkr, updatedAt: now })
        .where(eq(installments.id, upd.id));
    }

    // Insert dedicated/possession adjustment installment if applicable
    if (rollover.newInstallment) {
      await tx.insert(installments).values({
        bookingId: booking.id,
        seq: rollover.newInstallment.seq,
        type: rollover.newInstallment.type,
        label: rollover.newInstallment.label,
        dueDate: rollover.newInstallment.dueDate,
        amount: rollover.newInstallment.amountPkr,
        paidAmount: "0.00",
        status: "PENDING",
      });
    }

    // Recompute payment allocations with the updated down payment & schedule
    const [refreshedInsts, bookingPayments] = await Promise.all([
      tx
        .select()
        .from(installments)
        .where(eq(installments.bookingId, booking.id))
        .orderBy(asc(installments.seq)),
      tx
        .select()
        .from(payments)
        .where(eq(payments.bookingId, booking.id))
        .orderBy(asc(payments.paidAt)),
    ]);

    const allocation = recalculateInstallmentAllocations({
      booking: {
        id: booking.id,
        netPrice: booking.netPrice,
        downPayment: rollover.newDownPaymentPkr,
        tokenAdjustedAmount: booking.tokenAdjustedAmount,
      },
      installments: refreshedInsts,
      payments: bookingPayments,
      asOfDate: now,
    });

    for (const ri of allocation.installments) {
      await tx
        .update(installments)
        .set({
          paidAmount: ri.paidAmount,
          status: ri.status,
          receiptNos: ri.receiptNos,
          updatedAt: now,
        })
        .where(eq(installments.id, ri.id));
    }

    await syncBookingInvoicesInTx(tx, booking.id);

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "booking",
      entityId: booking.id,
      action: "DOWN_PAYMENT_ADJUST",
      before: {
        downPayment: rollover.originalDownPaymentPkr,
        paidTotal: booking.paidTotal,
      },
      after: {
        downPayment: rollover.newDownPaymentPkr,
        rolledShortfall: rollover.rolledShortfallPkr,
        strategy: rollover.strategy,
        updatedInstallmentCount: rollover.updatedInstallments.length,
        addedInstallment: rollover.newInstallment?.label ?? null,
        reason: parsed.reason.trim(),
      },
    });

    return {
      bookingId: booking.id,
      unitId: booking.unitId,
      rollover,
    };
  });

  revalidateSalesPaths(result.unitId, result.bookingId);
  revalidatePath("/installments");
  revalidatePath("/reports/client-ledger");
  return result;
}

export async function recordCommissionPayout(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "commissions.manage");

  const parsed = parseInput(recordCommissionPayoutSchema, input);

  const result = await db.transaction(async (tx) => {
    const [commission] = await tx
      .select()
      .from(commissions)
      .where(eq(commissions.id, parsed.commissionId))
      .for("update");

    if (!commission) {
      throw new NotFoundError("Commission record not found");
    }

    if (commission.status === "CANCELLED" || commission.status === "RECOVERED") {
      throw new ValidationError(
        `Cannot record payout for a commission with status ${commission.status}.`,
      );
    }

    const totalPaisa = parseDecimal(commission.commissionAmount);
    const paidPaisa = parseDecimal(commission.paidAmount);
    const amountPaisa = parseDecimal(parsed.amountPkr);
    const remainingPaisa = totalPaisa > paidPaisa ? totalPaisa - paidPaisa : 0n;

    if (amountPaisa <= 0n) {
      throw new ValidationError("Payout amount must be greater than 0.");
    }
    if (amountPaisa > remainingPaisa) {
      throw new ValidationError(
        `Payout amount (${formatDecimal(amountPaisa)}) exceeds pending commission balance (${formatDecimal(remainingPaisa)}).`,
      );
    }

    const proof = resolveOptionalPaymentProof(parsed.proofPath, parsed.proofMimeType);
    const paidAt = parsed.paidAt ? new Date(parsed.paidAt) : new Date();

    const [payout] = await tx
      .insert(commissionPayments)
      .values({
        commissionId: commission.id,
        amount: formatDecimal(amountPaisa),
        method: parsed.method,
        receiptNo: parsed.receiptNo?.trim() || null,
        chequeNo: parsed.chequeNo?.trim() || null,
        bank: parsed.bank?.trim() || null,
        paidAt,
        proofPath: proof.proofPath,
        proofMimeType: proof.proofMimeType,
        proofUploadedAt: proof.proofUploadedAt,
        notes: parsed.notes?.trim() || null,
        paidBy: session.user.id,
      })
      .returning();

    if (!payout) throw new Error("Failed to record commission payout");

    const newPaidPaisa = paidPaisa + amountPaisa;
    const nextStatus = deriveCommissionStatus(
      totalPaisa,
      newPaidPaisa,
      parseDecimal(commission.recoveredAmount),
    );

    const [updated] = await tx
      .update(commissions)
      .set({
        paidAmount: formatDecimal(newPaidPaisa),
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(commissions.id, commission.id))
      .returning();

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "commission",
      entityId: commission.id,
      action: "COMMISSION_PAYOUT",
      before: {
        paidAmount: commission.paidAmount,
        status: commission.status,
      },
      after: {
        payoutId: payout.id,
        amount: payout.amount,
        method: payout.method,
        receiptNo: payout.receiptNo,
        paidAmount: updated?.paidAmount,
        status: updated?.status,
      },
    });

    return {
      commission: updated,
      payout,
      bookingId: commission.bookingId,
      unitId: commission.unitId,
    };
  });

  revalidateSalesPaths(result.unitId, result.bookingId);
  return result;
}

export async function voidCommissionPayment(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "commissions.void");

  const parsed = parseInput(voidCommissionPaymentSchema, input);

  const result = await db.transaction(async (tx) => {
    const [payout] = await tx
      .select()
      .from(commissionPayments)
      .where(eq(commissionPayments.id, parsed.paymentId))
      .for("update");

    if (!payout) {
      throw new NotFoundError("Commission payout not found");
    }
    if (payout.isVoided) {
      throw new ValidationError("This commission payout is already voided.");
    }

    const [commission] = await tx
      .select()
      .from(commissions)
      .where(eq(commissions.id, payout.commissionId))
      .for("update");

    if (!commission) {
      throw new NotFoundError("Commission record not found");
    }

    const now = new Date();
    await tx
      .update(commissionPayments)
      .set({
        isVoided: true,
        voidedAt: now,
        voidedReason: parsed.reason.trim(),
        voidedBy: session.user.id,
        updatedAt: now,
      })
      .where(eq(commissionPayments.id, payout.id));

    const activePayouts = await tx
      .select({ amount: commissionPayments.amount })
      .from(commissionPayments)
      .where(
        and(
          eq(commissionPayments.commissionId, commission.id),
          eq(commissionPayments.isVoided, false),
        ),
      );

    let newPaidPaisa = 0n;
    for (const row of activePayouts) {
      newPaidPaisa += parseDecimal(row.amount);
    }

    const nextStatus = deriveCommissionStatus(
      parseDecimal(commission.commissionAmount),
      newPaidPaisa,
      parseDecimal(commission.recoveredAmount),
    );

    const [updated] = await tx
      .update(commissions)
      .set({
        paidAmount: formatDecimal(newPaidPaisa),
        status: nextStatus,
        updatedAt: now,
      })
      .where(eq(commissions.id, commission.id))
      .returning();

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "commission",
      entityId: commission.id,
      action: "COMMISSION_VOID",
      before: {
        payoutId: payout.id,
        payoutAmount: payout.amount,
        paidAmount: commission.paidAmount,
        status: commission.status,
      },
      after: {
        isVoided: true,
        reason: parsed.reason.trim(),
        paidAmount: updated?.paidAmount,
        status: updated?.status,
      },
    });

    return {
      commission: updated,
      bookingId: commission.bookingId,
      unitId: commission.unitId,
    };
  });

  revalidateSalesPaths(result.unitId, result.bookingId);
  return result;
}

export async function approveDiscount(input: unknown) {
  const parsed = parseInput(approveDiscountSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "sales.large_discount");

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) throw new NotFoundError("Booking not found");
    if (booking.status !== "PENDING_DISCOUNT") {
      throw new ValidationError(
        "Only bookings waiting for discount approval can be approved.",
      );
    }

    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, booking.unitId))
      .for("update");
    if (!unit) throw new NotFoundError("Unit not found");
    await assertNoOpenTransfer(tx, unit.id);

    const fullyPaid = parseDecimal(booking.paidTotal) >= parseDecimal(booking.netPrice);
    const nextStatus = fullyPaid ? ("COMPLETED" as const) : ("ACTIVE" as const);

    await tx
      .update(bookings)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(bookings.id, booking.id));

    if (fullyPaid) {
      await changeUnitStatusInTx(
        tx,
        {
          unitId: unit.id,
          expectedVersion: unit.version,
          toStatus: "SOLD",
          bookingRef: booking.bookingNo,
          soldPricePkr: booking.netPrice,
          reason: `Discount approved and booking ${booking.bookingNo} paid in full`,
        },
        session.user,
      );

      const partyRows = await tx
        .select({ clientId: bookingParties.clientId })
        .from(bookingParties)
        .where(eq(bookingParties.bookingId, booking.id))
        .orderBy(asc(bookingParties.sortOrder));

      const [saleRecord] = await tx
        .insert(sales)
        .values({
          unitId: unit.id,
          clientId: booking.clientId,
          bookingId: booking.id,
          serialNo: booking.serialNo,
          applicationFormNo: booking.applicationFormNo,
          registrationNo: booking.registrationNo,
          salePrice: booking.netPrice,
          soldAt: new Date(),
          notes: `Completed booking ${booking.bookingNo} after discount approval`,
          status: "ACTIVE",
          createdBy: session.user.id,
        })
        .returning({ id: sales.id });
      if (saleRecord) {
        await insertSaleParties(
          tx,
          saleRecord.id,
          partyRows.map((row) => row.clientId),
        );
      }
    }

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "booking",
      entityId: booking.id,
      action: "DISCOUNT_APPROVE",
      after: {
        bookingNo: booking.bookingNo,
        unitId: booking.unitId,
        discountType: booking.discountType,
        discountValue: booking.discountValue,
        discountReason: booking.discountReason,
        netPrice: booking.netPrice,
        status: nextStatus,
      },
    });

    return { bookingId: booking.id, unitId: booking.unitId, status: nextStatus };
  });

  logger.info(
    { bookingId: result.bookingId, actorId: session.user.id },
    "discount approved",
  );
  revalidateSalesPaths(result.unitId, result.bookingId);
  return result;
}

export async function rejectDiscount(input: unknown) {
  const parsed = parseInput(rejectDiscountSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "sales.large_discount");

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) throw new NotFoundError("Booking not found");
    if (booking.status !== "PENDING_DISCOUNT") {
      throw new ValidationError(
        "Only bookings waiting for discount approval can be rejected.",
      );
    }

    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, booking.unitId))
      .for("update");
    if (!unit) throw new NotFoundError("Unit not found");
    await assertNoOpenTransfer(tx, unit.id);

    const now = new Date();
    await tx
      .update(payments)
      .set({
        isVoided: true,
        voidedAt: now,
        voidedReason: parsed.reason,
        voidedBy: session.user.id,
        updatedAt: now,
      })
      .where(and(eq(payments.bookingId, booking.id), eq(payments.isVoided, false)));

    await tx
      .update(installments)
      .set({ status: "CANCELLED", updatedAt: now })
      .where(
        and(
          eq(installments.bookingId, booking.id),
          sql`${installments.status} IN ('PENDING', 'PARTIAL', 'OVERDUE')`,
        ),
      );

    await tx
      .update(commissions)
      .set({ status: "CANCELLED", updatedAt: now })
      .where(eq(commissions.bookingId, booking.id));

    await tx
      .update(bookings)
      .set({
        status: "CANCELLED",
        paidTotal: "0.00",
        updatedAt: now,
      })
      .where(eq(bookings.id, booking.id));

    await changeUnitStatusInTx(
      tx,
      {
        unitId: unit.id,
        expectedVersion: unit.version,
        toStatus: "AVAILABLE",
        reason: parsed.reason,
      },
      session.user,
    );

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "booking",
      entityId: booking.id,
      action: "DISCOUNT_REJECT",
      after: {
        bookingNo: booking.bookingNo,
        unitId: booking.unitId,
        reason: parsed.reason,
        status: "CANCELLED",
      },
    });

    return { bookingId: booking.id, unitId: booking.unitId };
  });

  logger.info(
    { bookingId: result.bookingId, actorId: session.user.id },
    "discount rejected",
  );
  revalidateSalesPaths(result.unitId, result.bookingId);
  return result;
}
