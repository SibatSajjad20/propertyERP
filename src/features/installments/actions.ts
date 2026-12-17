"use server";

import { asc, eq, inArray } from "drizzle-orm";
import { revalidatePath, revalidateTag } from "next/cache";
import type { z } from "zod";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { bookings, installments, payments, sales } from "@/db/schema/sales";
import { units } from "@/db/schema/units";
import { requireSession } from "@/lib/auth";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { formatDecimal, parseDecimal } from "@/lib/money";
import { assertCan } from "@/lib/permissions";
import { changeUnitStatusInTx } from "@/features/units/status-service";
import { allocatePaymentReceiptNumber } from "@/features/sales/document-numbers";
import { copySalePartiesFromBooking } from "@/features/sales/parties";
import { resolveOptionalPaymentProof } from "@/features/documents/payment-proof-helpers";
import { syncBookingInvoicesInTx } from "@/features/billing/sync";
import {
  invalidateDashboardBundleCache,
  invalidateNavCountsCache,
} from "@/features/dashboard/queries";
import { assertNoOpenTransfer } from "@/features/transfers/lock";
import { recalculateInstallmentAllocations, validateReschedule } from "./calculator";
import { calculateInstallmentSurcharge, summarizeBookingSurcharges } from "./surcharge";
import { getClientProfileWithBookings, searchInstallmentsClients } from "./queries";
import {
  editPaymentSchema,
  recordInstallmentPaymentSchema,
  rescheduleInstallmentsSchema,
  toggleBookingSurchargeExemptSchema,
  voidPaymentSchema,
  waiveInstallmentSurchargeSchema,
} from "./schema";

export async function searchClientsAction(q?: string) {
  const session = await requireSession();
  assertCan(session.user.role, "installments.read");
  return searchInstallmentsClients(q);
}

export async function getClientProfileAction(clientId: string) {
  const session = await requireSession();
  assertCan(session.user.role, "installments.read");
  return getClientProfileWithBookings(clientId);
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

function revalidateInstallmentPaths(unitId?: string, bookingId?: string) {
  invalidateDashboardBundleCache();
  invalidateNavCountsCache();
  revalidateTag("dashboard", "max");
  revalidateTag("report-summary", "max");
  revalidatePath("/installments");
  revalidatePath("/bookings");
  revalidatePath("/reports");
  revalidatePath("/reports/summary");
  revalidatePath("/reports/installments");
  revalidatePath("/reports/collections");
  revalidatePath("/reports/client-ledger");
  revalidatePath("/");
  if (unitId) revalidatePath(`/units/${unitId}`);
  if (bookingId) revalidatePath(`/bookings/${bookingId}`);
}

function resolveInstallmentPaidAt(
  alloc: { id: string; status: string; receiptNos: string | null },
  allPayments: Array<{ receiptNo: string; isVoided: boolean; paidAt: Date }>,
  existingPaidAt: Date | null | undefined,
  fallbackNow: Date,
): Date | null {
  if (alloc.status !== "PAID") {
    return null;
  }
  if (alloc.receiptNos) {
    const receipts = new Set(
      alloc.receiptNos
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean),
    );
    let latest: Date | null = null;
    for (const p of allPayments) {
      if (p.isVoided || !receipts.has(p.receiptNo)) continue;
      if (!latest || p.paidAt.getTime() > latest.getTime()) {
        latest = p.paidAt;
      }
    }
    if (latest) return latest;
  }
  return existingPaidAt ?? fallbackNow;
}

function recalculateSurchargePaidAmounts(
  instRows: Array<{
    id: string;
    seq: number;
    amount: string;
    paidAmount: string;
    dueDate: Date;
    status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "CANCELLED";
    surchargeWaived: boolean;
    surchargeWaivedAmount: string | null;
  }>,
  allPayments: Array<{
    amount: string;
    category: string;
    surchargeAmount: string | null;
    isVoided: boolean;
    paidAt: Date;
    createdAt: Date;
  }>,
  bookingSurchargeExempt: boolean,
): Map<string, string> {
  const paidMap = new Map<string, bigint>();
  const sortedInst = [...instRows].sort((a, b) => a.seq - b.seq);
  for (const inst of sortedInst) {
    paidMap.set(inst.id, 0n);
  }

  const surchargePayments = allPayments
    .filter((p) => !p.isVoided)
    .sort(
      (a, b) =>
        a.paidAt.getTime() - b.paidAt.getTime() ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );

  for (const p of surchargePayments) {
    const totalPaisa = parseDecimal(p.amount);
    const rawSurPaisa = parseDecimal(p.surchargeAmount || "0");
    let remaining =
      p.category === "SURCHARGE"
        ? totalPaisa
        : rawSurPaisa > totalPaisa
          ? totalPaisa
          : rawSurPaisa;
    if (remaining <= 0n) continue;

    for (const inst of sortedInst) {
      if (remaining <= 0n) break;
      const alreadyPaid = paidMap.get(inst.id) ?? 0n;
      const sc = calculateInstallmentSurcharge(
        {
          amount: inst.amount,
          paidAmount: inst.paidAmount,
          dueDate: inst.dueDate,
          status: inst.status,
          surchargeWaived: inst.surchargeWaived,
          surchargeWaivedAmount: inst.surchargeWaivedAmount,
          surchargePaidAmount: formatDecimal(alreadyPaid),
          bookingSurchargeExempt,
        },
        p.paidAt,
      );
      const duePaisa = parseDecimal(sc.netDuePkr);
      if (duePaisa <= 0n) continue;
      const apply = remaining < duePaisa ? remaining : duePaisa;
      remaining -= apply;
      paidMap.set(inst.id, alreadyPaid + apply);
    }
  }

  const formatted = new Map<string, string>();
  for (const [id, paisa] of paidMap.entries()) {
    formatted.set(id, formatDecimal(paisa));
  }
  return formatted;
}

