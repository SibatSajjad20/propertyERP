import "server-only";

import { desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  bookings,
  categories,
  clients,
  floors,
  installments,
  invoices,
  payments,
  reservationPayments,
  reservations,
  sales,
  units,
  user,
} from "@/db/schema";
import { formatUnitDisplayCode } from "@/lib/area";
import {
  resolveInvoiceStamp,
  resolveReceiptStamp,
  type VoucherStamp,
} from "./stamp-status";

export type ReceiptSource = "payment" | "token" | "down-payment" | "sale";

export interface BillingReceiptListItem {
  id: string;
  source: ReceiptSource;
  sourceId: string;
  receiptNo: string;
  paidAt: string;
  amountPkr: string;
  paymentTypeLabel: string;
  method: string;
  bank: string | null;
  reference: string | null;
  clientId: string;
  clientName: string;
  clientCnic: string;
  clientPhone: string;
  unitCode: string;
  floorName: string;
  categoryName: string;
  bookingId: string | null;
  bookingNo: string | null;
  stamp: VoucherStamp;
  isVoided: boolean;
}

export interface BillingInvoiceListItem {
  id: string;
  invoiceNo: string;
  category: string;
  title: string;
  amountDuePkr: string;
  principalPkr: string;
  surchargePkr: string;
  paidBeforePkr: string;
  issueDate: string;
  dueDate: string;
  dbStatus: string;
  stamp: VoucherStamp;
  clientId: string;
  clientName: string;
  clientCnic: string;
  clientPhone: string;
  unitCode: string;
  floorName: string;
  categoryName: string;
  bookingId: string | null;
  bookingNo: string | null;
  notes: string | null;
  createdByName: string | null;
}

