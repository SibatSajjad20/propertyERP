import { and, desc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { blocks, categories, floors } from "@/db/schema/property";
import { units } from "@/db/schema/units";
import {
  bookings,
  clients,
  payments,
  reservationPayments,
  reservations,
  sales,
} from "@/db/schema/sales";
import { createSignedPaymentProofUrls } from "@/features/documents/payment-proof-urls";
import { formatDecimal, parseDecimal } from "@/lib/money";
import { resolvePresetDates, type ReportFilters } from "./schema";

export type PaymentProofSource = "BOOKING_PAYMENT" | "RESERVATION_TOKEN" | "DIRECT_SALE";

export interface PaymentProofReportRow {
  id: string;
  source: PaymentProofSource;
  sourceLabel: string;
  receiptNo: string;
  unitCode: string;
  unitId: string;
  floorName: string;
  blockName: string;
  categoryName: string;
  clientName: string;
  clientCnic: string;
  amountPkr: string;
  method: string;
  chequeNo: string | null;
  bank: string | null;
  paidAt: string;
  proofPath: string | null;
  proofMimeType: string | null;
  proofUploadedAt: string | null;
  signedUrl: string | null;
  linkHref: string;
}

export interface PaymentProofsReportData {
  rows: PaymentProofReportRow[];
  stats: {
    totalCount: number;
    uploadedCount: number;
    missingCount: number;
    totalAmountPkr: string;
  };
}

export async function getPaymentProofsReport(
  filters: ReportFilters,
): Promise<PaymentProofsReportData> {
  const { startDate, endDate } = resolvePresetDates(
    filters.preset,
    filters.startDate,
    filters.endDate,
  );

  const unitConds = [];
  if (filters.floorId && filters.floorId !== "ALL") {
    unitConds.push(eq(units.floorId, filters.floorId));
  }
  if (filters.blockId && filters.blockId !== "ALL") {
    unitConds.push(eq(floors.blockId, filters.blockId));
  }
  if (filters.categoryId && filters.categoryId !== "ALL") {
    unitConds.push(eq(units.categoryId, filters.categoryId));
  }

  const [bookingPayRows, resPayRows, directSaleRows] = await Promise.all([
    db
      .select({
        id: payments.id,
        bookingId: bookings.id,
        receiptNo: payments.receiptNo,
        category: payments.category,
        amount: payments.amount,
        method: payments.method,
        chequeNo: payments.chequeNo,
        bank: payments.bank,
        paidAt: payments.paidAt,
        proofPath: payments.proofPath,
        proofMimeType: payments.proofMimeType,
        proofUploadedAt: payments.proofUploadedAt,
        unitCode: units.unitCode,
        unitId: units.id,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
      })
      .from(payments)
      .innerJoin(bookings, eq(payments.bookingId, bookings.id))
      .innerJoin(units, eq(bookings.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(bookings.clientId, clients.id))
      .where(
        and(
          eq(payments.isVoided, false),
          or(
            and(gte(payments.paidAt, startDate), lte(payments.paidAt, endDate)),
            and(
              gte(payments.proofUploadedAt, startDate),
              lte(payments.proofUploadedAt, endDate),
            ),
          ),
          ...unitConds,
        ),
      )
      .orderBy(desc(payments.paidAt)),

    db
      .select({
        id: reservationPayments.id,
        reservationId: reservations.id,
        receiptNo: reservationPayments.receiptNo,
        paymentType: reservationPayments.paymentType,
        amount: reservationPayments.amount,
        method: reservationPayments.method,
        chequeNo: reservationPayments.chequeNo,
        bank: reservationPayments.bank,
        paidAt: reservationPayments.paidAt,
        proofPath: reservationPayments.proofPath,
        proofMimeType: reservationPayments.proofMimeType,
        proofUploadedAt: reservationPayments.proofUploadedAt,
        unitCode: units.unitCode,
        unitId: units.id,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
      })
      .from(reservationPayments)
      .innerJoin(reservations, eq(reservationPayments.reservationId, reservations.id))
      .innerJoin(units, eq(reservations.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(reservations.clientId, clients.id))
      .where(
        and(
          eq(reservationPayments.isVoided, false),
          or(
            and(
              gte(reservationPayments.paidAt, startDate),
              lte(reservationPayments.paidAt, endDate),
            ),
            and(
              gte(reservationPayments.proofUploadedAt, startDate),
              lte(reservationPayments.proofUploadedAt, endDate),
            ),
          ),
          ...unitConds,
        ),
      )
      .orderBy(desc(reservationPayments.paidAt)),

    db
      .select({
        id: sales.id,
        receiptNo: sales.applicationFormNo,
        amount: sales.salePrice,
        method: sales.paymentMethod,
        chequeNo: sales.chequeNo,
        bank: sales.bank,
        paidAt: sales.soldAt,
        proofPath: sales.proofPath,
        proofMimeType: sales.proofMimeType,
        proofUploadedAt: sales.proofUploadedAt,
        unitCode: units.unitCode,
        unitId: units.id,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
      })
      .from(sales)
      .innerJoin(units, eq(sales.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(sales.clientId, clients.id))
      .where(
        and(
          eq(sales.status, "ACTIVE"),
          isNull(sales.bookingId),
          or(
            and(gte(sales.soldAt, startDate), lte(sales.soldAt, endDate)),
            and(
              gte(sales.proofUploadedAt, startDate),
              lte(sales.proofUploadedAt, endDate),
            ),
          ),
          ...unitConds,
        ),
      )
      .orderBy(desc(sales.soldAt)),
  ]);

  const rawRows: Array<Omit<PaymentProofReportRow, "signedUrl">> = [
    ...bookingPayRows.map((r) => ({
      id: `pay-${r.id}`,
      source: "BOOKING_PAYMENT" as const,
      sourceLabel: r.category.replace(/_/g, " "),
      receiptNo: r.receiptNo,
      unitCode: r.unitCode,
      unitId: r.unitId,
      floorName: r.floorName,
      blockName: r.blockName,
      categoryName: r.categoryName,
      clientName: r.clientName,
      clientCnic: r.clientCnic,
      amountPkr: r.amount,
      method: r.method,
      chequeNo: r.chequeNo,
      bank: r.bank,
      paidAt: r.paidAt.toISOString(),
      proofPath: r.proofPath,
      proofMimeType: r.proofMimeType,
      proofUploadedAt: r.proofUploadedAt ? r.proofUploadedAt.toISOString() : null,
      linkHref: `/bookings/${r.bookingId}`,
    })),
    ...resPayRows.map((r) => ({
      id: `res-${r.id}`,
      source: "RESERVATION_TOKEN" as const,
      sourceLabel:
        r.paymentType === "DOWN_PAYMENT" ? "PARTIAL DOWN PAYMENT" : "RESERVATION TOKEN",
      receiptNo: r.receiptNo,
      unitCode: r.unitCode,
      unitId: r.unitId,
      floorName: r.floorName,
      blockName: r.blockName,
      categoryName: r.categoryName,
      clientName: r.clientName,
      clientCnic: r.clientCnic,
      amountPkr: r.amount,
      method: r.method,
      chequeNo: r.chequeNo,
      bank: r.bank,
      paidAt: r.paidAt.toISOString(),
      proofPath: r.proofPath,
      proofMimeType: r.proofMimeType,
      proofUploadedAt: r.proofUploadedAt ? r.proofUploadedAt.toISOString() : null,
      linkHref: `/reservations/${r.reservationId}`,
    })),
    ...directSaleRows.map((r) => ({
      id: `sale-${r.id}`,
      source: "DIRECT_SALE" as const,
      sourceLabel: "DIRECT SALE",
      receiptNo: r.receiptNo,
      unitCode: r.unitCode,
      unitId: r.unitId,
      floorName: r.floorName,
      blockName: r.blockName,
      categoryName: r.categoryName,
      clientName: r.clientName,
      clientCnic: r.clientCnic,
      amountPkr: r.amount,
      method: r.method ?? "CASH",
      chequeNo: r.chequeNo,
      bank: r.bank,
      paidAt: r.paidAt.toISOString(),
      proofPath: r.proofPath,
      proofMimeType: r.proofMimeType,
      proofUploadedAt: r.proofUploadedAt ? r.proofUploadedAt.toISOString() : null,
      linkHref: `/sold/${r.id}`,
    })),
  ];

  // Apply search & proof status filters
  const q = filters.q?.trim().toLowerCase() ?? "";
  const statusFilter = filters.status || "ALL";

  const filtered = rawRows.filter((row) => {
    if (statusFilter === "UPLOADED" && !row.proofPath) return false;
    if (statusFilter === "MISSING" && row.proofPath) return false;
    if (q) {
      const hay = [
        row.receiptNo,
        row.unitCode,
        row.clientName,
        row.clientCnic,
        row.chequeNo ?? "",
        row.bank ?? "",
        row.sourceLabel,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Sort by payment date (or upload date) descending
  filtered.sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());

  // Batch sign proof URLs
  const signedMap = await createSignedPaymentProofUrls(filtered.map((r) => r.proofPath));

  const rows: PaymentProofReportRow[] = filtered.map((r) => ({
    ...r,
    signedUrl: r.proofPath ? (signedMap.get(r.proofPath) ?? null) : null,
  }));

  let uploadedCount = 0;
  let totalAmountPaisa = 0n;
  for (const r of rows) {
    if (r.proofPath) uploadedCount += 1;
    totalAmountPaisa += parseDecimal(r.amountPkr);
  }

  return {
    rows,
    stats: {
      totalCount: rows.length,
      uploadedCount,
      missingCount: rows.length - uploadedCount,
      totalAmountPkr: formatDecimal(totalAmountPaisa),
    },
  };
}