/**
 * Records an installment payment.
 * Allocates waterfall to unpaid installments.
 * When fully paid, auto-moves unit to SOLD and booking to COMPLETED.
 */
export async function recordInstallmentPayment(input: unknown) {
  const parsed = parseInput(recordInstallmentPaymentSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "payments.create");

  const recorded = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    const idempotencyKey = parsed.idempotencyKey?.trim() || null;
    if (idempotencyKey) {
      const [existingByKey] = await tx
        .select()
        .from(payments)
        .where(eq(payments.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existingByKey) {
        if (existingByKey.bookingId !== booking.id) {
          throw new ConflictError(
            "This idempotency key was already used for another booking.",
          );
        }
        return {
          payment: existingByKey,
          receiptNo: existingByKey.receiptNo,
          unitId: booking.unitId,
          bookingId: booking.id,
          isCompleted: booking.status === "COMPLETED",
        };
      }
    }

    if (booking.status !== "ACTIVE") {
      throw new ValidationError(
        `Cannot record payments on ${booking.status.toLowerCase()} bookings.`,
      );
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

    const paidAt = parsed.paidAt ? new Date(parsed.paidAt) : new Date();

    const allInstRows = await tx
      .select()
      .from(installments)
      .where(eq(installments.bookingId, booking.id))
      .orderBy(asc(installments.seq))
      .for("update");

    const existingPayments = await tx
      .select()
      .from(payments)
      .where(eq(payments.bookingId, booking.id))
      .orderBy(asc(payments.id))
      .for("update");

    // Auto-detect category from booking / first unpaid installment if caller didn't pick one explicitly
    const downPaymentPaisa = parseDecimal(booking.downPayment || "0");
    const isDownPaymentSettled = parseDecimal(booking.paidTotal) >= downPaymentPaisa;

    let paymentCategory = parsed.category;
    if (paymentCategory === "DOWN_PAYMENT" && isDownPaymentSettled) {
      throw new ValidationError(
        "Down payment is already fully paid for this booking. Please choose Installment or another payment category.",
      );
    }
    if (!paymentCategory) {
      if (!isDownPaymentSettled) {
        paymentCategory = "DOWN_PAYMENT";
      } else {
        const oldestUnpaid = allInstRows.find(
          (i) =>
            i.status !== "CANCELLED" &&
            parseDecimal(i.paidAmount) < parseDecimal(i.amount),
        );
        if (oldestUnpaid?.type === "BALLOON") {
          paymentCategory = "BALLOON";
        } else if (oldestUnpaid?.type === "POSSESSION") {
          paymentCategory = "POSSESSION";
        } else if (oldestUnpaid?.type === "POST_POSSESSION") {
          paymentCategory = "POST_POSSESSION";
        } else {
          paymentCategory = "INSTALLMENT";
        }
      }
    }

    const surchargePaidById = new Map(
      allInstRows.map((i) => [i.id, i.surchargePaidAmount || "0.00"]),
    );

    const surchargePaisa = parseDecimal(parsed.surchargeAmountPkr || "0");
    const totalAmountPaisa = parseDecimal(parsed.amountPkr);
    if (totalAmountPaisa <= 0n) {
      throw new ValidationError("Payment amount must be greater than zero.");
    }

    const effectiveSurchargePaisa =
      paymentCategory === "SURCHARGE"
        ? totalAmountPaisa
        : surchargePaisa > totalAmountPaisa
          ? totalAmountPaisa
          : surchargePaisa;

    if (paymentCategory === "SURCHARGE" || effectiveSurchargePaisa > 0n) {
      const surchargeSummary = summarizeBookingSurcharges(
        allInstRows,
        booking.surchargeExempt,
        paidAt,
      );
      const totalSurchargeDuePaisa = parseDecimal(surchargeSummary.totalNetDuePkr);

      if (paymentCategory === "SURCHARGE" && totalSurchargeDuePaisa <= 0n) {
        throw new ValidationError(
          booking.surchargeExempt
            ? "This booking is exempt from late payment surcharge."
            : "No surcharge is currently due on this booking.",
        );
      }

      if (effectiveSurchargePaisa > totalSurchargeDuePaisa) {
        throw new ValidationError(
          `Surcharge amount (Rs ${formatDecimal(effectiveSurchargePaisa)}) exceeds applicable surcharge due (Rs ${formatDecimal(totalSurchargeDuePaisa)}).`,
        );
      }
    }

    const principalPaisa =
      paymentCategory === "SURCHARGE" ? 0n : totalAmountPaisa - effectiveSurchargePaisa;
    const netPricePaisa = parseDecimal(booking.netPrice);
    const currentPaidPaisa = parseDecimal(booking.paidTotal);
    const remainingPrincipalPaisa =
      netPricePaisa > currentPaidPaisa ? netPricePaisa - currentPaidPaisa : 0n;

    if (principalPaisa > remainingPrincipalPaisa) {
      throw new ValidationError(
        `Payment principal (Rs ${formatDecimal(principalPaisa)}) exceeds remaining booking balance (Rs ${formatDecimal(remainingPrincipalPaisa)}).`,
      );
    }

    const receiptNo = await allocatePaymentReceiptNumber(tx, paidAt);
    const proof = resolveOptionalPaymentProof(parsed.proofPath, parsed.proofMimeType);

    const isCashMethod = parsed.method === "CASH";
    const normalizedChequeNo = isCashMethod ? null : parsed.chequeNo?.trim() || null;
    const normalizedBank = isCashMethod ? null : parsed.bank?.trim() || null;

    // Insert payment record
    const [newPayment] = await tx
      .insert(payments)
      .values({
        bookingId: booking.id,
        receiptNo,
        idempotencyKey,
        category: paymentCategory,
        amount: parsed.amountPkr,
        surchargeAmount: formatDecimal(effectiveSurchargePaisa),
        method: parsed.method,
        chequeNo: normalizedChequeNo,
        bank: normalizedBank,
        reference: parsed.notes?.trim() || normalizedChequeNo || null,
        paidAt,
        proofPath: proof.proofPath,
        proofMimeType: proof.proofMimeType,
        proofUploadedAt: proof.proofUploadedAt,
        notes: parsed.notes?.trim() || null,
        receivedBy: session.user.id,
        isVoided: false,
      })
      .returning();

    if (!newPayment) {
      throw new Error("Failed to record payment");
    }

    // Allocate paid surcharge (if any) across oldest installments with surcharge due
    if (effectiveSurchargePaisa > 0n) {
      let remainingSurcharge = effectiveSurchargePaisa;
      for (const inst of allInstRows) {
        if (remainingSurcharge <= 0n) break;
        const sc = calculateInstallmentSurcharge(
          {
            amount: inst.amount,
            paidAmount: inst.paidAmount,
            dueDate: inst.dueDate,
            status: inst.status,
            surchargeWaived: inst.surchargeWaived,
            surchargeWaivedAmount: inst.surchargeWaivedAmount,
            surchargePaidAmount: inst.surchargePaidAmount,
            bookingSurchargeExempt: booking.surchargeExempt,
          },
          paidAt,
        );
        const duePaisa = parseDecimal(sc.netDuePkr);
        if (duePaisa <= 0n) continue;
        const applyPaisa = remainingSurcharge < duePaisa ? remainingSurcharge : duePaisa;
        remainingSurcharge -= applyPaisa;
        const newSurchargePaid =
          parseDecimal(inst.surchargePaidAmount || "0") + applyPaisa;
        const newSurchargePaidPkr = formatDecimal(newSurchargePaid);
        surchargePaidById.set(inst.id, newSurchargePaidPkr);
        await tx
          .update(installments)
          .set({
            surchargePaidAmount: newSurchargePaidPkr,
            updatedAt: new Date(),
          })
          .where(eq(installments.id, inst.id));
      }
    }

    const allPayments = [...existingPayments, newPayment];
    const existingPaidAtById = new Map(allInstRows.map((i) => [i.id, i.paidAt]));

    const allocationResult = recalculateInstallmentAllocations({
      booking: {
        id: booking.id,
        netPrice: booking.netPrice,
        downPayment: booking.downPayment,
        tokenAdjustedAmount: booking.tokenAdjustedAmount,
      },
      installments: allInstRows,
      payments: allPayments,
      asOfDate: new Date(),
    });

    // Update installments with new paidAmount, status, receiptNos
    for (const alloc of allocationResult.installments) {
      await tx
        .update(installments)
        .set({
          paidAmount: alloc.paidAmount,
          status: alloc.status,
          receiptNos: alloc.receiptNos,
          paidAt: resolveInstallmentPaidAt(
            alloc,
            allPayments,
            existingPaidAtById.get(alloc.id),
            paidAt,
          ),
          updatedAt: new Date(),
        })
        .where(eq(installments.id, alloc.id));
    }

    const surchargeAfter = summarizeBookingSurcharges(
      allocationResult.installments.map((alloc) => {
        const orig = allInstRows.find((row) => row.id === alloc.id);
        return {
          amount: orig?.amount ?? alloc.paidAmount,
          paidAmount: alloc.paidAmount,
          dueDate: orig?.dueDate ?? paidAt,
          status: alloc.status,
          paidAt: resolveInstallmentPaidAt(
            alloc,
            allPayments,
            existingPaidAtById.get(alloc.id),
            paidAt,
          ),
          surchargeWaived: orig?.surchargeWaived,
          surchargeWaivedAmount: orig?.surchargeWaivedAmount,
          surchargePaidAmount:
            surchargePaidById.get(alloc.id) ?? orig?.surchargePaidAmount,
        };
      }),
      booking.surchargeExempt,
      paidAt,
    );
    const isCompleted =
      allocationResult.isCompleted && parseDecimal(surchargeAfter.totalNetDuePkr) === 0n;
    await tx
      .update(bookings)
      .set({
        paidTotal: allocationResult.paidTotalPkr,
        status: isCompleted ? "COMPLETED" : "ACTIVE",
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, booking.id));

    // Audit log
    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "payments",
      entityId: newPayment.id,
      action: "PAYMENT_RECORD",
      before: null,
      after: {
        receiptNo,
        amount: parsed.amountPkr,
        bookingNo: booking.bookingNo,
        paidTotalPkr: allocationResult.paidTotalPkr,
        isCompleted,
      },
    });

    await syncBookingInvoicesInTx(tx, booking.id);

    // Auto-move unit to SOLD if completed
    if (isCompleted && unit.status === "BOOKED") {
      await changeUnitStatusInTx(
        tx,
        {
          unitId: unit.id,
          expectedVersion: unit.version,
          toStatus: "SOLD",
          bookingRef: booking.bookingNo,
          soldPricePkr: booking.netPrice,
          reason: `100% paid on booking ${booking.bookingNo}`,
        },
        session.user,
      );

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
          soldAt: paidAt,
          notes: `Completed booking ${booking.bookingNo}`,
          status: "ACTIVE",
          createdBy: session.user.id,
        })
        .returning({ id: sales.id });
      if (saleRecord) {
        await copySalePartiesFromBooking(tx, saleRecord.id, booking.id, booking.clientId);
      }
    }

    return {
      payment: newPayment,
      receiptNo,
      unitId: unit.id,
      bookingId: booking.id,
      isCompleted,
    };
  });

  logger.info(
    {
      paymentId: recorded.payment.id,
      receiptNo: recorded.receiptNo,
      actorId: session.user.id,
    },
    "payment recorded",
  );

  revalidateInstallmentPaths(recorded.unitId, recorded.bookingId);
  return recorded;
}