export async function listBillingReceipts(): Promise<BillingReceiptListItem[]> {
  const [paymentRows, instRows, tokenRows, directSaleRows] = await Promise.all([
    db
      .select({
        id: payments.id,
        receiptNo: payments.receiptNo,
        bookingId: payments.bookingId,
        category: payments.category,
        amount: payments.amount,
        method: payments.method,
        bank: payments.bank,
        chequeNo: payments.chequeNo,
        reference: payments.reference,
        paidAt: payments.paidAt,
        isVoided: payments.isVoided,
        bookingNo: bookings.bookingNo,
        bookingStatus: bookings.status,
        downPayment: bookings.downPayment,
        paidTotal: bookings.paidTotal,
        clientId: clients.id,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        unitCode: units.unitCode,
        floorName: floors.name,
        categoryName: categories.name,
      })
      .from(payments)
      .innerJoin(bookings, eq(payments.bookingId, bookings.id))
      .innerJoin(clients, eq(bookings.clientId, clients.id))
      .innerJoin(units, eq(bookings.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .leftJoin(categories, eq(units.categoryId, categories.id))
      .orderBy(desc(payments.paidAt))
      .limit(400),

    db
      .select({
        bookingId: installments.bookingId,
        seq: installments.seq,
        type: installments.type,
        label: installments.label,
        status: installments.status,
        receiptNos: installments.receiptNos,
      })
      .from(installments),

    db
      .select({
        id: reservationPayments.id,
        reservationId: reservationPayments.reservationId,
        receiptNo: reservationPayments.receiptNo,
        amount: reservationPayments.amount,
        method: reservationPayments.method,
        bank: reservationPayments.bank,
        chequeNo: reservationPayments.chequeNo,
        reference: reservationPayments.reference,
        paidAt: reservationPayments.paidAt,
        isVoided: reservationPayments.isVoided,
        resStatus: reservations.status,
        clientId: clients.id,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        unitCode: units.unitCode,
        floorName: floors.name,
        categoryName: categories.name,
      })
      .from(reservationPayments)
      .innerJoin(reservations, eq(reservationPayments.reservationId, reservations.id))
      .innerJoin(clients, eq(reservations.clientId, clients.id))
      .innerJoin(units, eq(reservations.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .leftJoin(categories, eq(units.categoryId, categories.id))
      .orderBy(desc(reservationPayments.paidAt))
      .limit(200),

    db
      .select({
        id: sales.id,
        applicationFormNo: sales.applicationFormNo,
        salePrice: sales.salePrice,
        soldAt: sales.soldAt,
        paymentMethod: sales.paymentMethod,
        bank: sales.bank,
        chequeNo: sales.chequeNo,
        reference: sales.reference,
        status: sales.status,
        clientId: clients.id,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        unitCode: units.unitCode,
        floorName: floors.name,
        categoryName: categories.name,
      })
      .from(sales)
      .innerJoin(clients, eq(sales.clientId, clients.id))
      .innerJoin(units, eq(sales.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .leftJoin(categories, eq(units.categoryId, categories.id))
      .where(isNull(sales.bookingId))
      .orderBy(desc(sales.soldAt))
      .limit(150),
  ]);

  // Index installments by receiptNo for O(1) lookup
  const instByReceipt = new Map<
    string,
    Array<{ seq: number; type: string; label: string | null; status: string }>
  >();
  for (const inst of instRows) {
    if (!inst.receiptNos) continue;
    for (const r of inst.receiptNos.split(",")) {
      const code = r.trim();
      if (!code) continue;
      const list = instByReceipt.get(code) ?? [];
      list.push(inst);
      instByReceipt.set(code, list);
    }
  }

  const items: BillingReceiptListItem[] = [];

  for (const p of paymentRows) {
    const matched = instByReceipt.get(p.receiptNo) ?? [];
    let label = "";
    if (matched.length > 0) {
      label = matched
        .map((m) =>
          m.label
            ? m.label
            : m.type === "BALLOON"
              ? `Balloon #${m.seq}`
              : m.type === "POSSESSION"
                ? "Possession"
                : m.type === "POST_POSSESSION"
                  ? "Post-Possession"
                  : `Installment #${m.seq}`,
        )
        .join(", ");
    } else if (p.category === "DOWN_PAYMENT") {
      label = "Down Payment";
    } else if (p.category === "SURCHARGE") {
      label = "Late Surcharge";
    } else {
      label = p.category.replaceAll("_", " ");
    }

    const stamp = resolveReceiptStamp({
      source: p.category === "DOWN_PAYMENT" ? "down-payment" : "payment",
      isVoided: p.isVoided,
      isCancelledOrReversed:
        p.bookingStatus === "CANCELLED" || p.bookingStatus === "RETURNED",
      requiredAmount: p.category === "DOWN_PAYMENT" ? p.downPayment : undefined,
      settledAmount: p.category === "DOWN_PAYMENT" ? p.paidTotal : undefined,
      allocatedInstallmentStatuses: matched.map((m) => m.status),
    });

    items.push({
      id: `payment-${p.id}`,
      source: "payment",
      sourceId: p.id,
      receiptNo: p.receiptNo,
      paidAt: p.paidAt.toISOString(),
      amountPkr: p.amount,
      paymentTypeLabel: label,
      method: p.method,
      bank: p.bank,
      reference: p.chequeNo || p.reference,
      clientId: p.clientId,
      clientName: p.clientName,
      clientCnic: p.clientCnic,
      clientPhone: p.clientPhone,
      unitCode: formatUnitDisplayCode(p.unitCode, p.categoryName || ""),
      floorName: p.floorName,
      categoryName: p.categoryName || "Unit",
      bookingId: p.bookingId,
      bookingNo: p.bookingNo,
      stamp,
      isVoided: p.isVoided,
    });
  }

  for (const r of tokenRows) {
    items.push({
      id: `token-${r.id}`,
      source: "token",
      sourceId: r.id,
      receiptNo: r.receiptNo,
      paidAt: r.paidAt.toISOString(),
      amountPkr: r.amount,
      paymentTypeLabel: "Token Payment",
      method: r.method,
      bank: r.bank,
      reference: r.chequeNo || r.reference,
      clientId: r.clientId,
      clientName: r.clientName,
      clientCnic: r.clientCnic,
      clientPhone: r.clientPhone,
      unitCode: formatUnitDisplayCode(r.unitCode, r.categoryName || ""),
      floorName: r.floorName,
      categoryName: r.categoryName || "Unit",
      bookingId: null,
      bookingNo: `HOLD-${r.unitCode}`,
      stamp: resolveReceiptStamp({
        source: "token",
        isVoided: r.isVoided,
        isCancelledOrReversed: r.resStatus === "CANCELLED",
      }),
      isVoided: r.isVoided || r.resStatus === "CANCELLED",
    });
  }

  for (const s of directSaleRows) {
    items.push({
      id: `sale-${s.id}`,
      source: "sale",
      sourceId: s.id,
      receiptNo: s.applicationFormNo,
      paidAt: s.soldAt.toISOString(),
      amountPkr: s.salePrice,
      paymentTypeLabel: "Direct Sale (Full Payment)",
      method: s.paymentMethod || "CASH",
      bank: s.bank,
      reference: s.chequeNo || s.reference,
      clientId: s.clientId,
      clientName: s.clientName,
      clientCnic: s.clientCnic,
      clientPhone: s.clientPhone,
      unitCode: formatUnitDisplayCode(s.unitCode, s.categoryName || ""),
      floorName: s.floorName,
      categoryName: s.categoryName || "Unit",
      bookingId: null,
      bookingNo: s.applicationFormNo,
      stamp: resolveReceiptStamp({
        source: "sale",
        isCancelledOrReversed: s.status === "BOUGHT_BACK" || s.status === "CORRECTED",
      }),
      isVoided: s.status === "BOUGHT_BACK" || s.status === "CORRECTED",
    });
  }

  items.sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());
  return items;
}

export async function listBillingInvoices(): Promise<BillingInvoiceListItem[]> {
  const rows = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      category: invoices.category,
      title: invoices.title,
      amountDue: invoices.amountDue,
      principalAmount: invoices.principalAmount,
      surchargeAmount: invoices.surchargeAmount,
      paidBeforeIssue: invoices.paidBeforeIssue,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      status: invoices.status,
      notes: invoices.notes,
      clientId: clients.id,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      unitCode: units.unitCode,
      floorName: floors.name,
      categoryName: categories.name,
      bookingId: invoices.bookingId,
      bookingNo: bookings.bookingNo,
      createdByName: user.name,
    })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .innerJoin(units, eq(invoices.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .leftJoin(bookings, eq(invoices.bookingId, bookings.id))
    .leftJoin(user, eq(invoices.createdBy, user.id))
    .orderBy(desc(invoices.issueDate))
    .limit(400);

  return rows.map((row) => ({
    id: row.id,
    invoiceNo: row.invoiceNo,
    category: row.category,
    title: row.title,
    amountDuePkr: row.amountDue,
    principalPkr: row.principalAmount,
    surchargePkr: row.surchargeAmount,
    paidBeforePkr: row.paidBeforeIssue,
    issueDate: row.issueDate.toISOString(),
    dueDate: row.dueDate.toISOString(),
    dbStatus: row.status,
    stamp: resolveInvoiceStamp({
      status: row.status,
      dueDate: row.dueDate,
      amountDue: row.amountDue,
      paidAmount: row.paidBeforeIssue,
    }),
    clientId: row.clientId,
    clientName: row.clientName,
    clientCnic: row.clientCnic,
    clientPhone: row.clientPhone,
    unitCode: formatUnitDisplayCode(row.unitCode, row.categoryName || ""),
    floorName: row.floorName,
    categoryName: row.categoryName || "Unit",
    bookingId: row.bookingId,
    bookingNo: row.bookingNo,
    notes: row.notes,
    createdByName: row.createdByName,
  }));
}

export async function getBookingInvoices(
  bookingId: string,
): Promise<BillingInvoiceListItem[]> {
  const rows = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      category: invoices.category,
      title: invoices.title,
      amountDue: invoices.amountDue,
      principalAmount: invoices.principalAmount,
      surchargeAmount: invoices.surchargeAmount,
      paidBeforeIssue: invoices.paidBeforeIssue,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      status: invoices.status,
      notes: invoices.notes,
      clientId: clients.id,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      unitCode: units.unitCode,
      floorName: floors.name,
      categoryName: categories.name,
      bookingId: invoices.bookingId,
      bookingNo: bookings.bookingNo,
      createdByName: user.name,
    })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .innerJoin(units, eq(invoices.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .leftJoin(bookings, eq(invoices.bookingId, bookings.id))
    .leftJoin(user, eq(invoices.createdBy, user.id))
    .where(eq(invoices.bookingId, bookingId))
    .orderBy(desc(invoices.issueDate));

  return rows.map((row) => ({
    id: row.id,
    invoiceNo: row.invoiceNo,
    category: row.category,
    title: row.title,
    amountDuePkr: row.amountDue,
    principalPkr: row.principalAmount,
    surchargePkr: row.surchargeAmount,
    paidBeforePkr: row.paidBeforeIssue,
    issueDate: row.issueDate.toISOString(),
    dueDate: row.dueDate.toISOString(),
    dbStatus: row.status,
    stamp: resolveInvoiceStamp({
      status: row.status,
      dueDate: row.dueDate,
      amountDue: row.amountDue,
      paidAmount: row.paidBeforeIssue,
    }),
    clientId: row.clientId,
    clientName: row.clientName,
    clientCnic: row.clientCnic,
    clientPhone: row.clientPhone,
    unitCode: formatUnitDisplayCode(row.unitCode, row.categoryName || ""),
    floorName: row.floorName,
    categoryName: row.categoryName || "Unit",
    bookingId: row.bookingId,
    bookingNo: row.bookingNo,
    notes: row.notes,
    createdByName: row.createdByName,
  }));
}
