import "server-only";

import { renderToBuffer } from "@react-pdf/renderer";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  authorizedSignatories,
  bookings,
  categories,
  clients,
  companySettings,
  floors,
  installments,
  invoices,
  payments,
  receipts,
  reservationPayments,
  reservations,
  sales,
  units,
  user,
} from "@/db/schema";
import { COMPANY_LEGAL_NAME } from "@/features/documents/booking-form-content";
import { allocateReceiptNumber } from "@/features/sales/document-numbers";
import { effectivePricingArea, formatUnitDisplayCode } from "@/lib/area";
import { PRIMARY_BANK_ACCOUNT } from "@/lib/company-banks";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { formatDecimal, parseDecimal } from "@/lib/money";
import { sanitizeDownloadFilename } from "@/lib/http-filename";
import { buildInvoiceLineItems } from "./invoice-breakdown";
import { resolveInvoiceStamp, resolveReceiptStamp } from "./stamp-status";
import {
  VoucherPdfDocument,
  type VoucherCopyMode,
  type VoucherPdfData,
} from "./pdf/voucher-document";

const DEFAULT_ADDRESS =
  "Sardar's Mall, Plot No. 54-C, Iran Road, Near Chandni Chowk, Rawalpindi";

function isUuid(str: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

function formatInstrument(
  method?: string | null,
  chequeNo?: string | null,
  reference?: string | null,
): string {
  const raw = (chequeNo || reference || "").trim();
  if (!raw) return "—";
  const cleaned = raw.replace(/^(cheque|chq|po|pay\s*order|trx|ref)[\s#:]*/i, "");
  if (method === "CHEQUE") return `Cheque #${cleaned || raw}`;
  if (method === "PAY_ORDER") return `Pay Order #${cleaned || raw}`;
  if (method === "BANK_TRANSFER") return `Trx Ref #${cleaned || raw}`;
  return cleaned || raw;
}

function formatMethodWords(method?: string | null): string {
  switch (method) {
    case "CASH":
      return "Cash";
    case "CHEQUE":
      return "Cheque";
    case "BANK_TRANSFER":
      return "Bank Transfer";
    case "PAY_ORDER":
      return "Pay Order";
    default:
      return method ? method.replaceAll("_", " ") : "Cash";
  }
}

function buildReceiptNarration(params: {
  clientName: string;
  paymentTypeLabel: string;
  method?: string | null;
  bank?: string | null;
  instrument?: string | null;
}): string {
  const methodLabel = formatMethodWords(params.method);
  const bankPart = params.bank?.trim() ? ` in ${params.bank.trim()}` : "";
  const instPart =
    params.instrument && params.instrument !== "—" ? `, ${params.instrument}` : "";
  return `Received with thanks from ${params.clientName} (${params.paymentTypeLabel}) via ${methodLabel}${bankPart}${instPart}.`;
}

async function getCompanyAndSignatory(signatoryId?: string | null) {
  const [[settings], activeSignatories] = await Promise.all([
    db.select().from(companySettings).limit(1),
    db
      .select({
        id: authorizedSignatories.id,
        name: authorizedSignatories.name,
        designation: authorizedSignatories.designation,
      })
      .from(authorizedSignatories)
      .where(eq(authorizedSignatories.isActive, true))
      .orderBy(asc(authorizedSignatories.sortOrder), asc(authorizedSignatories.name)),
  ]);

  const signatory =
    (signatoryId ? activeSignatories.find((s) => s.id === signatoryId) : undefined) ??
    activeSignatories[0] ??
    null;

  return {
    company: {
      projectName: "Sardar's Mall",
      legalName: COMPANY_LEGAL_NAME,
      address: DEFAULT_ADDRESS,
      bankName: settings?.bankName || PRIMARY_BANK_ACCOUNT.bankName,
      accountTitle: settings?.accountTitle || PRIMARY_BANK_ACCOUNT.accountTitle,
      iban: settings?.iban || PRIMARY_BANK_ACCOUNT.iban,
    },
    signatory,
  };
}

export async function renderVoucherPdf(
  voucher: VoucherPdfData,
  copyMode: VoucherCopyMode = "dual",
): Promise<Buffer> {
  const enriched = await enrichVoucherJointBuyers(voucher);
  const buffer = await renderToBuffer(VoucherPdfDocument({ data: enriched, copyMode }));
  return Buffer.from(buffer);
}

async function enrichVoucherJointBuyers(
  voucher: VoucherPdfData,
): Promise<VoucherPdfData> {
  const ref = voucher.bookingRef?.trim();
  if (!ref || ref.startsWith("HOLD-")) return voucher;
  try {
    const { listBookingPartiesByBookingNo } = await import("@/features/sales/parties");
    const parties = await listBookingPartiesByBookingNo(ref);
    if (parties.length <= 1) return voucher;
    return {
      ...voucher,
      clientName: parties.map((p) => p.client.fullName).join(" & "),
      clientCnic: parties.map((p) => p.client.cnic).join(" / "),
      jointBuyers: parties.map((p) => ({
        name: p.client.fullName,
        cnic: p.client.cnic,
      })),
    };
  } catch {
    return voucher;
  }
}

/**
 * 1. Individual Payment Receipt (Installments, Down Payment rows, Balloon, Possession, Surcharge)
 */
export async function resolvePaymentReceipt(
  paymentIdOrReceiptNo: string,
): Promise<{ voucher: VoucherPdfData; filename: string; receiptNo: string }> {
  const condition = isUuid(paymentIdOrReceiptNo)
    ? eq(payments.id, paymentIdOrReceiptNo)
    : eq(payments.receiptNo, paymentIdOrReceiptNo);

  const [paymentRow] = await db
    .select({
      id: payments.id,
      receiptNo: payments.receiptNo,
      bookingId: payments.bookingId,
      category: payments.category,
      amount: payments.amount,
      surchargeAmount: payments.surchargeAmount,
      method: payments.method,
      chequeNo: payments.chequeNo,
      bank: payments.bank,
      reference: payments.reference,
      paidAt: payments.paidAt,
      notes: payments.notes,
      isVoided: payments.isVoided,
      voidedReason: payments.voidedReason,
      receivedByName: user.name,
    })
    .from(payments)
    .leftJoin(user, eq(payments.receivedBy, user.id))
    .where(condition)
    .limit(1);

  if (!paymentRow) throw new NotFoundError("Payment receipt not found");

  const [bookingRow] = await db
    .select({
      id: bookings.id,
      bookingNo: bookings.bookingNo,
      applicationFormNo: bookings.applicationFormNo,
      registrationNo: bookings.registrationNo,
      paymentPlan: bookings.plan,
      netPrice: bookings.netPrice,
      downPayment: bookings.downPayment,
      paidTotal: bookings.paidTotal,
      status: bookings.status,
      unitCode: units.unitCode,
      grossAreaSqft: units.grossAreaSqft,
      netAreaSqft: units.netAreaSqft,
      floorName: floors.name,
      categoryName: categories.name,
      clientTitle: clients.title,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      clientEmail: clients.email,
      clientPostalAddress: clients.postalAddress,
      clientHomeAddress: clients.homeAddress,
      clientRelationPrefix: clients.relationPrefix,
      clientRelationName: clients.relationName,
    })
    .from(bookings)
    .innerJoin(units, eq(bookings.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .where(eq(bookings.id, paymentRow.bookingId))
    .limit(1);

  if (!bookingRow) throw new NotFoundError("Associated booking not found");

  const instRows = await db
    .select({
      id: installments.id,
      seq: installments.seq,
      label: installments.label,
      type: installments.type,
      status: installments.status,
      receiptNos: installments.receiptNos,
    })
    .from(installments)
    .where(eq(installments.bookingId, bookingRow.id));

  const matchedInst = instRows.filter((i) => {
    if (!i.receiptNos) return false;
    return i.receiptNos
      .split(",")
      .map((s) => s.trim())
      .includes(paymentRow.receiptNo);
  });

  let paymentTypeLabel = "";
  if (matchedInst.length > 0) {
    paymentTypeLabel = matchedInst
      .map((i) => {
        if (i.label) return i.label;
        if (i.type === "BALLOON") return `Balloon #${i.seq}`;
        if (i.type === "POSSESSION") return "Possession";
        if (i.type === "POST_POSSESSION") return "Post-Possession";
        return `Installment #${i.seq}`;
      })
      .join(", ");
  } else {
    switch (paymentRow.category) {
      case "DOWN_PAYMENT":
        paymentTypeLabel = "Down Payment";
        break;
      case "TOKEN":
        paymentTypeLabel = "Token / Advance";
        break;
      case "SURCHARGE":
        paymentTypeLabel = "Late Surcharge";
        break;
      case "BALLOON":
        paymentTypeLabel = "Balloon Payment";
        break;
      case "POSSESSION":
        paymentTypeLabel = "Possession Payment";
        break;
      case "POST_POSSESSION":
        paymentTypeLabel = "Post-Possession Payment";
        break;
      default:
        paymentTypeLabel = "Installment Payment";
    }
  }

  const stamp = resolveReceiptStamp({
    source: paymentRow.category === "DOWN_PAYMENT" ? "down-payment" : "payment",
    isVoided: paymentRow.isVoided,
    isCancelledOrReversed:
      bookingRow.status === "CANCELLED" || bookingRow.status === "RETURNED",
    requiredAmount:
      paymentRow.category === "DOWN_PAYMENT" ? bookingRow.downPayment : undefined,
    settledAmount:
      paymentRow.category === "DOWN_PAYMENT" ? bookingRow.paidTotal : undefined,
    allocatedInstallmentStatuses: matchedInst.map((i) => i.status),
  });

  const netPaisa = parseDecimal(bookingRow.netPrice || "0");
  const paidPaisa = parseDecimal(bookingRow.paidTotal || "0");
  const remainingPaisa = netPaisa > paidPaisa ? netPaisa - paidPaisa : 0n;
  const instrumentNo = formatInstrument(
    paymentRow.method,
    paymentRow.chequeNo,
    paymentRow.reference,
  );

  const { company, signatory } = await getCompanyAndSignatory();
  const unitDisplay = formatUnitDisplayCode(
    bookingRow.unitCode,
    bookingRow.categoryName || "",
  );
  const area = String(
    effectivePricingArea(bookingRow.grossAreaSqft, bookingRow.netAreaSqft),
  );

  const voucher: VoucherPdfData = {
    kind: "RECEIPT",
    voucherNo: paymentRow.receiptNo,
    issueDate: paymentRow.paidAt,
    paymentTypeLabel,
    amountPkr: paymentRow.amount,
    surchargePkr: paymentRow.surchargeAmount,
    remainingBalancePkr: formatDecimal(remainingPaisa),
    contractTotalPkr: bookingRow.netPrice,
    contractPaidPkr: bookingRow.paidTotal,
    paymentMethod: paymentRow.method,
    bankName: paymentRow.bank,
    instrumentNo,
    bookingRef: bookingRow.bookingNo,
    applicationFormNo: bookingRow.applicationFormNo,
    registrationNo: bookingRow.registrationNo,
    paymentPlan: bookingRow.paymentPlan,
    clientName: bookingRow.clientName,
    clientTitle: bookingRow.clientTitle,
    clientRelationPrefix: bookingRow.clientRelationPrefix,
    clientRelationName: bookingRow.clientRelationName,
    clientCnic: bookingRow.clientCnic,
    clientPhone: bookingRow.clientPhone,
    clientEmail: bookingRow.clientEmail,
    clientAddress:
      bookingRow.clientPostalAddress?.trim() ||
      bookingRow.clientHomeAddress?.trim() ||
      null,
    unitCode: unitDisplay,
    floorName: bookingRow.floorName,
    unitType: bookingRow.categoryName || "Property Unit",
    areaSqft: area,
    stamp,
    narration: buildReceiptNarration({
      clientName: bookingRow.clientName,
      paymentTypeLabel,
      method: paymentRow.method,
      bank: paymentRow.bank,
      instrument: instrumentNo,
    }),
    notes: paymentRow.notes,
    voidReason: paymentRow.isVoided ? paymentRow.voidedReason : null,
    preparedBy: paymentRow.receivedByName,
    signatoryName: signatory?.name,
    signatoryDesignation: signatory?.designation,
    company,
  };

  return {
    voucher,
    receiptNo: paymentRow.receiptNo,
    filename: sanitizeDownloadFilename(`receipt-${paymentRow.receiptNo}.pdf`),
  };
}

/**
 * 2. Reservation Token Payment Receipt (supports individual reservation_payments tranche ID/receiptNo or reservation ID)
 */
export async function resolveTokenReceipt(
  paymentOrReservationId: string,
): Promise<{ voucher: VoucherPdfData; filename: string; receiptNo: string }> {
  // First check if this matches an individual tranche in reservation_payments
  const trancheCond = isUuid(paymentOrReservationId)
    ? eq(reservationPayments.id, paymentOrReservationId)
    : eq(reservationPayments.receiptNo, paymentOrReservationId);

  const [tranche] = await db
    .select({
      id: reservationPayments.id,
      reservationId: reservationPayments.reservationId,
      receiptNo: reservationPayments.receiptNo,
      paymentType: reservationPayments.paymentType,
      amount: reservationPayments.amount,
      method: reservationPayments.method,
      chequeNo: reservationPayments.chequeNo,
      bank: reservationPayments.bank,
      reference: reservationPayments.reference,
      paidAt: reservationPayments.paidAt,
      notes: reservationPayments.notes,
      isVoided: reservationPayments.isVoided,
      voidedReason: reservationPayments.voidedReason,
      receivedByName: user.name,
      resStatus: reservations.status,
      resTokenAmount: reservations.tokenAmount,
      resTargetDownPayment: reservations.targetDownPayment,
      resCancelledReason: reservations.cancelledReason,
      unitCode: units.unitCode,
      grossAreaSqft: units.grossAreaSqft,
      netAreaSqft: units.netAreaSqft,
      floorName: floors.name,
      categoryName: categories.name,
      clientTitle: clients.title,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      clientRelationPrefix: clients.relationPrefix,
      clientRelationName: clients.relationName,
    })
    .from(reservationPayments)
    .innerJoin(reservations, eq(reservationPayments.reservationId, reservations.id))
    .innerJoin(units, eq(reservations.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .innerJoin(clients, eq(reservations.clientId, clients.id))
    .leftJoin(user, eq(reservationPayments.receivedBy, user.id))
    .where(trancheCond)
    .limit(1);

  if (tranche) {
    const instrumentNo = formatInstrument(
      tranche.method,
      tranche.chequeNo,
      tranche.reference,
    );
    const targetDpPaisa = parseDecimal(tranche.resTargetDownPayment || "0");
    const totalCollectedPaisa = parseDecimal(tranche.resTokenAmount || "0");
    const remainingDpPaisa =
      targetDpPaisa > 0n
        ? targetDpPaisa > totalCollectedPaisa
          ? targetDpPaisa - totalCollectedPaisa
          : 0n
        : null;

    const isDownPayment = tranche.paymentType === "DOWN_PAYMENT";
    const stamp = resolveReceiptStamp({
      source: isDownPayment ? "down-payment" : "token",
      isVoided: tranche.isVoided,
      isCancelledOrReversed: tranche.resStatus === "CANCELLED",
      requiredAmount: isDownPayment ? tranche.resTargetDownPayment : undefined,
      settledAmount: isDownPayment ? tranche.resTokenAmount : undefined,
    });

    const { company, signatory } = await getCompanyAndSignatory();
    const unitDisplay = formatUnitDisplayCode(
      tranche.unitCode,
      tranche.categoryName || "",
    );
    const area = String(effectivePricingArea(tranche.grossAreaSqft, tranche.netAreaSqft));
    const paymentTypeLabel = isDownPayment
      ? "Partial Down Payment"
      : targetDpPaisa > 0n
        ? "Token / Down Payment Tranche"
        : "Token Payment (Reservation Hold)";

    const voucher: VoucherPdfData = {
      kind: "RECEIPT",
      voucherNo: tranche.receiptNo,
      issueDate: tranche.paidAt,
      paymentTypeLabel,
      amountPkr: tranche.amount,
      remainingBalancePkr:
        remainingDpPaisa !== null ? formatDecimal(remainingDpPaisa) : null,
      paymentMethod: tranche.method,
      bankName: tranche.bank,
      instrumentNo,
      bookingRef: `HOLD-${tranche.unitCode}`,
      clientName: tranche.clientName,
      clientTitle: tranche.clientTitle,
      clientRelationPrefix: tranche.clientRelationPrefix,
      clientRelationName: tranche.clientRelationName,
      clientCnic: tranche.clientCnic,
      clientPhone: tranche.clientPhone,
      unitCode: unitDisplay,
      floorName: tranche.floorName,
      unitType: tranche.categoryName || "Property Unit",
      areaSqft: area,
      stamp,
      narration: buildReceiptNarration({
        clientName: tranche.clientName,
        paymentTypeLabel,
        method: tranche.method,
        bank: tranche.bank,
        instrument: instrumentNo,
      }),
      notes:
        targetDpPaisa > 0n
          ? isDownPayment
            ? `Cumulative down payment collected: Rs ${formatDecimal(totalCollectedPaisa)} of Rs ${formatDecimal(targetDpPaisa)} target down payment.${tranche.notes ? ` · ${tranche.notes}` : ""}`
            : `Cumulative token collected: Rs ${formatDecimal(totalCollectedPaisa)} of Rs ${formatDecimal(targetDpPaisa)} target down payment.${tranche.notes ? ` · ${tranche.notes}` : ""}`
          : tranche.notes,
      voidReason: tranche.isVoided
        ? tranche.voidedReason
        : tranche.resStatus === "CANCELLED"
          ? tranche.resCancelledReason
          : null,
      preparedBy: tranche.receivedByName,
      signatoryName: signatory?.name,
      signatoryDesignation: signatory?.designation,
      company,
    };

    return {
      voucher,
      receiptNo: tranche.receiptNo,
      filename: sanitizeDownloadFilename(
        isDownPayment
          ? `down-payment-receipt-${tranche.receiptNo}.pdf`
          : `token-receipt-${tranche.receiptNo}.pdf`,
      ),
    };
  }

  // Fallback: resolve by reservation.id (cumulative / legacy summary)
  const condition = isUuid(paymentOrReservationId)
    ? eq(reservations.id, paymentOrReservationId)
    : eq(reservations.tokenReceiptNo, paymentOrReservationId);

  const [row] = await db
    .select({
      id: reservations.id,
      status: reservations.status,
      tokenAmount: reservations.tokenAmount,
      tokenPaymentMethod: reservations.tokenPaymentMethod,
      tokenChequeNo: reservations.tokenChequeNo,
      tokenBank: reservations.tokenBank,
      tokenReference: reservations.tokenReference,
      tokenReceiptNo: reservations.tokenReceiptNo,
      tokenPaidAt: reservations.tokenPaidAt,
      createdAt: reservations.createdAt,
      notes: reservations.notes,
      cancelledReason: reservations.cancelledReason,
      createdByName: user.name,
      unitCode: units.unitCode,
      grossAreaSqft: units.grossAreaSqft,
      netAreaSqft: units.netAreaSqft,
      floorName: floors.name,
      categoryName: categories.name,
      clientTitle: clients.title,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      clientRelationPrefix: clients.relationPrefix,
      clientRelationName: clients.relationName,
    })
    .from(reservations)
    .innerJoin(units, eq(reservations.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .innerJoin(clients, eq(reservations.clientId, clients.id))
    .leftJoin(user, eq(reservations.createdBy, user.id))
    .where(condition)
    .limit(1);

  if (!row) throw new NotFoundError("Reservation not found");

  const tokenPaisa = parseDecimal(row.tokenAmount || "0");
  if (tokenPaisa <= 0n) {
    throw new ValidationError("This reservation has no token payment recorded.");
  }

  const receiptNo = row.tokenReceiptNo || `HOLD-${row.unitCode}`;
  const instrumentNo = formatInstrument(
    row.tokenPaymentMethod,
    row.tokenChequeNo,
    row.tokenReference,
  );
  const stamp = resolveReceiptStamp({
    source: "token",
    isCancelledOrReversed: row.status === "CANCELLED",
  });

  const { company, signatory } = await getCompanyAndSignatory();
  const unitDisplay = formatUnitDisplayCode(row.unitCode, row.categoryName || "");
  const area = String(effectivePricingArea(row.grossAreaSqft, row.netAreaSqft));

  const voucher: VoucherPdfData = {
    kind: "RECEIPT",
    voucherNo: receiptNo,
    issueDate: row.tokenPaidAt || row.createdAt,
    paymentTypeLabel: "Token Payment (Reservation Hold)",
    amountPkr: row.tokenAmount,
    paymentMethod: row.tokenPaymentMethod || "CASH",
    bankName: row.tokenBank,
    instrumentNo,
    bookingRef: `HOLD-${row.unitCode}`,
    clientName: row.clientName,
    clientTitle: row.clientTitle,
    clientRelationPrefix: row.clientRelationPrefix,
    clientRelationName: row.clientRelationName,
    clientCnic: row.clientCnic,
    clientPhone: row.clientPhone,
    unitCode: unitDisplay,
    floorName: row.floorName,
    unitType: row.categoryName || "Property Unit",
    areaSqft: area,
    stamp,
    narration: buildReceiptNarration({
      clientName: row.clientName,
      paymentTypeLabel: "Token Payment",
      method: row.tokenPaymentMethod,
      bank: row.tokenBank,
      instrument: instrumentNo,
    }),
    notes: row.notes,
    voidReason: row.status === "CANCELLED" ? row.cancelledReason : null,
    preparedBy: row.createdByName,
    signatoryName: signatory?.name,
    signatoryDesignation: signatory?.designation,
    company,
  };

  return {
    voucher,
    receiptNo,
    filename: sanitizeDownloadFilename(`token-receipt-${receiptNo}.pdf`),
  };
}

async function ensureDownPaymentReceiptNo(params: {
  bookingId?: string | null;
  saleId?: string | null;
  signatoryId?: string | null;
  createdBy?: string | null;
}): Promise<string> {
  return db.transaction(async (tx) => {
    const existing = params.bookingId
      ? await tx
          .select()
          .from(receipts)
          .where(
            and(
              eq(receipts.bookingId, params.bookingId),
              eq(receipts.type, "DOWN_PAYMENT"),
            ),
          )
          .limit(1)
      : params.saleId
        ? await tx
            .select()
            .from(receipts)
            .where(
              and(eq(receipts.saleId, params.saleId), eq(receipts.type, "DOWN_PAYMENT")),
            )
            .limit(1)
        : [];

    if (existing[0]) return existing[0].receiptNo;

    const receiptNo = await allocateReceiptNumber(tx, new Date());
    await tx
      .insert(receipts)
      .values({
        bookingId: params.bookingId ?? null,
        saleId: params.saleId ?? null,
        receiptNo,
        type: "DOWN_PAYMENT",
        signatoryId: params.signatoryId ?? null,
        createdBy: params.createdBy ?? null,
      })
      .onConflictDoNothing();

    return receiptNo;
  });
}

/**
 * 3. Consolidated Down Payment Receipt for a Booking
 */
export async function resolveDownPaymentReceipt(
  bookingId: string,
  options?: { signatoryId?: string | null; actorId?: string | null },
): Promise<{ voucher: VoucherPdfData; filename: string; receiptNo: string }> {
  const [bookingRow] = await db
    .select({
      id: bookings.id,
      bookingNo: bookings.bookingNo,
      applicationFormNo: bookings.applicationFormNo,
      registrationNo: bookings.registrationNo,
      paymentPlan: bookings.plan,
      netPrice: bookings.netPrice,
      downPayment: bookings.downPayment,
      paidTotal: bookings.paidTotal,
      tokenAdjustedAmount: bookings.tokenAdjustedAmount,
      status: bookings.status,
      createdAt: bookings.createdAt,
      createdByName: user.name,
      unitCode: units.unitCode,
      grossAreaSqft: units.grossAreaSqft,
      netAreaSqft: units.netAreaSqft,
      floorName: floors.name,
      categoryName: categories.name,
      clientTitle: clients.title,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      clientEmail: clients.email,
      clientPostalAddress: clients.postalAddress,
      clientHomeAddress: clients.homeAddress,
      clientRelationPrefix: clients.relationPrefix,
      clientRelationName: clients.relationName,
    })
    .from(bookings)
    .innerJoin(units, eq(bookings.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .leftJoin(user, eq(bookings.createdBy, user.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);

  if (!bookingRow) throw new NotFoundError("Booking not found");

  const bookingPayments = await db
    .select()
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.isVoided, false)))
    .orderBy(asc(payments.paidAt));

  const dpPayments = bookingPayments.filter((p) => p.category === "DOWN_PAYMENT");
  const primaryPayments = dpPayments.length > 0 ? dpPayments : bookingPayments;

  const tokenAdjPaisa = parseDecimal(bookingRow.tokenAdjustedAmount || "0");
  const cashDpPaisa = primaryPayments.reduce(
    (sum, p) => sum + parseDecimal(p.amount || "0"),
    0n,
  );
  const totalDpReceivedPaisa =
    dpPayments.length > 0
      ? cashDpPaisa + tokenAdjPaisa
      : parseDecimal(bookingRow.paidTotal || "0");

  if (totalDpReceivedPaisa <= 0n) {
    throw new ValidationError("No down payment has been recorded for this booking yet.");
  }

  const { company, signatory } = await getCompanyAndSignatory(options?.signatoryId);
  const receiptNo = await ensureDownPaymentReceiptNo({
    bookingId: bookingRow.id,
    signatoryId: signatory?.id,
    createdBy: options?.actorId,
  });

  const latestPayment = primaryPayments[primaryPayments.length - 1];
  const dpRequiredPaisa = parseDecimal(bookingRow.downPayment || "0");
  const netPaisa = parseDecimal(bookingRow.netPrice || "0");
  const paidTotalPaisa = parseDecimal(bookingRow.paidTotal || "0");
  const remainingPaisa = netPaisa > paidTotalPaisa ? netPaisa - paidTotalPaisa : 0n;

  const stamp = resolveReceiptStamp({
    source: "down-payment",
    isCancelledOrReversed:
      bookingRow.status === "CANCELLED" || bookingRow.status === "RETURNED",
    requiredAmount: bookingRow.downPayment,
    settledAmount: formatDecimal(totalDpReceivedPaisa),
  });

  const instrumentNo = latestPayment
    ? formatInstrument(
        latestPayment.method,
        latestPayment.chequeNo,
        latestPayment.reference,
      )
    : tokenAdjPaisa > 0n
      ? "Token Adjusted"
      : "—";

  const paymentTypeLabel =
    dpRequiredPaisa > 0n && totalDpReceivedPaisa < dpRequiredPaisa
      ? "Down Payment (Partial)"
      : "Down Payment";

  const unitDisplay = formatUnitDisplayCode(
    bookingRow.unitCode,
    bookingRow.categoryName || "",
  );
  const area = String(
    effectivePricingArea(bookingRow.grossAreaSqft, bookingRow.netAreaSqft),
  );

  const voucher: VoucherPdfData = {
    kind: "RECEIPT",
    voucherNo: receiptNo,
    issueDate: latestPayment?.paidAt || bookingRow.createdAt,
    paymentTypeLabel,
    amountPkr: formatDecimal(totalDpReceivedPaisa),
    remainingBalancePkr: formatDecimal(remainingPaisa),
    contractTotalPkr: bookingRow.netPrice,
    contractPaidPkr: bookingRow.paidTotal,
    paymentMethod: latestPayment?.method || "CASH",
    bankName: latestPayment?.bank || null,
    instrumentNo,
    bookingRef: bookingRow.bookingNo,
    applicationFormNo: bookingRow.applicationFormNo,
    registrationNo: bookingRow.registrationNo,
    paymentPlan: bookingRow.paymentPlan,
    clientName: bookingRow.clientName,
    clientTitle: bookingRow.clientTitle,
    clientRelationPrefix: bookingRow.clientRelationPrefix,
    clientRelationName: bookingRow.clientRelationName,
    clientCnic: bookingRow.clientCnic,
    clientPhone: bookingRow.clientPhone,
    clientEmail: bookingRow.clientEmail,
    clientAddress:
      bookingRow.clientPostalAddress?.trim() ||
      bookingRow.clientHomeAddress?.trim() ||
      null,
    unitCode: unitDisplay,
    floorName: bookingRow.floorName,
    unitType: bookingRow.categoryName || "Property Unit",
    areaSqft: area,
    stamp,
    narration: buildReceiptNarration({
      clientName: bookingRow.clientName,
      paymentTypeLabel,
      method: latestPayment?.method || "CASH",
      bank: latestPayment?.bank,
      instrument: instrumentNo,
    }),
    notes:
      tokenAdjPaisa > 0n
        ? `Includes Rs ${formatDecimal(tokenAdjPaisa)} adjusted from Reservation Token.`
        : latestPayment?.notes || null,
    preparedBy: bookingRow.createdByName,
    signatoryName: signatory?.name,
    signatoryDesignation: signatory?.designation,
    company,
  };

  return {
    voucher,
    receiptNo,
    filename: sanitizeDownloadFilename(`receipt-${receiptNo}.pdf`),
  };
}

/**
 * 4. Direct Sale / Completed Booking Final Settlement Receipt
 */
export async function resolveSaleReceipt(
  saleOrBookingId: string,
  options?: { signatoryId?: string | null; actorId?: string | null },
): Promise<{ voucher: VoucherPdfData; filename: string; receiptNo: string }> {
  const [saleRow] = await db
    .select({
      id: sales.id,
      bookingId: sales.bookingId,
      applicationFormNo: sales.applicationFormNo,
      salePrice: sales.salePrice,
      soldAt: sales.soldAt,
      paymentMethod: sales.paymentMethod,
      chequeNo: sales.chequeNo,
      bank: sales.bank,
      reference: sales.reference,
      notes: sales.notes,
      status: sales.status,
      createdByName: user.name,
      unitCode: units.unitCode,
      grossAreaSqft: units.grossAreaSqft,
      netAreaSqft: units.netAreaSqft,
      floorName: floors.name,
      categoryName: categories.name,
      clientTitle: clients.title,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      clientRelationPrefix: clients.relationPrefix,
      clientRelationName: clients.relationName,
    })
    .from(sales)
    .innerJoin(units, eq(sales.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .innerJoin(clients, eq(sales.clientId, clients.id))
    .leftJoin(user, eq(sales.createdBy, user.id))
    .where(eq(sales.id, saleOrBookingId))
    .limit(1);

  if (!saleRow) {
    // Completed bookings are also viewable at /sold/[bookingId]
    const [completedBooking] = await db
      .select({
        id: bookings.id,
        bookingNo: bookings.bookingNo,
        netPrice: bookings.netPrice,
        paidTotal: bookings.paidTotal,
        status: bookings.status,
        updatedAt: bookings.updatedAt,
        createdAt: bookings.createdAt,
        createdByName: user.name,
        unitCode: units.unitCode,
        grossAreaSqft: units.grossAreaSqft,
        netAreaSqft: units.netAreaSqft,
        floorName: floors.name,
        categoryName: categories.name,
        clientTitle: clients.title,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        clientRelationPrefix: clients.relationPrefix,
        clientRelationName: clients.relationName,
      })
      .from(bookings)
      .innerJoin(units, eq(bookings.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .leftJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(bookings.clientId, clients.id))
      .leftJoin(user, eq(bookings.createdBy, user.id))
      .where(eq(bookings.id, saleOrBookingId))
      .limit(1);

    if (!completedBooking) throw new NotFoundError("Sale record not found");

    const { company, signatory } = await getCompanyAndSignatory(options?.signatoryId);
    const receiptNo = await ensureDownPaymentReceiptNo({
      bookingId: completedBooking.id,
      signatoryId: signatory?.id,
      createdBy: options?.actorId,
    });

    const unitDisplay = formatUnitDisplayCode(
      completedBooking.unitCode,
      completedBooking.categoryName || "",
    );
    const area = String(
      effectivePricingArea(completedBooking.grossAreaSqft, completedBooking.netAreaSqft),
    );
    const netPaisa = parseDecimal(completedBooking.netPrice || "0");
    const paidPaisa = parseDecimal(completedBooking.paidTotal || "0");
    const remainingPaisa = netPaisa > paidPaisa ? netPaisa - paidPaisa : 0n;

    const voucher: VoucherPdfData = {
      kind: "RECEIPT",
      voucherNo: receiptNo,
      issueDate: completedBooking.updatedAt || completedBooking.createdAt,
      paymentTypeLabel: "Full Settlement (Completed Booking)",
      amountPkr: completedBooking.paidTotal,
      remainingBalancePkr: formatDecimal(remainingPaisa),
      contractTotalPkr: completedBooking.netPrice,
      contractPaidPkr: completedBooking.paidTotal,
      paymentMethod: "BANK_TRANSFER",
      bankName: "Consolidated Booking Payments",
      instrumentNo: completedBooking.bookingNo,
      bookingRef: completedBooking.bookingNo,
      clientName: completedBooking.clientName,
      clientTitle: completedBooking.clientTitle,
      clientRelationPrefix: completedBooking.clientRelationPrefix,
      clientRelationName: completedBooking.clientRelationName,
      clientCnic: completedBooking.clientCnic,
      clientPhone: completedBooking.clientPhone,
      unitCode: unitDisplay,
      floorName: completedBooking.floorName,
      unitType: completedBooking.categoryName || "Property Unit",
      areaSqft: area,
      stamp: resolveReceiptStamp({
        source: "sale",
        isCancelledOrReversed:
          completedBooking.status === "CANCELLED" ||
          completedBooking.status === "RETURNED",
      }),
      narration: `Full and final payment received with thanks from ${completedBooking.clientName} against Booking ${completedBooking.bookingNo} (Unit ${unitDisplay}).`,
      preparedBy: completedBooking.createdByName,
      signatoryName: signatory?.name,
      signatoryDesignation: signatory?.designation,
      company,
    };

    return {
      voucher,
      receiptNo,
      filename: sanitizeDownloadFilename(`receipt-${receiptNo}.pdf`),
    };
  }

  const { company, signatory } = await getCompanyAndSignatory(options?.signatoryId);
  const receiptNo = await ensureDownPaymentReceiptNo({
    saleId: saleRow.id,
    signatoryId: signatory?.id,
    createdBy: options?.actorId,
  });

  const instrumentNo = formatInstrument(
    saleRow.paymentMethod,
    saleRow.chequeNo,
    saleRow.reference,
  );
  const unitDisplay = formatUnitDisplayCode(saleRow.unitCode, saleRow.categoryName || "");
  const area = String(effectivePricingArea(saleRow.grossAreaSqft, saleRow.netAreaSqft));

  const voucher: VoucherPdfData = {
    kind: "RECEIPT",
    voucherNo: receiptNo,
    issueDate: saleRow.soldAt,
    paymentTypeLabel: "Direct Sale — Full Payment",
    amountPkr: saleRow.salePrice,
    remainingBalancePkr: "0.00",
    contractTotalPkr: saleRow.salePrice,
    contractPaidPkr: saleRow.salePrice,
    paymentMethod: saleRow.paymentMethod || "CASH",
    bankName: saleRow.bank,
    instrumentNo,
    bookingRef: saleRow.applicationFormNo,
    clientName: saleRow.clientName,
    clientTitle: saleRow.clientTitle,
    clientRelationPrefix: saleRow.clientRelationPrefix,
    clientRelationName: saleRow.clientRelationName,
    clientCnic: saleRow.clientCnic,
    clientPhone: saleRow.clientPhone,
    unitCode: unitDisplay,
    floorName: saleRow.floorName,
    unitType: saleRow.categoryName || "Property Unit",
    areaSqft: area,
    stamp: resolveReceiptStamp({
      source: "sale",
      isCancelledOrReversed:
        saleRow.status === "BOUGHT_BACK" || saleRow.status === "CORRECTED",
    }),
    narration: buildReceiptNarration({
      clientName: saleRow.clientName,
      paymentTypeLabel: "Full Sale Payment",
      method: saleRow.paymentMethod || "CASH",
      bank: saleRow.bank,
      instrument: instrumentNo,
    }),
    notes: saleRow.notes,
    preparedBy: saleRow.createdByName,
    signatoryName: signatory?.name,
    signatoryDesignation: signatory?.designation,
    company,
  };

  return {
    voucher,
    receiptNo,
    filename: sanitizeDownloadFilename(`receipt-${receiptNo}.pdf`),
  };
}

/**
 * 5. Persisted Payment Invoice (Reminder / Demand Slip)
 */
export async function resolveInvoiceVoucher(
  invoiceIdOrNo: string,
): Promise<{ voucher: VoucherPdfData; filename: string; invoiceNo: string }> {
  const condition = isUuid(invoiceIdOrNo)
    ? eq(invoices.id, invoiceIdOrNo)
    : eq(invoices.invoiceNo, invoiceIdOrNo);

  const [inv] = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      bookingId: invoices.bookingId,
      reservationId: invoices.reservationId,
      category: invoices.category,
      title: invoices.title,
      installmentIds: invoices.installmentIds,
      principalAmount: invoices.principalAmount,
      surchargeAmount: invoices.surchargeAmount,
      paidBeforeIssue: invoices.paidBeforeIssue,
      amountDue: invoices.amountDue,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      status: invoices.status,
      notes: invoices.notes,
      cancelledReason: invoices.cancelledReason,
      signatoryId: invoices.signatoryId,
      createdByName: user.name,
      bookingNo: bookings.bookingNo,
      applicationFormNo: bookings.applicationFormNo,
      registrationNo: bookings.registrationNo,
      paymentPlan: bookings.plan,
      contractNetPrice: bookings.netPrice,
      contractDownPayment: bookings.downPayment,
      contractPaidTotal: bookings.paidTotal,
      surchargeExempt: bookings.surchargeExempt,
      unitCode: units.unitCode,
      grossAreaSqft: units.grossAreaSqft,
      netAreaSqft: units.netAreaSqft,
      floorName: floors.name,
      categoryName: categories.name,
      clientTitle: clients.title,
      clientName: clients.fullName,
      clientCnic: clients.cnic,
      clientPhone: clients.phone,
      clientEmail: clients.email,
      clientPostalAddress: clients.postalAddress,
      clientHomeAddress: clients.homeAddress,
      clientRelationPrefix: clients.relationPrefix,
      clientRelationName: clients.relationName,
    })
    .from(invoices)
    .innerJoin(units, eq(invoices.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .leftJoin(categories, eq(units.categoryId, categories.id))
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .leftJoin(bookings, eq(invoices.bookingId, bookings.id))
    .leftJoin(user, eq(invoices.createdBy, user.id))
    .where(condition)
    .limit(1);

  if (!inv) throw new NotFoundError("Invoice not found");

  const linkedIds = Array.isArray(inv.installmentIds)
    ? inv.installmentIds.filter((x): x is string => typeof x === "string" && x.length > 0)
    : [];

  const [{ company, signatory }, linkedInstallments] = await Promise.all([
    getCompanyAndSignatory(inv.signatoryId),
    linkedIds.length > 0
      ? db
          .select({
            id: installments.id,
            seq: installments.seq,
            type: installments.type,
            label: installments.label,
            dueDate: installments.dueDate,
            amount: installments.amount,
            paidAmount: installments.paidAmount,
            status: installments.status,
            surchargeWaived: installments.surchargeWaived,
            surchargeWaivedAmount: installments.surchargeWaivedAmount,
            surchargePaidAmount: installments.surchargePaidAmount,
          })
          .from(installments)
          .where(inArray(installments.id, linkedIds))
          .orderBy(asc(installments.seq))
      : Promise.resolve([]),
  ]);

  const { lineItems, totalWaivedSurchargePkr } = buildInvoiceLineItems({
    invoice: {
      category: inv.category,
      title: inv.title,
      principalAmount: inv.principalAmount,
      surchargeAmount: inv.surchargeAmount,
      paidBeforeIssue: inv.paidBeforeIssue,
      amountDue: inv.amountDue,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
    },
    linkedInstallments,
    booking: inv.bookingId
      ? {
          downPayment: inv.contractDownPayment,
          surchargeExempt: Boolean(inv.surchargeExempt),
        }
      : null,
  });

  const unitDisplay = formatUnitDisplayCode(inv.unitCode, inv.categoryName || "");
  const area = String(effectivePricingArea(inv.grossAreaSqft, inv.netAreaSqft));

  const stamp = resolveInvoiceStamp({
    status: inv.status,
    dueDate: inv.dueDate,
    amountDue: inv.amountDue,
    paidAmount: inv.paidBeforeIssue,
  });

  const dueStr = new Date(inv.dueDate).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  let remainingBalancePkr: string | null = null;
  if (inv.contractNetPrice) {
    const netPaisa = parseDecimal(inv.contractNetPrice);
    const paidPaisa = parseDecimal(inv.contractPaidTotal || "0");
    remainingBalancePkr = formatDecimal(netPaisa > paidPaisa ? netPaisa - paidPaisa : 0n);
  }

  const clientAddress =
    inv.clientPostalAddress?.trim() || inv.clientHomeAddress?.trim() || null;

  const voucher: VoucherPdfData = {
    kind: "INVOICE",
    voucherNo: inv.invoiceNo,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    paymentTypeLabel: inv.title,
    invoiceCategory: inv.category,
    amountPkr: inv.amountDue,
    lineItems,
    principalPkr: inv.principalAmount,
    surchargePkr: inv.surchargeAmount,
    surchargeWaivedPkr: totalWaivedSurchargePkr,
    surchargeExempt: Boolean(inv.surchargeExempt),
    paidBeforePkr: inv.paidBeforeIssue,
    contractTotalPkr: inv.contractNetPrice,
    contractPaidPkr: inv.contractPaidTotal,
    remainingBalancePkr,
    bookingRef: inv.bookingNo || (inv.reservationId ? `HOLD-${inv.unitCode}` : null),
    applicationFormNo: inv.applicationFormNo,
    registrationNo: inv.registrationNo,
    paymentPlan: inv.paymentPlan,
    clientName: inv.clientName,
    clientTitle: inv.clientTitle,
    clientRelationPrefix: inv.clientRelationPrefix,
    clientRelationName: inv.clientRelationName,
    clientCnic: inv.clientCnic,
    clientPhone: inv.clientPhone,
    clientEmail: inv.clientEmail,
    clientAddress,
    unitCode: unitDisplay,
    floorName: inv.floorName,
    unitType: inv.categoryName || "Property Unit",
    areaSqft: area,
    stamp,
    narration: `Payment reminder for ${inv.clientName} (${inv.title} — Unit ${unitDisplay}), payable on or before ${dueStr}.`,
    notes: inv.notes,
    voidReason: inv.status === "CANCELLED" ? inv.cancelledReason : null,
    preparedBy: inv.createdByName,
    signatoryName: signatory?.name,
    signatoryDesignation: signatory?.designation,
    company,
  };

  return {
    voucher,
    invoiceNo: inv.invoiceNo,
    filename: sanitizeDownloadFilename(`invoice-${inv.invoiceNo}.pdf`),
  };
}