/**
 * Voids a payment. ADMIN only.
 * Marks isVoided = true and recalculates allocation across all installments.
 */
export async function voidPayment(input: unknown) {
  const parsed = parseInput(voidPaymentSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "payments.void");

  // Resolve bookingId read-only first so locks inside the transaction always follow
  // the canonical order: bookings -> units -> installments -> payments.
  const [paymentRef] = await db
    .select({
      id: payments.id,
      bookingId: payments.bookingId,
      category: payments.category,
    })
    .from(payments)
    .where(eq(payments.id, parsed.paymentId))
    .limit(1);

  if (!paymentRef) {
    throw new NotFoundError("Payment not found");
  }

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, paymentRef.bookingId))
      .for("update");

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    if (booking.status === "RETURNED" || booking.status === "CANCELLED") {
      throw new ValidationError(
        `Cannot void payments on ${booking.status.toLowerCase()} bookings.`,
      );
    }

    if (booking.status === "COMPLETED" && paymentRef.category !== "TRANSFER_FEE") {
      throw new ValidationError(
        "Cannot void payments on a completed (sold) booking. Reverse the sale or process a buyback first.",
      );
    }

    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, booking.unitId))
      .for("update");

    if (!unit) {
      throw new NotFoundError("Unit not found");
    }
    if (paymentRef.category !== "TRANSFER_FEE") {
      await assertNoOpenTransfer(tx, unit.id);
    }

    const allInstRows = await tx
      .select()
      .from(installments)
      .where(eq(installments.bookingId, booking.id))
      .orderBy(asc(installments.seq))
      .for("update");

    const allPayments = await tx
      .select()
      .from(payments)
      .where(eq(payments.bookingId, booking.id))
      .orderBy(asc(payments.id))
      .for("update");

    const payment = allPayments.find((p) => p.id === parsed.paymentId);
    if (!payment) {
      throw new NotFoundError("Payment not found");
    }

    if (payment.isVoided) {
      throw new ValidationError("Payment is already voided");
    }

    const beforeState = {
      id: payment.id,
      receiptNo: payment.receiptNo,
      amount: payment.amount,
      isVoided: payment.isVoided,
      bookingPaidTotal: booking.paidTotal,
      bookingStatus: booking.status,
    };

    // Mark payment voided
    const now = new Date();
    await tx
      .update(payments)
      .set({
        isVoided: true,
        voidedAt: now,
        voidedReason: parsed.reason.trim(),
        voidedBy: session.user.id,
        updatedAt: now,
      })
      .where(eq(payments.id, payment.id));

    const updatedPayments = allPayments.map((p) =>
      p.id === payment.id ? { ...p, isVoided: true, voidedAt: now } : p,
    );
    const existingPaidAtById = new Map(allInstRows.map((i) => [i.id, i.paidAt]));

    const allocationResult = recalculateInstallmentAllocations({
      booking: {
        id: booking.id,
        netPrice: booking.netPrice,
        downPayment: booking.downPayment,
        tokenAdjustedAmount: booking.tokenAdjustedAmount,
      },
      installments: allInstRows,
      payments: updatedPayments,
      asOfDate: now,
    });

    const surchargePaidById = recalculateSurchargePaidAmounts(
      allInstRows,
      updatedPayments,
      booking.surchargeExempt,
    );

    // Update installments
    for (const alloc of allocationResult.installments) {
      await tx
        .update(installments)
        .set({
          paidAmount: alloc.paidAmount,
          status: alloc.status,
          receiptNos: alloc.receiptNos,
          paidAt: resolveInstallmentPaidAt(
            alloc,
            updatedPayments,
            existingPaidAtById.get(alloc.id),
            now,
          ),
          surchargePaidAmount: surchargePaidById.get(alloc.id) ?? "0.00",
          updatedAt: now,
        })
        .where(eq(installments.id, alloc.id));
    }

    const newStatus = allocationResult.isCompleted ? "COMPLETED" : "ACTIVE";
    await tx
      .update(bookings)
      .set({
        paidTotal: allocationResult.paidTotalPkr,
        status: newStatus,
        updatedAt: now,
      })
      .where(eq(bookings.id, booking.id));

    // Audit log
    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "payments",
      entityId: payment.id,
      action: "PAYMENT_VOID",
      before: beforeState,
      after: {
        id: payment.id,
        receiptNo: payment.receiptNo,
        isVoided: true,
        voidedReason: parsed.reason.trim(),
        newBookingPaidTotal: allocationResult.paidTotalPkr,
        newBookingStatus: newStatus,
      },
    });

    await syncBookingInvoicesInTx(tx, booking.id);

    return {
      paymentId: payment.id,
      bookingId: booking.id,
      unitId: booking.unitId,
      paidTotal: allocationResult.paidTotalPkr,
    };
  });

  logger.info(
    { paymentId: result.paymentId, actorId: session.user.id },
    "payment voided",
  );
  revalidateInstallmentPaths(result.unitId, result.bookingId);
  return result;
}

