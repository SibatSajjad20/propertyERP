import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  agreements,
  bookings,
  documentCounters,
  invoices,
  payments,
  reservationPayments,
  reservations,
} from "@/db/schema/sales";
import { unitTransfers } from "@/db/schema/transfers";

export const DOCUMENT_COUNTER_KEY = "FORM";
export const RECEIPT_COUNTER_KEY = "receipt";
export const PAYMENT_RECEIPT_COUNTER_KEY = "REC";
export const BOOKING_COUNTER_KEY = "BOOKING";
export const TOKEN_COUNTER_KEY = "TOKEN";
export const AGREEMENT_COUNTER_KEY = "AGREEMENT";
export const INVOICE_COUNTER_KEY = "INVOICE";
export const TRANSFER_COUNTER_KEY = "TRANSFER";
export const TRANSFER_AGREEMENT_COUNTER_KEY = "TRFAGR";

export type DocumentNumbers = {
  serialNo: number;
  applicationFormNo: string;
  registrationNo: string;
};

export function splitUnitCode(unitCode: string): {
  floorCode: string;
  unitShort: string;
} {
  const trimmed = unitCode.trim();
  const dash = trimmed.indexOf("-");
  if (dash <= 0 || dash === trimmed.length - 1) {
    return { floorCode: trimmed || "X", unitShort: trimmed || "X" };
  }
  return {
    floorCode: trimmed.slice(0, dash),
    unitShort: trimmed.slice(dash + 1),
  };
}

export function padSerial(serialNo: number): string {
  return String(serialNo).padStart(3, "0");
}

