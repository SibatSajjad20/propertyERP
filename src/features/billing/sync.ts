import { and, eq, inArray } from "drizzle-orm";
import type { db } from "@/db";
import { bookings, installments, invoices, reservations } from "@/db/schema/sales";
import { parseDecimal } from "@/lib/money";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Re-evaluates all open invoices linked to a booking inside an active transaction
 * whenever payments are recorded, edited, voided, or the booking is cancelled/returned.
 */
export async function syncBookingInvoicesInTx(tx: Tx, bookingId: string) {
  const openInvoices = await tx
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.bookingId, bookingId),
        inArray(invoices.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
      ),
    );

  if (openInvoices.length === 0) return;

  const [booking] = await tx
    .select({
      id: bookings.id,
      status: bookings.status,
      downPayment: bookings.downPayment,
      paidTotal: bookings.paidTotal,
      netPrice: bookings.netPrice,
    })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);

  if (!booking) return;

  const now = new Date();

  if (booking.status === "CANCELLED" || booking.status === "RETURNED") {
    await tx
      .update(invoices)
      .set({
        status: "CANCELLED",
        cancelledAt: now,
        cancelledReason: `Booking ${booking.status.toLowerCase()}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(invoices.bookingId, bookingId),
          inArray(invoices.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
        ),
      );
    return;
  }

  const bookingInsts = await tx
    .select({
      id: installments.id,
      amount: installments.amount,
      paidAmount: installments.paidAmount,
      status: installments.status,
    })
    .from(installments)
    .where(eq(installments.bookingId, bookingId));

  const instMap = new Map(bookingInsts.map((i) => [i.id, i]));
  const paidTotalPaisa = parseDecimal(booking.paidTotal || "0");
  const downPaymentPaisa = parseDecimal(booking.downPayment || "0");

  for (const inv of openInvoices) {
    let nextStatus: "UNPAID" | "PARTIAL" | "PAID" | "OVERDUE" = inv.status as
      "UNPAID" | "PARTIAL" | "PAID" | "OVERDUE";

    const isPastDue = new Date(inv.dueDate).getTime() < now.getTime();

    if (booking.status === "COMPLETED") {
      nextStatus = "PAID";
    } else if (inv.category === "DOWN_PAYMENT") {
      if (paidTotalPaisa >= downPaymentPaisa) {
        nextStatus = "PAID";
      } else if (paidTotalPaisa > 0n) {
        nextStatus = isPastDue ? "OVERDUE" : "PARTIAL";
      } else {
        nextStatus = isPastDue ? "OVERDUE" : "UNPAID";
      }
    } else if (Array.isArray(inv.installmentIds) && inv.installmentIds.length > 0) {
      const linked = inv.installmentIds
        .map((id) => instMap.get(id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      const live = linked.filter((i) => i.status !== "CANCELLED");

      if (live.length === 0) {
        await tx
          .update(invoices)
          .set({
            status: "CANCELLED",
            cancelledAt: now,
            cancelledReason: "Linked installments were rescheduled or cancelled",
            updatedAt: now,
          })
          .where(eq(invoices.id, inv.id));
        continue;
      }

      const principalSettled = (i: (typeof live)[number]) =>
        i.status === "PAID" ||
        parseDecimal(i.paidAmount || "0") >= parseDecimal(i.amount || "0");
      const allPaid = live.every(principalSettled);
      const anyPaid = live.some(
        (i) => principalSettled(i) || parseDecimal(i.paidAmount || "0") > 0n,
      );
      if (allPaid) {
        nextStatus = "PAID";
      } else if (anyPaid) {
        nextStatus = isPastDue ? "OVERDUE" : "PARTIAL";
      } else {
        nextStatus = isPastDue ? "OVERDUE" : "UNPAID";
      }
    } else if (inv.category === "CONSOLIDATED") {
      const netPaisa = parseDecimal(booking.netPrice || "0");
      if (paidTotalPaisa >= netPaisa) {
        nextStatus = "PAID";
      } else if (paidTotalPaisa > parseDecimal(inv.paidBeforeIssue || "0")) {
        nextStatus = isPastDue ? "OVERDUE" : "PARTIAL";
      } else {
        nextStatus = isPastDue ? "OVERDUE" : "UNPAID";
      }
    }

    if (nextStatus !== inv.status) {
      await tx
        .update(invoices)
        .set({ status: nextStatus, updatedAt: now })
        .where(eq(invoices.id, inv.id));
    }
  }
}

export async function cancelReservationInvoicesInTx(
  tx: Tx,
  reservationId: string,
  reason: string,
) {
  const now = new Date();
  await tx
    .update(invoices)
    .set({
      status: "CANCELLED",
      cancelledAt: now,
      cancelledReason: reason,
      updatedAt: now,
    })
    .where(
      and(
        eq(invoices.reservationId, reservationId),
        inArray(invoices.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
      ),
    );
}

export async function syncReservationInvoicesInTx(tx: Tx, reservationId: string) {
  const openInvoices = await tx
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.reservationId, reservationId),
        inArray(invoices.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
      ),
    );
  if (openInvoices.length === 0) return;

  const [res] = await tx
    .select({
      status: reservations.status,
      tokenAmount: reservations.tokenAmount,
      targetDownPayment: reservations.targetDownPayment,
    })
    .from(reservations)
    .where(eq(reservations.id, reservationId))
    .limit(1);
  if (!res) return;

  const now = new Date();
  if (res.status === "CANCELLED" || res.status === "EXPIRED") {
    await cancelReservationInvoicesInTx(
      tx,
      reservationId,
      `Reservation ${res.status.toLowerCase()}`,
    );
    return;
  }

  const collectedPaisa = parseDecimal(res.tokenAmount || "0");
  const targetPaisa = parseDecimal(res.targetDownPayment || "0");

  for (const inv of openInvoices) {
    const isPastDue = new Date(inv.dueDate).getTime() < now.getTime();
    let nextStatus: "UNPAID" | "PARTIAL" | "PAID" | "OVERDUE" = inv.status as
      "UNPAID" | "PARTIAL" | "PAID" | "OVERDUE";

    if (
      res.status === "CONVERTED" ||
      (targetPaisa > 0n && collectedPaisa >= targetPaisa)
    ) {
      nextStatus = "PAID";
    } else if (collectedPaisa > parseDecimal(inv.paidBeforeIssue || "0")) {
      nextStatus = isPastDue ? "OVERDUE" : "PARTIAL";
    }

    if (nextStatus !== inv.status) {
      await tx
        .update(invoices)
        .set({ status: nextStatus, updatedAt: now })
        .where(eq(invoices.id, inv.id));
    }
  }
}
