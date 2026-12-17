"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { bookings, installments, invoices, reservations } from "@/db/schema/sales";
import type { InvoiceCategory } from "@/db/schema/enums";
import { calculateInstallmentSurcharge } from "@/features/installments/surcharge";
import { allocateInvoiceNumber } from "@/features/sales/document-numbers";
import { assertNoOpenTransfer } from "@/features/transfers/lock";
import { requireSession } from "@/lib/auth";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { formatDecimal, parseDecimal } from "@/lib/money";
import { assertCan } from "@/lib/permissions";
import type { z } from "zod";
import {
  cancelInvoiceSchema,
  createInvoiceSchema,
  type CancelInvoiceInput,
  type CreateInvoiceInput,
} from "./schema";

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? "Invalid input");
  }
  return result.data;
}

function defaultDueDate(base?: Date | null): Date {
  const now = new Date();
  if (base && base.getTime() > now.getTime()) {
    return base;
  }
  const d = new Date(now);
  d.setDate(d.getDate() + 7);
  return d;
}

function installmentLabel(inst: {
  seq: number;
  type: string;
  label: string | null;
}): string {
  if (inst.label) return inst.label;
  if (inst.type === "BALLOON") return `Balloon #${inst.seq}`;
  if (inst.type === "POSSESSION") return "Possession";
  if (inst.type === "POST_POSSESSION") return "Post-Possession";
  return `Installment #${inst.seq}`;
}