export function formatDocumentNumbers(
  unitCode: string,
  date: Date,
  serialNo: number,
): DocumentNumbers {
  const { floorCode, unitShort } = splitUnitCode(unitCode);
  const yy = String(date.getFullYear()).slice(-2);
  const serial = padSerial(serialNo);
  return {
    serialNo,
    applicationFormNo: `SM-${floorCode}-${unitShort}-${yy}-${serial}`,
    registrationNo: `ASSH-${floorCode}-${unitShort}-${yy}-SM${serial}`,
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Atomically increments a `(key, year)` counter in O(1) via primary-key UPDATE.
 * Only falls back to `computeSeed()` once on cold-start when the `(key, year)` row
 * does not exist yet, eliminating per-transaction MAX() full-table scans.
 */
async function incrementCounter(
  tx: Tx,
  key: string,
  year: number,
  computeSeed?: () => Promise<number>,
): Promise<number> {
  const [updated] = await tx
    .update(documentCounters)
    .set({ lastValue: sql`${documentCounters.lastValue} + 1` })
    .where(and(eq(documentCounters.key, key), eq(documentCounters.year, year)))
    .returning({ lastValue: documentCounters.lastValue });
  if (updated) {
    return updated.lastValue;
  }

  const existingMax = computeSeed ? await computeSeed() : 0;
  const [row] = await tx
    .insert(documentCounters)
    .values({ key, year, lastValue: existingMax + 1 })
    .onConflictDoUpdate({
      target: [documentCounters.key, documentCounters.year],
      set: {
        lastValue: sql`GREATEST(${documentCounters.lastValue}, ${existingMax}) + 1`,
      },
    })
    .returning({ lastValue: documentCounters.lastValue });

  return row?.lastValue ?? existingMax + 1;
}

export async function allocateDocumentNumbers(
  tx: Tx,
  unitCode: string,
  date: Date,
): Promise<DocumentNumbers> {
  const year = date.getFullYear();
  const next = await incrementCounter(tx, DOCUMENT_COUNTER_KEY, year, async () => {
    const [maxRow] = await tx
      .select({
        maxSerial: sql<number>`GREATEST(
          COALESCE((SELECT MAX(serial_no) FROM bookings WHERE EXTRACT(YEAR FROM created_at) = ${year}), 0),
          COALESCE((SELECT MAX(serial_no) FROM sales WHERE EXTRACT(YEAR FROM created_at) = ${year}), 0)
        )::int`,
      })
      .from(sql`(SELECT 1) AS _t`);
    return Number(maxRow?.maxSerial ?? 0);
  });
  return formatDocumentNumbers(unitCode, date, next);
}

export function padReceiptSerial(serialNo: number): string {
  return String(serialNo).padStart(4, "0");
}

export function formatReceiptNo(date: Date, serialNo: number): string {
  const yy = String(date.getFullYear()).slice(-2);
  return `SM-DPR-${yy}-${padReceiptSerial(serialNo)}`;
}

export async function allocateReceiptNumber(tx: Tx, date: Date): Promise<string> {
  const year = date.getFullYear();
  const next = await incrementCounter(tx, RECEIPT_COUNTER_KEY, year);
  return formatReceiptNo(date, next);
}

export async function allocatePaymentReceiptNumber(tx: Tx, date: Date): Promise<string> {
  const year = date.getFullYear();
  const prefix = `SM-REC-${year}-`;
  const next = await incrementCounter(tx, PAYMENT_RECEIPT_COUNTER_KEY, year, async () => {
    const [maxRow] = await tx
      .select({
        maxSeq: sql<number>`COALESCE(MAX(CASE WHEN SUBSTR(${payments.receiptNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${payments.receiptNo}, ${prefix.length + 1})::int ELSE 0 END), 0)::int`,
      })
      .from(payments)
      .where(sql`${payments.receiptNo} LIKE ${prefix + "%"}`);
    return Number(maxRow?.maxSeq ?? 0);
  });
  return `${prefix}${String(next).padStart(4, "0")}`;
}

export async function allocateBookingNumber(tx: Tx, date: Date): Promise<string> {
  const year = date.getFullYear();
  const prefix = `SM-BK-${year}-`;
  const next = await incrementCounter(tx, BOOKING_COUNTER_KEY, year, async () => {
    const [maxRow] = await tx
      .select({
        maxSeq: sql<number>`COALESCE(MAX(CASE WHEN SUBSTR(${bookings.bookingNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${bookings.bookingNo}, ${prefix.length + 1})::int ELSE 0 END), 0)::int`,
      })
      .from(bookings)
      .where(sql`${bookings.bookingNo} LIKE ${prefix + "%"}`);
    return Number(maxRow?.maxSeq ?? 0);
  });
  return `${prefix}${String(next).padStart(4, "0")}`;
}

export async function allocateTokenReceiptNumber(tx: Tx, date: Date): Promise<string> {
  const year = date.getFullYear();
  const prefix = `SM-TOK-${year}-`;
  const next = await incrementCounter(tx, TOKEN_COUNTER_KEY, year, async () => {
    const [maxRow] = await tx
      .select({
        maxSeq: sql<number>`GREATEST(
          COALESCE((SELECT MAX(CASE WHEN SUBSTR(${reservations.tokenReceiptNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${reservations.tokenReceiptNo}, ${prefix.length + 1})::int ELSE 0 END) FROM reservations WHERE ${reservations.tokenReceiptNo} LIKE ${prefix + "%"}), 0),
          COALESCE((SELECT MAX(CASE WHEN SUBSTR(${reservationPayments.receiptNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${reservationPayments.receiptNo}, ${prefix.length + 1})::int ELSE 0 END) FROM reservation_payments WHERE ${reservationPayments.receiptNo} LIKE ${prefix + "%"}), 0)
        )::int`,
      })
      .from(sql`(SELECT 1) AS _t`);
    return Number(maxRow?.maxSeq ?? 0);
  });
  return `${prefix}${String(next).padStart(4, "0")}`;
}

export async function allocateAgreementNumber(tx: Tx, date: Date): Promise<string> {
  const year = date.getFullYear();
  const prefix = `SM-AGR-${year}-`;
  const next = await incrementCounter(tx, AGREEMENT_COUNTER_KEY, year, async () => {
    const [maxRow] = await tx
      .select({
        maxSeq: sql<number>`COALESCE(MAX(CASE WHEN SUBSTR(${agreements.agreementNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${agreements.agreementNo}, ${prefix.length + 1})::int ELSE 0 END), 0)::int`,
      })
      .from(agreements)
      .where(sql`${agreements.agreementNo} LIKE ${prefix + "%"}`);
    return Number(maxRow?.maxSeq ?? 0);
  });
  return `${prefix}${String(next).padStart(4, "0")}`;
}

export async function allocateInvoiceNumber(tx: Tx, date: Date): Promise<string> {
  const year = date.getFullYear();
  const prefix = `SM-INV-${year}-`;
  const next = await incrementCounter(tx, INVOICE_COUNTER_KEY, year, async () => {
    const [maxRow] = await tx
      .select({
        maxSeq: sql<number>`COALESCE(MAX(CASE WHEN SUBSTR(${invoices.invoiceNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${invoices.invoiceNo}, ${prefix.length + 1})::int ELSE 0 END), 0)::int`,
      })
      .from(invoices)
      .where(sql`${invoices.invoiceNo} LIKE ${prefix + "%"}`);
    return Number(maxRow?.maxSeq ?? 0);
  });
  return `${prefix}${String(next).padStart(4, "0")}`;
}

export async function allocateTransferNumber(tx: Tx, date: Date): Promise<string> {
  const year = date.getFullYear();
  const prefix = `SM-TRF-${year}-`;
  const next = await incrementCounter(tx, TRANSFER_COUNTER_KEY, year, async () => {
    const [maxRow] = await tx
      .select({
        maxSeq: sql<number>`COALESCE(MAX(CASE WHEN SUBSTR(${unitTransfers.transferNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${unitTransfers.transferNo}, ${prefix.length + 1})::int ELSE 0 END), 0)::int`,
      })
      .from(unitTransfers)
      .where(sql`${unitTransfers.transferNo} LIKE ${prefix + "%"}`);
    return Number(maxRow?.maxSeq ?? 0);
  });
  return `${prefix}${String(next).padStart(4, "0")}`;
}

export async function allocateTransferAgreementNumber(
  tx: Tx,
  date: Date,
): Promise<string> {
  const year = date.getFullYear();
  const prefix = `SM-TRFAGR-${year}-`;
  const next = await incrementCounter(
    tx,
    TRANSFER_AGREEMENT_COUNTER_KEY,
    year,
    async () => {
      const [maxRow] = await tx
        .select({
          maxSeq: sql<number>`COALESCE(MAX(CASE WHEN SUBSTR(${unitTransfers.agreementNo}, ${prefix.length + 1}) ~ '^[0-9]+$' THEN SUBSTR(${unitTransfers.agreementNo}, ${prefix.length + 1})::int ELSE 0 END), 0)::int`,
        })
        .from(unitTransfers)
        .where(sql`${unitTransfers.agreementNo} LIKE ${prefix + "%"}`);
      return Number(maxRow?.maxSeq ?? 0);
    },
  );
  return `${prefix}${String(next).padStart(4, "0")}`;
}