/**
 * Edits a payment amount, method, notes, etc. ADMIN only.
 * Recalculates allocation across all installments.
 */
export async function editPayment(input: unknown) {
  const parsed = parseInput(editPaymentSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "payments.edit");

  const [paymentRef] = await db
    .select({ id: payments.id, bookingId: payments.bookingId })
    .from(payments)
    .where(eq(payments.id, parsed.paymentId))
    .limit(1);

  if (!paymentRef) {
    throw new NotFoundError("Payment not found");
  }

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, paymentRef.bookingId))
      .for("update");

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    if (booking.status === "RETURNED" || booking.status === "CANCELLED") {
      throw new ValidationError(
        `Cannot edit payments on ${booking.status.toLowerCase()} bookings.`,
      );
    }

    if (booking.status === "COMPLETED") {
      throw new ValidationError(
        "Cannot edit payments on a completed (sold) booking. Reverse the sale or process a buyback first.",
      );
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

    const allInstRows = await tx
      .select()
      .from(installments)
      .where(eq(installments.bookingId, booking.id))
      .orderBy(asc(installments.seq))
      .for("update");

    const allPayments = await tx
      .select()
      .from(payments)
      .where(eq(payments.bookingId, booking.id))
      .orderBy(asc(payments.id))
      .for("update");

    const payment = allPayments.find((p) => p.id === parsed.paymentId);
    if (!payment) {
      throw new NotFoundError("Payment not found");
    }

    if (payment.isVoided) {
      throw new ValidationError("Cannot edit a voided payment");
    }

    const newAmountPaisa = parseDecimal(parsed.amountPkr);
    if (newAmountPaisa <= 0n) {
      throw new ValidationError("Payment amount must be greater than zero.");
    }

    const beforeState = {
      amount: payment.amount,
      method: payment.method,
      chequeNo: payment.chequeNo,
      bank: payment.bank,
      notes: payment.notes,
      paidAt: payment.paidAt,
      bookingPaidTotal: booking.paidTotal,
    };

    const now = new Date();
    const paidAt = parsed.paidAt ? new Date(parsed.paidAt) : payment.paidAt;

    const updatedPayments = allPayments.map((p) =>
      p.id === payment.id
        ? {
            ...p,
            amount: parsed.amountPkr,
            method: parsed.method,
            chequeNo: parsed.chequeNo?.trim() || null,
            bank: parsed.bank?.trim() || null,
            paidAt,
            notes: parsed.notes?.trim() || null,
          }
        : p,
    );

    const allocationResult = recalculateInstallmentAllocations({
      booking: {
        id: booking.id,
        netPrice: booking.netPrice,
        downPayment: booking.downPayment,
        tokenAdjustedAmount: booking.tokenAdjustedAmount,
      },
      installments: allInstRows,
      payments: updatedPayments,
      asOfDate: now,
    });

    if (parseDecimal(allocationResult.paidTotalPkr) > parseDecimal(booking.netPrice)) {
      throw new ValidationError(
        `Edited payment total (Rs ${allocationResult.paidTotalPkr}) exceeds booking net price (Rs ${booking.netPrice}).`,
      );
    }

    let nextProofPath = payment.proofPath;
    let nextProofMimeType = payment.proofMimeType;
    let nextProofUploadedAt = payment.proofUploadedAt;

    if (parsed.clearProof) {
      nextProofPath = null;
      nextProofMimeType = null;
      nextProofUploadedAt = null;
    } else if (parsed.proofPath !== undefined && parsed.proofPath !== payment.proofPath) {
      const resolved = resolveOptionalPaymentProof(
        parsed.proofPath,
        parsed.proofMimeType,
      );
      nextProofPath = resolved.proofPath;
      nextProofMimeType = resolved.proofMimeType;
      nextProofUploadedAt = resolved.proofUploadedAt;
    }

    await tx
      .update(payments)
      .set({
        amount: parsed.amountPkr,
        method: parsed.method,
        chequeNo: parsed.chequeNo?.trim() || null,
        bank: parsed.bank?.trim() || null,
        paidAt,
        proofPath: nextProofPath,
        proofMimeType: nextProofMimeType,
        proofUploadedAt: nextProofUploadedAt,
        notes: parsed.notes?.trim() || null,
        updatedAt: now,
      })
      .where(eq(payments.id, payment.id));

    const existingPaidAtById = new Map(allInstRows.map((i) => [i.id, i.paidAt]));
    const surchargePaidById = recalculateSurchargePaidAmounts(
      allInstRows,
      updatedPayments,
      booking.surchargeExempt,
    );

    for (const alloc of allocationResult.installments) {
      await tx
        .update(installments)
        .set({
          paidAmount: alloc.paidAmount,
          status: alloc.status,
          receiptNos: alloc.receiptNos,
          paidAt: resolveInstallmentPaidAt(
            alloc,
            updatedPayments,
            existingPaidAtById.get(alloc.id),
            now,
          ),
          surchargePaidAmount: surchargePaidById.get(alloc.id) ?? "0.00",
          updatedAt: now,
        })
        .where(eq(installments.id, alloc.id));
    }

    const surchargeAfter = summarizeBookingSurcharges(
      allocationResult.installments.map((alloc) => {
        const orig = allInstRows.find((row) => row.id === alloc.id);
        return {
          amount: orig?.amount ?? alloc.paidAmount,
          paidAmount: alloc.paidAmount,
          dueDate: orig?.dueDate ?? now,
          status: alloc.status,
          paidAt: resolveInstallmentPaidAt(
            alloc,
            updatedPayments,
            existingPaidAtById.get(alloc.id),
            now,
          ),
          surchargeWaived: orig?.surchargeWaived,
          surchargeWaivedAmount: orig?.surchargeWaivedAmount,
          surchargePaidAmount:
            surchargePaidById.get(alloc.id) ?? orig?.surchargePaidAmount,
        };
      }),
      booking.surchargeExempt,
      now,
    );
    const isCompleted =
      allocationResult.isCompleted && parseDecimal(surchargeAfter.totalNetDuePkr) === 0n;
    const newStatus = isCompleted ? "COMPLETED" : "ACTIVE";
    await tx
      .update(bookings)
      .set({
        paidTotal: allocationResult.paidTotalPkr,
        status: newStatus,
        updatedAt: now,
      })
      .where(eq(bookings.id, booking.id));

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "payments",
      entityId: payment.id,
      action: "PAYMENT_EDIT",
      before: beforeState,
      after: {
        amount: parsed.amountPkr,
        method: parsed.method,
        reason: parsed.reason.trim(),
        newBookingPaidTotal: allocationResult.paidTotalPkr,
        newBookingStatus: newStatus,
      },
    });

    await syncBookingInvoicesInTx(tx, booking.id);

    // If edited payment completes the booking, sync unit -> SOLD and create sales row
    if (isCompleted && unit.status === "BOOKED") {
      await changeUnitStatusInTx(
        tx,
        {
          unitId: unit.id,
          expectedVersion: unit.version,
          toStatus: "SOLD",
          bookingRef: booking.bookingNo,
          soldPricePkr: booking.netPrice,
          reason: `100% paid on booking ${booking.bookingNo} (payment edit)`,
        },
        session.user,
      );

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
          soldAt: paidAt,
          notes: `Completed booking ${booking.bookingNo}`,
          status: "ACTIVE",
          createdBy: session.user.id,
        })
        .returning({ id: sales.id });
      if (saleRecord) {
        await copySalePartiesFromBooking(tx, saleRecord.id, booking.id, booking.clientId);
      }
    }

    return {
      paymentId: payment.id,
      bookingId: booking.id,
      unitId: booking.unitId,
      paidTotal: allocationResult.paidTotalPkr,
    };
  });

  logger.info(
    { paymentId: result.paymentId, actorId: session.user.id },
    "payment edited",
  );
  revalidateInstallmentPaths(result.unitId, result.bookingId);
  return result;
}