export async function createInvoice(input: CreateInvoiceInput) {
  const session = await requireSession();
  assertCan(session.user.role, "invoices.create");

  const parsed = parseInput(createInvoiceSchema, input);
  const now = new Date();

  const created = await db.transaction(async (tx) => {
    if (parsed.mode === "RESERVATION_TOKEN") {
      if (!parsed.reservationId) {
        throw new ValidationError(
          "Reservation ID is required for a reservation invoice.",
        );
      }
      const [res] = await tx
        .select()
        .from(reservations)
        .where(eq(reservations.id, parsed.reservationId))
        .for("update");

      if (!res) throw new NotFoundError("Reservation not found");
      if (res.status !== "ACTIVE") {
        throw new ValidationError("Can only issue an invoice for an active reservation.");
      }

      const targetPaisa = parseDecimal(res.targetDownPayment || "0");
      const paidPaisa = parseDecimal(res.tokenAmount || "0");
      const remainingPaisa = targetPaisa > paidPaisa ? targetPaisa - paidPaisa : 0n;

      if (targetPaisa <= 0n) {
        throw new ValidationError(
          "No Target Down Payment is set on this reservation. Convert to a booking or set a target down payment first.",
        );
      }
      if (remainingPaisa <= 0n) {
        throw new ValidationError(
          "Target down payment for this reservation has already been collected in full.",
        );
      }

      const resolvedDue = parsed.dueDate
        ? new Date(parsed.dueDate)
        : defaultDueDate(res.expiresAt);
      if (Number.isNaN(resolvedDue.getTime())) {
        throw new ValidationError("Invalid due date provided.");
      }

      const invoiceNo = await allocateInvoiceNumber(tx, now);
      const initialStatus =
        resolvedDue.getTime() < now.getTime()
          ? "OVERDUE"
          : paidPaisa > 0n
            ? "PARTIAL"
            : "UNPAID";

      const [inserted] = await tx
        .insert(invoices)
        .values({
          invoiceNo,
          clientId: res.clientId,
          unitId: res.unitId,
          reservationId: res.id,
          category: "TOKEN",
          title:
            paidPaisa > 0n
              ? "Down Payment Balance (Reservation)"
              : "Down Payment / Token",
          installmentIds: [],
          principalAmount: formatDecimal(targetPaisa),
          surchargeAmount: "0.00",
          paidBeforeIssue: formatDecimal(paidPaisa),
          amountDue: formatDecimal(remainingPaisa),
          issueDate: now,
          dueDate: resolvedDue,
          status: initialStatus,
          notes: parsed.notes?.trim() || null,
          signatoryId: parsed.signatoryId || null,
          createdBy: session.user.id,
        })
        .returning();

      if (!inserted) throw new Error("Failed to create reservation invoice");

      await tx.insert(auditLog).values({
        actorId: session.user.id,
        entity: "invoice",
        entityId: inserted.id,
        action: "INVOICE_CREATE",
        before: null,
        after: {
          invoiceNo: inserted.invoiceNo,
          reservationId: res.id,
          category: "TOKEN",
          amountDue: inserted.amountDue,
          dueDate: inserted.dueDate.toISOString(),
        },
      });

      return inserted;
    }

    if (!parsed.bookingId) {
      throw new ValidationError("Booking ID is required to generate an invoice.");
    }

    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, parsed.bookingId))
      .for("update");

    if (!booking) throw new NotFoundError("Booking not found");
    if (booking.status === "CANCELLED" || booking.status === "RETURNED") {
      throw new ValidationError(
        "Cannot issue an invoice for a cancelled or returned booking.",
      );
    }
    if (booking.status === "COMPLETED") {
      throw new ValidationError("This booking is already fully paid.");
    }
    await assertNoOpenTransfer(tx, booking.unitId);

    let category: InvoiceCategory = "INSTALLMENT";
    let title = "";
    let linkedInstIds: string[] = [];
    let principalPaisa = 0n;
    let paidBeforePaisa = 0n;
    let surchargePaisa = 0n;
    let amountDuePaisa = 0n;
    let resolvedDueDate: Date = defaultDueDate(null);

    if (parsed.mode === "DOWN_PAYMENT") {
      const dpPaisa = parseDecimal(booking.downPayment || "0");
      const paidPaisa = parseDecimal(booking.paidTotal || "0");
      const dpPaidPaisa = paidPaisa > dpPaisa ? dpPaisa : paidPaisa;
      const dpRemainingPaisa = dpPaisa > dpPaidPaisa ? dpPaisa - dpPaidPaisa : 0n;

      if (dpRemainingPaisa <= 0n) {
        throw new ValidationError("Down payment for this booking is already fully paid.");
      }

      category = "DOWN_PAYMENT";
      title = dpPaidPaisa > 0n ? "Down Payment Balance" : "Down Payment";
      principalPaisa = dpPaisa;
      paidBeforePaisa = dpPaidPaisa;
      amountDuePaisa = dpRemainingPaisa;
      resolvedDueDate = parsed.dueDate
        ? new Date(parsed.dueDate)
        : defaultDueDate(booking.startDate);
    } else {
      // INSTALLMENTS or CONSOLIDATED_DUE
      const allInsts = await tx
        .select()
        .from(installments)
        .where(eq(installments.bookingId, booking.id))
        .orderBy(asc(installments.seq));

      let targetInsts = allInsts.filter(
        (i) => i.status !== "PAID" && i.status !== "CANCELLED",
      );

      if (parsed.mode === "INSTALLMENTS") {
        if (!parsed.installmentIds || parsed.installmentIds.length === 0) {
          throw new ValidationError("Select at least one unpaid installment.");
        }
        const wanted = new Set(parsed.installmentIds);
        targetInsts = targetInsts.filter((i) => wanted.has(i.id));
        if (targetInsts.length === 0) {
          throw new ValidationError("Selected installments are already paid or invalid.");
        }
      } else {
        // CONSOLIDATED_DUE: prefer overdue/currently due installments; fallback to next unpaid
        const currentlyDue = targetInsts.filter(
          (i) =>
            i.status === "OVERDUE" ||
            i.status === "PARTIAL" ||
            new Date(i.dueDate).getTime() <= now.getTime(),
        );
        if (currentlyDue.length > 0) {
          targetInsts = currentlyDue;
        } else if (targetInsts.length > 0) {
          targetInsts = [targetInsts[0]!];
        }
      }

      // Also check if down payment balance is still owed when consolidating
      const dpPaisa = parseDecimal(booking.downPayment || "0");
      const paidTotalPaisa = parseDecimal(booking.paidTotal || "0");
      const dpRemainingPaisa =
        parsed.mode === "CONSOLIDATED_DUE" && dpPaisa > paidTotalPaisa
          ? dpPaisa - paidTotalPaisa
          : 0n;

      if (targetInsts.length === 0 && dpRemainingPaisa <= 0n) {
        throw new ValidationError("No pending payments found for this booking.");
      }

      linkedInstIds = targetInsts.map((i) => i.id);

      for (const inst of targetInsts) {
        const amt = parseDecimal(inst.amount || "0");
        const paid = parseDecimal(inst.paidAmount || "0");
        const rem = amt > paid ? amt - paid : 0n;
        principalPaisa += amt;
        paidBeforePaisa += paid;
        amountDuePaisa += rem;

        if (parsed.includeSurcharge) {
          const sur = calculateInstallmentSurcharge(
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
          const surNet = parseDecimal(sur.netDuePkr);
          surchargePaisa += surNet;
          amountDuePaisa += surNet;
        }
      }

      if (dpRemainingPaisa > 0n) {
        principalPaisa += dpPaisa;
        paidBeforePaisa += paidTotalPaisa;
        amountDuePaisa += dpRemainingPaisa;
      }

      if (amountDuePaisa <= 0n) {
        throw new ValidationError(
          "Calculated invoice amount due must be greater than 0.",
        );
      }

      if (targetInsts.length === 1 && dpRemainingPaisa === 0n) {
        const single = targetInsts[0]!;
        title = installmentLabel(single);
        if (single.type === "BALLOON") category = "BALLOON";
        else if (single.type === "POSSESSION") category = "POSSESSION";
        else if (single.type === "POST_POSSESSION") category = "POST_POSSESSION";
        else category = "INSTALLMENT";
        resolvedDueDate = parsed.dueDate
          ? new Date(parsed.dueDate)
          : defaultDueDate(single.dueDate);
      } else {
        category = "CONSOLIDATED";
        const parts: string[] = [];
        if (dpRemainingPaisa > 0n) parts.push("Down Payment Balance");
        if (targetInsts.length > 0) {
          const labels = targetInsts.slice(0, 3).map((i) => installmentLabel(i));
          const extra = targetInsts.length > 3 ? ` +${targetInsts.length - 3} more` : "";
          parts.push(`${labels.join(", ")}${extra}`);
        }
        title = parts.join(" + ");
        const earliestDue = targetInsts[0]?.dueDate ?? null;
        resolvedDueDate = parsed.dueDate
          ? new Date(parsed.dueDate)
          : defaultDueDate(earliestDue);
      }
    }

    if (Number.isNaN(resolvedDueDate.getTime())) {
      throw new ValidationError("Invalid due date provided.");
    }

    const invoiceNo = await allocateInvoiceNumber(tx, now);
    const initialStatus =
      resolvedDueDate.getTime() < now.getTime()
        ? "OVERDUE"
        : paidBeforePaisa > 0n
          ? "PARTIAL"
          : "UNPAID";

    const [inserted] = await tx
      .insert(invoices)
      .values({
        invoiceNo,
        clientId: booking.clientId,
        unitId: booking.unitId,
        bookingId: booking.id,
        category,
        title,
        installmentIds: linkedInstIds,
        principalAmount: formatDecimal(principalPaisa),
        surchargeAmount: formatDecimal(surchargePaisa),
        paidBeforeIssue: formatDecimal(paidBeforePaisa),
        amountDue: formatDecimal(amountDuePaisa),
        issueDate: now,
        dueDate: resolvedDueDate,
        status: initialStatus,
        notes: parsed.notes?.trim() || null,
        signatoryId: parsed.signatoryId || null,
        createdBy: session.user.id,
      })
      .returning();

    if (!inserted) throw new Error("Failed to create invoice");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "invoice",
      entityId: inserted.id,
      action: "INVOICE_CREATE",
      before: null,
      after: {
        invoiceNo: inserted.invoiceNo,
        bookingId: booking.id,
        category,
        title,
        amountDue: inserted.amountDue,
        dueDate: inserted.dueDate.toISOString(),
      },
    });

    return inserted;
  });

  revalidatePath("/billing");
  if (created.bookingId) {
    revalidatePath(`/bookings/${created.bookingId}`);
  }
  if (created.reservationId) {
    revalidatePath(`/reservations/${created.reservationId}`);
  }
  revalidatePath("/installments");
  revalidatePath("/reports/client-ledger");

  return created;
}