/**
 * Reschedules unpaid installments. ADMIN only.
 * Live-validates that sum of new installments matches the remaining unpaid balance.
 */
export async function rescheduleInstallments(input: unknown) {
  const parsed = parseInput(rescheduleInstallmentsSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "installments.reschedule");

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    if (booking.status !== "ACTIVE") {
      throw new ValidationError(
        `Cannot reschedule ${booking.status.toLowerCase()} bookings.`,
      );
    }
    await assertNoOpenTransfer(tx, booking.unitId);

    // Fetch all current installments
    const existingInst = await tx
      .select()
      .from(installments)
      .where(eq(installments.bookingId, booking.id))
      .orderBy(asc(installments.seq))
      .for("update");

    // Calculate remaining unpaid balance across all unpaid installments.
    // Never delete PARTIAL installments (doing so would erase paidAmount/receiptNos and
    // break future waterfall recalculations); instead freeze them at their paidAmount.
    let unpaidBalancePaisa = 0n;
    const unpaidInstIdsToDelete: string[] = [];
    const partialInstToFreeze: Array<{ id: string; paidAmount: string }> = [];

    for (const inst of existingInst) {
      const amtP = parseDecimal(inst.amount);
      const paidP = parseDecimal(inst.paidAmount);
      const rem = amtP - paidP;
      if (rem > 0n && inst.status !== "PAID" && inst.status !== "CANCELLED") {
        unpaidBalancePaisa += rem;
        if (paidP > 0n) {
          partialInstToFreeze.push({ id: inst.id, paidAmount: inst.paidAmount });
        } else {
          unpaidInstIdsToDelete.push(inst.id);
        }
      }
    }

    const unpaidBalancePkr = formatDecimal(unpaidBalancePaisa);

    // Validate proposed installments against unpaid balance
    const validation = validateReschedule(
      unpaidBalancePkr,
      parsed.installments,
      parsed.reason,
    );

    if (!validation.valid) {
      throw new ValidationError(validation.error || "Reschedule validation failed");
    }

    const beforeState = existingInst.map((inst) => ({
      id: inst.id,
      seq: inst.seq,
      dueDate: inst.dueDate,
      amount: inst.amount,
      paidAmount: inst.paidAmount,
      status: inst.status,
    }));

    const now = new Date();

    // Freeze partially paid installments at their paid amount so historical receipts & totals stay intact
    for (const partial of partialInstToFreeze) {
      const orig = existingInst.find((i) => i.id === partial.id);
      const surchargeDue = orig
        ? parseDecimal(
            calculateInstallmentSurcharge(
              {
                amount: orig.amount,
                paidAmount: orig.paidAmount,
                dueDate: orig.dueDate,
                status: orig.status,
                paidAt: orig.paidAt,
                surchargeWaived: orig.surchargeWaived,
                surchargeWaivedAmount: orig.surchargeWaivedAmount,
                surchargePaidAmount: orig.surchargePaidAmount,
                bookingSurchargeExempt: booking.surchargeExempt,
              },
              now,
            ).netDuePkr,
          )
        : 0n;
      await tx
        .update(installments)
        .set({
          amount: partial.paidAmount,
          status: surchargeDue > 0n ? "PARTIAL" : "PAID",
          paidAt: orig?.paidAt ?? now,
          updatedAt: now,
        })
        .where(eq(installments.id, partial.id));
    }

    // Cancel (do not delete) unpaid rows so invoice FKs stay consistent.
    if (unpaidInstIdsToDelete.length > 0) {
      await tx
        .update(installments)
        .set({
          status: "CANCELLED",
          updatedAt: now,
        })
        .where(inArray(installments.id, unpaidInstIdsToDelete));
    }

    // Determine starting sequence number for new installments from all kept rows
    const cancelledSet = new Set(unpaidInstIdsToDelete);
    const paidSeqMax = existingInst
      .filter((i) => !cancelledSet.has(i.id))
      .reduce((max, i) => Math.max(max, i.seq), 0);

    // Insert new rescheduled installments
    const inserted = await tx
      .insert(installments)
      .values(
        parsed.installments.map((inst, idx) => {
          const dueDate = new Date(inst.dueDate);
          const isOverdue = dueDate < now;
          return {
            bookingId: booking.id,
            seq: paidSeqMax + idx + 1,
            type: "REGULAR" as const,
            dueDate,
            amount: inst.amountPkr,
            paidAmount: "0.00",
            status: isOverdue ? ("OVERDUE" as const) : ("PENDING" as const),
            createdAt: now,
            updatedAt: now,
          };
        }),
      )
      .returning();

    // Audit log
    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "installments",
      entityId: booking.id,
      action: "INSTALLMENT_RESCHEDULE",
      before: { count: beforeState.length, installments: beforeState },
      after: {
        reason: parsed.reason.trim(),
        unpaidBalancePkr,
        frozenPartialCount: partialInstToFreeze.length,
        newInstallmentCount: inserted.length,
        newInstallments: inserted.map((i) => ({
          seq: i.seq,
          dueDate: i.dueDate,
          amount: i.amount,
        })),
      },
    });

    await syncBookingInvoicesInTx(tx, booking.id);

    return {
      bookingId: booking.id,
      unitId: booking.unitId,
      rescheduledCount: inserted.length,
    };
  });

  logger.info(
    {
      bookingId: result.bookingId,
      count: result.rescheduledCount,
      actorId: session.user.id,
    },
    "installments rescheduled",
  );

  revalidateInstallmentPaths(result.unitId, result.bookingId);
  return result;
}

/**
 * Waives/removes overdue surcharge on a specific installment (ADMIN only, Surcharge Remove Policy).
 */
export async function waiveInstallmentSurcharge(input: unknown) {
  const parsed = parseInput(waiveInstallmentSurchargeSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "surcharges.waive");

  const result = await db.transaction(async (tx) => {
    const [inst] = await tx
      .select()
      .from(installments)
      .where(eq(installments.id, parsed.installmentId))
      .for("update");

    if (!inst) {
      throw new NotFoundError("Installment not found");
    }

    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, inst.bookingId))
      .limit(1);

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    const now = new Date();
    const currentCalc = calculateInstallmentSurcharge(
      {
        amount: inst.amount,
        paidAmount: inst.paidAmount,
        dueDate: inst.dueDate,
        status: inst.status,
        surchargeWaived: inst.surchargeWaived,
        surchargeWaivedAmount: inst.surchargeWaivedAmount,
        surchargePaidAmount: inst.surchargePaidAmount,
        bookingSurchargeExempt: booking.surchargeExempt,
      },
      now,
    );

    const waiveFull = parsed.waiveFull;
    const explicitAmount = parsed.waiveAmountPkr
      ? formatDecimal(parseDecimal(parsed.waiveAmountPkr))
      : currentCalc.netDuePkr;

    const newWaivedAmount = waiveFull
      ? currentCalc.rawAccruedPkr
      : formatDecimal(
          parseDecimal(inst.surchargeWaivedAmount || "0") + parseDecimal(explicitAmount),
        );

    await tx
      .update(installments)
      .set({
        surchargeWaived: waiveFull,
        surchargeWaivedAmount: newWaivedAmount,
        surchargeWaivedReason: parsed.reason.trim(),
        surchargeWaivedBy: session.user.id,
        surchargeWaivedAt: now,
        updatedAt: now,
      })
      .where(eq(installments.id, inst.id));

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "installment",
      entityId: inst.id,
      action: "SURCHARGE_WAIVE",
      before: {
        surchargeWaived: inst.surchargeWaived,
        surchargeWaivedAmount: inst.surchargeWaivedAmount,
        netDueBefore: currentCalc.netDuePkr,
      },
      after: {
        surchargeWaived: waiveFull,
        surchargeWaivedAmount: newWaivedAmount,
        reason: parsed.reason.trim(),
      },
    });

    return {
      installmentId: inst.id,
      bookingId: booking.id,
      unitId: booking.unitId,
    };
  });

  revalidateInstallmentPaths(result.unitId, result.bookingId);
  return result;
}

/**
 * Enables or disables booking-wide Surcharge Remove Policy (ADMIN only).
 */
export async function toggleBookingSurchargeExemption(input: unknown) {
  const parsed = parseInput(toggleBookingSurchargeExemptSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "surcharges.waive");

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    const now = new Date();
    await tx
      .update(bookings)
      .set({
        surchargeExempt: parsed.exempt,
        surchargeExemptReason: parsed.reason.trim(),
        surchargeExemptBy: session.user.id,
        surchargeExemptAt: now,
        updatedAt: now,
      })
      .where(eq(bookings.id, booking.id));

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "booking",
      entityId: booking.id,
      action: "SURCHARGE_EXEMPT",
      before: { surchargeExempt: booking.surchargeExempt },
      after: { surchargeExempt: parsed.exempt, reason: parsed.reason.trim() },
    });

    return {
      bookingId: booking.id,
      unitId: booking.unitId,
      surchargeExempt: parsed.exempt,
    };
  });

  revalidateInstallmentPaths(result.unitId, result.bookingId);
  return result;
}