export async function cancelInvoice(input: CancelInvoiceInput) {
  const session = await requireSession();
  assertCan(session.user.role, "invoices.cancel");

  const parsed = parseInput(cancelInvoiceSchema, input);

  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(invoices)
      .where(eq(invoices.id, parsed.invoiceId))
      .limit(1);

    if (!existing) throw new NotFoundError("Invoice not found");
    if (existing.status === "CANCELLED") {
      throw new ValidationError("Invoice is already cancelled.");
    }
    if (existing.status === "PAID") {
      throw new ValidationError("Cannot cancel an invoice that is already paid.");
    }

    const now = new Date();
    const [row] = await tx
      .update(invoices)
      .set({
        status: "CANCELLED",
        cancelledAt: now,
        cancelledReason: parsed.reason.trim(),
        cancelledBy: session.user.id,
        updatedAt: now,
      })
      .where(
        and(
          eq(invoices.id, parsed.invoiceId),
          inArray(invoices.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
        ),
      )
      .returning();

    if (!row) throw new ValidationError("Invoice status changed concurrently.");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "invoice",
      entityId: row.id,
      action: "INVOICE_CANCEL",
      before: { status: existing.status },
      after: { status: "CANCELLED", reason: parsed.reason.trim() },
    });

    return row;
  });

  revalidatePath("/billing");
  if (updated.bookingId) {
    revalidatePath(`/bookings/${updated.bookingId}`);
  }
  return updated;
}
