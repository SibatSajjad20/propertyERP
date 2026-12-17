import "server-only";

import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { blocks, categories, floors } from "@/db/schema/property";
import {
  agreements,
  bookingParties,
  bookings,
  clientDocuments,
  clients,
  installments,
  invoices,
  nextOfKin,
  payments,
  receipts,
  reservationPayments,
  reservations,
  saleParties,
  sales,
} from "@/db/schema/sales";
import { unitTransferAssignors, unitTransfers } from "@/db/schema/transfers";
import {
  formatJointNames,
  isJointDeal,
  listBookingPartiesByIds,
  listSalePartiesByIds,
} from "@/features/sales/parties";
import { units } from "@/db/schema/units";
import type {
  AgreementStatus,
  BookingStatus,
  DocumentType,
  InstallmentStatus,
  InstallmentType,
  InvoiceCategory,
  InvoiceStatus,
  PaymentCategory,
  PaymentMethod,
  PaymentPlan,
  ReservationStatus,
  SaleStatus,
  UnitStatus,
} from "@/db/schema/enums";
import {
  CLIENT_DOCUMENTS_BUCKET,
  SIGNED_READ_SECONDS,
} from "@/features/documents/constants";
import {
  listCurrentDocumentsForClient,
  signDocumentUrls,
  type SignedDocumentUrls,
} from "@/features/documents/queries";
import { getSupabaseServer, isStorageConfigured } from "@/lib/supabase-server";
import {
  getClientLedgerReport,
  type ClientLedgerReportData,
} from "@/features/reports/queries";
import type { ReceiptSource } from "@/features/billing/queries";
import type { BookingScheduleDetail } from "@/features/installments/queries";
import { isDueDatePassed } from "@/lib/datetime";
import { logger } from "@/lib/logger";
import { formatDecimal, parseDecimal } from "@/lib/money";
import {
  listCustomersSchema,
  type CustomerFilter,
  type ListCustomersInput,
} from "./schema";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CustomerListUnitTag {
  unitId: string;
  unitCode: string;
  status: UnitStatus;
  isJoint?: boolean;
}

export interface CustomerListItem {
  id: string;
  title: string;
  fullName: string;
  relationPrefix: string;
  relationName: string;
  cnic: string;
  phone: string;
  email: string | null;
  photoUrl: string | null;
  units: CustomerListUnitTag[];
  activeBookingsCount: number;
  activeReservationsCount: number;
  soldUnitsCount: number;
  totalValue: string;
  totalPaid: string;
  balance: string;
  overdueCount: number;
  overdueAmount: string;
  createdAt: Date;
}

export interface CustomerListResult {
  items: CustomerListItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: {
    all: number;
    overdue: number;
    booked: number;
    reserved: number;
    sold: number;
  };
}

export interface CustomerAssociatedUnit {
  unitId: string;
  unitCode: string;
  unitNumber: string;
  floorName: string;
  blockName: string;
  categoryName: string;
  netAreaSqft: string;
  grossAreaSqft: string | null;
  unitStatus: UnitStatus;
  relationship: "BOOKED" | "RESERVED" | "SOLD" | "HISTORICAL";
  relationshipLabel: string;
  primaryHref: string;
  totalPrice: string;
  paidAmount: string;
  balance: string;
  bookingId?: string;
  bookingNo?: string;
  reservationId?: string;
  saleId?: string;
  isJoint?: boolean;
  jointWith?: string;
}

export interface CustomerInstallmentLinkedReceipt {
  id: string;
  receiptNo: string;
  amount: string;
  paidAt: Date;
  source: ReceiptSource;
}

export interface CustomerInstallmentLinkedInvoice {
  id: string;
  invoiceNo: string;
  title: string;
  amountDue: string;
  dueDate: Date;
  status: InvoiceStatus;
}

export interface CustomerInstallmentRow {
  id: string;
  bookingId: string;
  bookingNo: string;
  bookingStatus: BookingStatus;
  unitId: string;
  unitCode: string;
  seq: number;
  type: InstallmentType;
  label: string | null;
  dueDate: Date;
  amount: string;
  paidAmount: string;
  remainingAmount: string;
  status: InstallmentStatus;
  paidAt: Date | null;
  receiptNos: string | null;
  surchargeWaived?: boolean;
  surchargeWaivedAmount?: string | null;
  surchargePaidAmount?: string | null;
  linkedReceipts: CustomerInstallmentLinkedReceipt[];
  linkedInvoice: CustomerInstallmentLinkedInvoice | null;
  isOverdue: boolean;
  daysOverdue: number;
}

export interface CustomerBookingRow {
  id: string;
  bookingNo: string;
  applicationFormNo: string;
  registrationNo: string;
  unitId: string;
  unitCode: string;
  floorName: string;
  plan: PaymentPlan;
  installmentCount: number;
  netPrice: string;
  downPayment: string;
  paidTotal: string;
  balance: string;
  paidPercent: number;
  status: BookingStatus;
  startDate: Date;
  createdAt: Date;
}

export interface CustomerReservationRow {
  id: string;
  unitId: string;
  unitCode: string;
  floorName: string;
  status: ReservationStatus;
  tokenAmount: string;
  targetDownPayment: string | null;
  tokenReceiptNo: string | null;
  startAt: Date;
  expiresAt: Date;
  durationDays: number;
  createdAt: Date;
}

export interface CustomerSaleRow {
  id: string;
  unitId: string;
  unitCode: string;
  floorName: string;
  registrationNo: string;
  applicationFormNo: string;
  salePrice: string;
  soldAt: Date;
  status: SaleStatus;
  bookingId: string | null;
  paymentMethod: PaymentMethod | null;
}

export interface CustomerInvoiceRow {
  id: string;
  invoiceNo: string;
  unitId: string;
  unitCode: string;
  bookingId: string | null;
  reservationId: string | null;
  category: InvoiceCategory;
  title: string;
  installmentIds: string[];
  amountDue: string;
  principalAmount: string;
  surchargeAmount: string;
  issueDate: Date;
  dueDate: Date;
  status: InvoiceStatus;
}

export interface CustomerReceiptPaymentRow {
  id: string;
  source: "BOOKING_PAYMENT" | "RESERVATION_PAYMENT" | "RECEIPT";
  voucherSource: ReceiptSource | null;
  voucherId: string | null;
  receiptNo: string;
  unitCode: string;
  category: string;
  method: string | null;
  amount: string;
  surchargeAmount: string;
  paidAt: Date;
  isVoided: boolean;
  referenceHref: string;
}

export interface CustomerAgreementRow {
  id: string;
  agreementNo: string;
  unitId: string;
  unitCode: string;
  bookingId: string | null;
  saleId: string | null;
  status: AgreementStatus;
  agreementDate: Date;
  signedFileName: string | null;
  signedUploadedAt: Date | null;
  hasSignedCopy: boolean;
  signedDownloadUrl: string | null;
}

export interface CustomerProfileData {
  client: {
    id: string;
    title: string;
    fullName: string;
    relationPrefix: string;
    relationName: string;
    cnic: string;
    phone: string;
    phoneOffice: string | null;
    phoneRes: string | null;
    mobile2: string | null;
    email: string | null;
    homeAddress: string;
    postalAddress: string;
    createdAt: Date;
    updatedAt: Date;
    photoUrl: string | null;
    photoFullUrl: string | null;
  };
  nextOfKin: Array<{
    id: string;
    name: string;
    relationPrefix: string;
    relationName: string;
    relation: string;
    cnic: string | null;
    phone: string;
    address: string | null;
    photoUrl: string | null;
  }>;
  summary: {
    totalUnits: number;
    activeUnits: number;
    totalValue: string;
    totalPaid: string;
    outstandingBalance: string;
    overdueAmount: string;
    overdueCount: number;
    upcomingCount: number;
  };
  associatedUnits: CustomerAssociatedUnit[];
  activeBookingSchedules: BookingScheduleDetail[];
  overdueInstallments: CustomerInstallmentRow[];
  upcomingInstallments: CustomerInstallmentRow[];
  allInstallments: CustomerInstallmentRow[];
  bookings: CustomerBookingRow[];
  reservations: CustomerReservationRow[];
  sales: CustomerSaleRow[];
  invoices: CustomerInvoiceRow[];
  paymentsAndReceipts: CustomerReceiptPaymentRow[];
  agreements: CustomerAgreementRow[];
  documents: Array<{
    id: string;
    ownerType: "CLIENT" | "KIN";
    docType: DocumentType;
    mimeType: string;
    kinId: string | null;
  }>;
  documentUrls: SignedDocumentUrls[];
  ledger: ClientLedgerReportData | null;
}

function computeDaysOverdue(dueDate: Date, now: Date): number {
  const diffMs = now.getTime() - dueDate.getTime();
  return Math.max(1, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

function clampZero(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

export async function listCustomers(
  rawInput: ListCustomersInput = {},
): Promise<CustomerListResult> {
  const input = listCustomersSchema.parse(rawInput);
  const queryText = input.q.trim();

  const whereClause = queryText
    ? or(
        sql`${clients.fullName} ILIKE ${`%${queryText}%`}`,
        sql`${clients.cnic} ILIKE ${`%${queryText}%`}`,
        sql`${clients.phone} ILIKE ${`%${queryText}%`}`,
        sql`coalesce(${clients.email}, '') ILIKE ${`%${queryText}%`}`,
      )
    : undefined;

  const clientRows = await db
    .select({
      id: clients.id,
      title: clients.title,
      fullName: clients.fullName,
      relationPrefix: clients.relationPrefix,
      relationName: clients.relationName,
      cnic: clients.cnic,
      phone: clients.phone,
      email: clients.email,
      createdAt: clients.createdAt,
    })
    .from(clients)
    .where(whereClause)
    .orderBy(desc(clients.createdAt));

  if (clientRows.length === 0) {
    return {
      items: [],
      total: 0,
      page: input.page,
      pageSize: input.pageSize,
      counts: { all: 0, overdue: 0, booked: 0, reserved: 0, sold: 0 },
    };
  }

  const clientIds = clientRows.map((c) => c.id);
  const clientIdSet = new Set(clientIds);
  const now = new Date();

  const [bookingPartyLinks, salePartyLinks] = await Promise.all([
    db
      .select({
        bookingId: bookingParties.bookingId,
        clientId: bookingParties.clientId,
      })
      .from(bookingParties)
      .where(inArray(bookingParties.clientId, clientIds)),
    db
      .select({
        saleId: saleParties.saleId,
        clientId: saleParties.clientId,
      })
      .from(saleParties)
      .where(inArray(saleParties.clientId, clientIds)),
  ]);

  const partyBookingIds = [...new Set(bookingPartyLinks.map((row) => row.bookingId))];
  const partySaleIds = [...new Set(salePartyLinks.map((row) => row.saleId))];

  const bookingWhere =
    partyBookingIds.length > 0
      ? or(inArray(bookings.clientId, clientIds), inArray(bookings.id, partyBookingIds))
      : inArray(bookings.clientId, clientIds);
  const saleWhere =
    partySaleIds.length > 0
      ? or(inArray(sales.clientId, clientIds), inArray(sales.id, partySaleIds))
      : inArray(sales.clientId, clientIds);

  const [bookingRows, reservationRows, saleRows] = await Promise.all([
    db
      .select({
        id: bookings.id,
        clientId: bookings.clientId,
        unitId: bookings.unitId,
        unitCode: units.unitCode,
        unitStatus: units.status,
        status: bookings.status,
        netPrice: bookings.netPrice,
        paidTotal: bookings.paidTotal,
      })
      .from(bookings)
      .innerJoin(units, eq(bookings.unitId, units.id))
      .where(bookingWhere),
    db
      .select({
        id: reservations.id,
        clientId: reservations.clientId,
        unitId: reservations.unitId,
        unitCode: units.unitCode,
        unitStatus: units.status,
        status: reservations.status,
        tokenAmount: reservations.tokenAmount,
      })
      .from(reservations)
      .innerJoin(units, eq(reservations.unitId, units.id))
      .where(inArray(reservations.clientId, clientIds)),
    db
      .select({
        id: sales.id,
        clientId: sales.clientId,
        unitId: sales.unitId,
        unitCode: units.unitCode,
        unitStatus: units.status,
        status: sales.status,
        salePrice: sales.salePrice,
        bookingId: sales.bookingId,
      })
      .from(sales)
      .innerJoin(units, eq(sales.unitId, units.id))
      .where(saleWhere),
  ]);

  const listedBookingIds = bookingRows.map((b) => b.id);
  const listedSaleIds = saleRows.map((s) => s.id);
  const [allBookingParties, allSaleParties] = await Promise.all([
    listedBookingIds.length > 0
      ? db
          .select({
            bookingId: bookingParties.bookingId,
            clientId: bookingParties.clientId,
          })
          .from(bookingParties)
          .where(inArray(bookingParties.bookingId, listedBookingIds))
      : Promise.resolve([] as { bookingId: string; clientId: string }[]),
    listedSaleIds.length > 0
      ? db
          .select({
            saleId: saleParties.saleId,
            clientId: saleParties.clientId,
          })
          .from(saleParties)
          .where(inArray(saleParties.saleId, listedSaleIds))
      : Promise.resolve([] as { saleId: string; clientId: string }[]),
  ]);

  const membersByBooking = new Map<string, string[]>();
  for (const row of allBookingParties) {
    const list = membersByBooking.get(row.bookingId) ?? [];
    list.push(row.clientId);
    membersByBooking.set(row.bookingId, list);
  }
  const membersBySale = new Map<string, string[]>();
  for (const row of allSaleParties) {
    const list = membersBySale.get(row.saleId) ?? [];
    list.push(row.clientId);
    membersBySale.set(row.saleId, list);
  }

  const membersForBooking = (bookingId: string, fallbackClientId: string) => {
    const members = membersByBooking.get(bookingId);
    return members && members.length > 0 ? members : [fallbackClientId];
  };
  const membersForSale = (saleId: string, fallbackClientId: string) => {
    const members = membersBySale.get(saleId);
    return members && members.length > 0 ? members : [fallbackClientId];
  };

  const activeBookingIds = bookingRows
    .filter((b) => b.status === "ACTIVE")
    .map((b) => b.id);

  const openInstallmentRows =
    activeBookingIds.length > 0
      ? await db
          .select({
            bookingId: installments.bookingId,
            dueDate: installments.dueDate,
            amount: installments.amount,
            paidAmount: installments.paidAmount,
            status: installments.status,
          })
          .from(installments)
          .where(
            and(
              inArray(installments.bookingId, activeBookingIds),
              inArray(installments.status, ["PENDING", "PARTIAL", "OVERDUE"]),
            ),
          )
      : [];

  const overdueByClient = new Map<string, { count: number; amount: bigint }>();
  for (const inst of openInstallmentRows) {
    if (!isDueDatePassed(inst.dueDate, now) && inst.status !== "OVERDUE") {
      continue;
    }
    const remaining = clampZero(
      parseDecimal(inst.amount) - parseDecimal(inst.paidAmount),
    );
    if (remaining <= 0n) continue;
    const booking = bookingRows.find((b) => b.id === inst.bookingId);
    const memberIds = membersForBooking(inst.bookingId, booking?.clientId ?? "").filter(
      (id) => clientIdSet.has(id),
    );
    for (const memberId of memberIds) {
      const prev = overdueByClient.get(memberId) ?? { count: 0, amount: 0n };
      prev.count += 1;
      prev.amount += remaining;
      overdueByClient.set(memberId, prev);
    }
  }

  const unitMapByClient = new Map<string, Map<string, CustomerListUnitTag>>();
  const metricsByClient = new Map<
    string,
    {
      activeBookingsCount: number;
      activeReservationsCount: number;
      soldUnitsCount: number;
      totalValue: bigint;
      totalPaid: bigint;
    }
  >();

  const ensureClient = (clientId: string) => {
    let unitMap = unitMapByClient.get(clientId);
    if (!unitMap) {
      unitMap = new Map();
      unitMapByClient.set(clientId, unitMap);
    }
    let metrics = metricsByClient.get(clientId);
    if (!metrics) {
      metrics = {
        activeBookingsCount: 0,
        activeReservationsCount: 0,
        soldUnitsCount: 0,
        totalValue: 0n,
        totalPaid: 0n,
      };
      metricsByClient.set(clientId, metrics);
    }
    return { unitMap, metrics };
  };

  const activeSaleBookingIds = new Set(
    saleRows
      .filter((s) => s.status === "ACTIVE" && s.bookingId)
      .map((s) => s.bookingId as string),
  );

  for (const b of bookingRows) {
    const joint = membersForBooking(b.id, b.clientId).length > 1;
    const memberIds = membersForBooking(b.id, b.clientId).filter((id) =>
      clientIdSet.has(id),
    );
    for (const memberId of memberIds) {
      const { unitMap, metrics } = ensureClient(memberId);
      if (!unitMap.has(b.unitId)) {
        unitMap.set(b.unitId, {
          unitId: b.unitId,
          unitCode: b.unitCode,
          status: b.unitStatus,
          isJoint: joint,
        });
      } else if (joint) {
        unitMap.get(b.unitId)!.isJoint = true;
      }
      if (b.status === "ACTIVE") {
        metrics.activeBookingsCount += 1;
        metrics.totalValue += parseDecimal(b.netPrice);
        metrics.totalPaid += parseDecimal(b.paidTotal);
      } else if (b.status === "COMPLETED" && !activeSaleBookingIds.has(b.id)) {
        metrics.totalValue += parseDecimal(b.netPrice);
        metrics.totalPaid += parseDecimal(b.paidTotal);
      }
    }
  }

  for (const r of reservationRows) {
    const { unitMap, metrics } = ensureClient(r.clientId);
    if (!unitMap.has(r.unitId)) {
      unitMap.set(r.unitId, {
        unitId: r.unitId,
        unitCode: r.unitCode,
        status: r.unitStatus,
      });
    }
    if (r.status === "ACTIVE") {
      metrics.activeReservationsCount += 1;
      metrics.totalPaid += parseDecimal(r.tokenAmount);
    }
  }

  for (const s of saleRows) {
    const joint = membersForSale(s.id, s.clientId).length > 1;
    const memberIds = membersForSale(s.id, s.clientId).filter((id) =>
      clientIdSet.has(id),
    );
    for (const memberId of memberIds) {
      const { unitMap, metrics } = ensureClient(memberId);
      if (!unitMap.has(s.unitId)) {
        unitMap.set(s.unitId, {
          unitId: s.unitId,
          unitCode: s.unitCode,
          status: s.unitStatus,
          isJoint: joint,
        });
      } else if (joint) {
        unitMap.get(s.unitId)!.isJoint = true;
      }
      if (s.status === "ACTIVE") {
        metrics.soldUnitsCount += 1;
        metrics.totalValue += parseDecimal(s.salePrice);
        metrics.totalPaid += parseDecimal(s.salePrice);
      }
    }
  }

  const allAssembled: CustomerListItem[] = clientRows.map((c) => {
    const unitMap = unitMapByClient.get(c.id);
    const metrics = metricsByClient.get(c.id) ?? {
      activeBookingsCount: 0,
      activeReservationsCount: 0,
      soldUnitsCount: 0,
      totalValue: 0n,
      totalPaid: 0n,
    };
    const overdue = overdueByClient.get(c.id) ?? { count: 0, amount: 0n };
    const balance = clampZero(metrics.totalValue - metrics.totalPaid);

    return {
      id: c.id,
      title: c.title,
      fullName: c.fullName,
      relationPrefix: c.relationPrefix,
      relationName: c.relationName,
      cnic: c.cnic,
      phone: c.phone,
      email: c.email,
      photoUrl: null,
      units: unitMap ? [...unitMap.values()] : [],
      activeBookingsCount: metrics.activeBookingsCount,
      activeReservationsCount: metrics.activeReservationsCount,
      soldUnitsCount: metrics.soldUnitsCount,
      totalValue: formatDecimal(metrics.totalValue),
      totalPaid: formatDecimal(metrics.totalPaid),
      balance: formatDecimal(balance),
      overdueCount: overdue.count,
      overdueAmount: formatDecimal(overdue.amount),
      createdAt: c.createdAt,
    };
  });

  const counts = {
    all: allAssembled.length,
    overdue: allAssembled.filter((c) => c.overdueCount > 0).length,
    booked: allAssembled.filter((c) => c.activeBookingsCount > 0).length,
    reserved: allAssembled.filter((c) => c.activeReservationsCount > 0).length,
    sold: allAssembled.filter((c) => c.soldUnitsCount > 0).length,
  };

  const matchesFilter = (item: CustomerListItem, filter: CustomerFilter) => {
    switch (filter) {
      case "overdue":
        return item.overdueCount > 0;
      case "booked":
        return item.activeBookingsCount > 0;
      case "reserved":
        return item.activeReservationsCount > 0;
      case "sold":
        return item.soldUnitsCount > 0;
      default:
        return true;
    }
  };

  const filtered = allAssembled.filter((item) => matchesFilter(item, input.filter));
  const total = filtered.length;
  const start = (input.page - 1) * input.pageSize;
  const pageItems = filtered.slice(start, start + input.pageSize);

  // Batch-sign thumbnail URLs only for the visible page
  if (pageItems.length > 0) {
    const pageClientIds = pageItems.map((c) => c.id);
    const photoDocs = await db
      .select({
        id: clientDocuments.id,
        clientId: clientDocuments.clientId,
        docType: clientDocuments.docType,
        storagePath: clientDocuments.storagePath,
        mimeType: clientDocuments.mimeType,
      })
      .from(clientDocuments)
      .where(
        and(
          inArray(clientDocuments.clientId, pageClientIds),
          eq(clientDocuments.ownerType, "CLIENT"),
          inArray(clientDocuments.docType, ["PHOTO", "LIVE_PHOTO"]),
          isNull(clientDocuments.replacedAt),
        ),
      );

    if (photoDocs.length > 0) {
      // Pick one preferred photo per client (PHOTO > LIVE_PHOTO)
      const chosenByClient = new Map<string, (typeof photoDocs)[number]>();
      for (const doc of photoDocs) {
        const existing = chosenByClient.get(doc.clientId);
        if (!existing || (existing.docType !== "PHOTO" && doc.docType === "PHOTO")) {
          chosenByClient.set(doc.clientId, doc);
        }
      }
      const chosenDocs = [...chosenByClient.values()];
      try {
        const signed = await signDocumentUrls(chosenDocs);
        const urlByDocId = new Map(signed.map((s) => [s.id, s.previewUrl ?? s.fullUrl]));
        for (const item of pageItems) {
          const doc = chosenByClient.get(item.id);
          if (doc) {
            item.photoUrl = urlByDocId.get(doc.id) ?? null;
          }
        }
      } catch (err) {
        logger.warn({ err }, "Failed to sign customer list thumbnails");
      }
    }
  }

  return {
    items: pageItems,
    total,
    page: input.page,
    pageSize: input.pageSize,
    counts,
  };
}

export async function getCustomerProfile(
  clientId: string,
): Promise<CustomerProfileData | null> {
  if (!UUID_REGEX.test(clientId)) {
    return null;
  }

  const [clientRow] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);

  if (!clientRow) {
    return null;
  }

  const now = new Date();

  const [partyBookingLinks, partySaleLinks] = await Promise.all([
    db
      .select({ bookingId: bookingParties.bookingId })
      .from(bookingParties)
      .where(eq(bookingParties.clientId, clientId)),
    db
      .select({ saleId: saleParties.saleId })
      .from(saleParties)
      .where(eq(saleParties.clientId, clientId)),
  ]);
  const partyBookingIds = [...new Set(partyBookingLinks.map((row) => row.bookingId))];
  const partySaleIds = [...new Set(partySaleLinks.map((row) => row.saleId))];
  const bookingWhere =
    partyBookingIds.length > 0
      ? or(eq(bookings.clientId, clientId), inArray(bookings.id, partyBookingIds))
      : eq(bookings.clientId, clientId);
  const saleWhere =
    partySaleIds.length > 0
      ? or(eq(sales.clientId, clientId), inArray(sales.id, partySaleIds))
      : eq(sales.clientId, clientId);
  const invoiceWhere =
    partyBookingIds.length > 0
      ? or(eq(invoices.clientId, clientId), inArray(invoices.bookingId, partyBookingIds))
      : eq(invoices.clientId, clientId);
  const agreementFilters = [eq(agreements.clientId, clientId)];
  if (partyBookingIds.length > 0) {
    agreementFilters.push(inArray(agreements.bookingId, partyBookingIds));
  }
  if (partySaleIds.length > 0) {
    agreementFilters.push(inArray(agreements.saleId, partySaleIds));
  }
  const agreementWhere =
    agreementFilters.length === 1 ? agreementFilters[0] : or(...agreementFilters);

  const [
    kinRows,
    bookingRows,
    reservationRows,
    saleRows,
    invoiceRows,
    agreementRows,
    docRows,
    ledgerReport,
  ] = await Promise.all([
    db
      .select()
      .from(nextOfKin)
      .where(eq(nextOfKin.clientId, clientId))
      .orderBy(desc(nextOfKin.createdAt)),
    db
      .select({
        id: bookings.id,
        bookingNo: bookings.bookingNo,
        applicationFormNo: bookings.applicationFormNo,
        registrationNo: bookings.registrationNo,
        unitId: bookings.unitId,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        unitStatus: units.status,
        unitVersion: units.version,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        plan: bookings.plan,
        installmentCount: bookings.installmentCount,
        netPrice: bookings.netPrice,
        downPayment: bookings.downPayment,
        paidTotal: bookings.paidTotal,
        surchargeExempt: bookings.surchargeExempt,
        status: bookings.status,
        startDate: bookings.startDate,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(units, eq(bookings.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .where(bookingWhere)
      .orderBy(desc(bookings.createdAt)),
    db
      .select({
        id: reservations.id,
        unitId: reservations.unitId,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        unitStatus: units.status,
        unitVersion: units.version,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        status: reservations.status,
        tokenAmount: reservations.tokenAmount,
        targetDownPayment: reservations.targetDownPayment,
        tokenReceiptNo: reservations.tokenReceiptNo,
        startAt: reservations.startAt,
        expiresAt: reservations.expiresAt,
        durationDays: reservations.durationDays,
        createdAt: reservations.createdAt,
      })
      .from(reservations)
      .innerJoin(units, eq(reservations.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .where(eq(reservations.clientId, clientId))
      .orderBy(desc(reservations.createdAt)),
    db
      .select({
        id: sales.id,
        unitId: sales.unitId,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        unitStatus: units.status,
        unitVersion: units.version,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        registrationNo: sales.registrationNo,
        applicationFormNo: sales.applicationFormNo,
        salePrice: sales.salePrice,
        soldAt: sales.soldAt,
        status: sales.status,
        bookingId: sales.bookingId,
        paymentMethod: sales.paymentMethod,
      })
      .from(sales)
      .innerJoin(units, eq(sales.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .where(saleWhere)
      .orderBy(desc(sales.soldAt)),
    db
      .select({
        id: invoices.id,
        invoiceNo: invoices.invoiceNo,
        unitId: invoices.unitId,
        unitCode: units.unitCode,
        bookingId: invoices.bookingId,
        reservationId: invoices.reservationId,
        category: invoices.category,
        title: invoices.title,
        installmentIds: invoices.installmentIds,
        amountDue: invoices.amountDue,
        principalAmount: invoices.principalAmount,
        surchargeAmount: invoices.surchargeAmount,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        status: invoices.status,
      })
      .from(invoices)
      .innerJoin(units, eq(invoices.unitId, units.id))
      .where(invoiceWhere)
      .orderBy(desc(invoices.issueDate)),
    db
      .select({
        id: agreements.id,
        agreementNo: agreements.agreementNo,
        unitId: agreements.unitId,
        unitCode: units.unitCode,
        bookingId: agreements.bookingId,
        saleId: agreements.saleId,
        status: agreements.status,
        agreementDate: agreements.agreementDate,
        signedStoragePath: agreements.signedStoragePath,
        signedFileName: agreements.signedFileName,
        signedUploadedAt: agreements.signedUploadedAt,
      })
      .from(agreements)
      .innerJoin(units, eq(agreements.unitId, units.id))
      .where(agreementWhere)
      .orderBy(desc(agreements.createdAt)),
    listCurrentDocumentsForClient(clientId),
    getClientLedgerReport(clientId, { preset: "all" }).catch((err) => {
      logger.warn({ err, clientId }, "Failed to load embedded client ledger");
      return null;
    }),
  ]);

  const bookingIds = bookingRows.map((b) => b.id);
  const reservationIds = reservationRows.map((r) => r.id);
  const saleIds = saleRows.map((s) => s.id);

  const [installmentRows, paymentRows, resPaymentRows, receiptRows] = await Promise.all([
    bookingIds.length > 0
      ? db
          .select()
          .from(installments)
          .where(inArray(installments.bookingId, bookingIds))
          .orderBy(installments.dueDate, installments.seq)
      : Promise.resolve([]),
    bookingIds.length > 0
      ? db
          .select()
          .from(payments)
          .where(inArray(payments.bookingId, bookingIds))
          .orderBy(desc(payments.paidAt))
      : Promise.resolve([]),
    reservationIds.length > 0
      ? db
          .select()
          .from(reservationPayments)
          .where(inArray(reservationPayments.reservationId, reservationIds))
          .orderBy(desc(reservationPayments.paidAt))
      : Promise.resolve([]),
    bookingIds.length > 0 || saleIds.length > 0
      ? db
          .select()
          .from(receipts)
          .where(
            bookingIds.length > 0 && saleIds.length > 0
              ? or(
                  inArray(receipts.bookingId, bookingIds),
                  inArray(receipts.saleId, saleIds),
                )
              : bookingIds.length > 0
                ? inArray(receipts.bookingId, bookingIds)
                : inArray(receipts.saleId, saleIds),
          )
          .orderBy(desc(receipts.createdAt))
      : Promise.resolve([]),
  ]);

  // Sign all current documents (photos + CNICs + kin docs) in one batch
  let documentUrls: SignedDocumentUrls[] = [];
  if (docRows.length > 0) {
    try {
      documentUrls = await signDocumentUrls(docRows);
    } catch (err) {
      logger.warn({ err, clientId }, "Failed to sign customer profile documents");
    }
  }
  const signedByDocId = new Map(documentUrls.map((u) => [u.id, u]));

  // Batch-sign uploaded signed agreement copies
  const agreementSignedUrlByPath = new Map<string, string>();
  const agreementPaths = agreementRows
    .map((a) => a.signedStoragePath)
    .filter((p): p is string => Boolean(p));
  if (agreementPaths.length > 0 && isStorageConfigured()) {
    try {
      const supabase = getSupabaseServer();
      const { data: signedList } = await supabase.storage
        .from(CLIENT_DOCUMENTS_BUCKET)
        .createSignedUrls(agreementPaths, SIGNED_READ_SECONDS);
      if (signedList) {
        for (const item of signedList) {
          if (item.path && item.signedUrl && !item.error) {
            agreementSignedUrlByPath.set(item.path, item.signedUrl);
          }
        }
      }
    } catch (err) {
      logger.warn({ err, clientId }, "Failed to sign customer agreement copies");
    }
  }

  const pickPhoto = (
    ownerType: "CLIENT" | "KIN",
    primary: DocumentType,
    fallback: DocumentType,
    kinId?: string,
  ) => {
    const match = (docType: DocumentType) =>
      docRows.find(
        (d) =>
          d.ownerType === ownerType &&
          d.docType === docType &&
          (ownerType === "CLIENT" || !kinId || d.kinId === kinId),
      );
    const chosen = match(primary) ?? match(fallback);
    if (!chosen) return { previewUrl: null, fullUrl: null };
    const signed = signedByDocId.get(chosen.id);
    return {
      previewUrl: signed?.previewUrl ?? signed?.fullUrl ?? null,
      fullUrl: signed?.fullUrl ?? signed?.previewUrl ?? null,
    };
  };

  const clientPhoto = pickPhoto("CLIENT", "PHOTO", "LIVE_PHOTO");

  // Index bookings, reservations, sales by id
  const bookingById = new Map(bookingRows.map((b) => [b.id, b]));
  const reservationById = new Map(reservationRows.map((r) => [r.id, r]));
  const saleById = new Map(saleRows.map((s) => [s.id, s]));

  // Build deduplicated Associated Units (priority: ACTIVE BOOKING > ACTIVE SALE > ACTIVE RESERVATION > HISTORICAL)
  const unitsMap = new Map<string, CustomerAssociatedUnit>();
  const activeSaleBookingIds = new Set(
    saleRows
      .filter((s) => s.status === "ACTIVE" && s.bookingId)
      .map((s) => s.bookingId as string),
  );

  for (const b of bookingRows) {
    if (b.status !== "ACTIVE") continue;
    const net = parseDecimal(b.netPrice);
    const paid = parseDecimal(b.paidTotal);
    unitsMap.set(b.unitId, {
      unitId: b.unitId,
      unitCode: b.unitCode,
      unitNumber: b.unitNumber,
      floorName: b.floorName,
      blockName: b.blockName,
      categoryName: b.categoryName,
      netAreaSqft: b.netAreaSqft,
      grossAreaSqft: b.grossAreaSqft,
      unitStatus: b.unitStatus,
      relationship: "BOOKED",
      relationshipLabel: `Booking ${b.bookingNo}`,
      primaryHref: `/bookings/${b.id}`,
      totalPrice: b.netPrice,
      paidAmount: b.paidTotal,
      balance: formatDecimal(clampZero(net - paid)),
      bookingId: b.id,
      bookingNo: b.bookingNo,
    });
  }

  for (const s of saleRows) {
    if (s.status !== "ACTIVE" || unitsMap.has(s.unitId)) continue;
    unitsMap.set(s.unitId, {
      unitId: s.unitId,
      unitCode: s.unitCode,
      unitNumber: s.unitNumber,
      floorName: s.floorName,
      blockName: s.blockName,
      categoryName: s.categoryName,
      netAreaSqft: s.netAreaSqft,
      grossAreaSqft: s.grossAreaSqft,
      unitStatus: s.unitStatus,
      relationship: "SOLD",
      relationshipLabel: `Sold (${s.registrationNo})`,
      primaryHref: `/sold/${s.id}`,
      totalPrice: s.salePrice,
      paidAmount: s.salePrice,
      balance: "0.00",
      saleId: s.id,
    });
  }

  for (const r of reservationRows) {
    if (r.status !== "ACTIVE" || unitsMap.has(r.unitId)) continue;
    unitsMap.set(r.unitId, {
      unitId: r.unitId,
      unitCode: r.unitCode,
      unitNumber: r.unitNumber,
      floorName: r.floorName,
      blockName: r.blockName,
      categoryName: r.categoryName,
      netAreaSqft: r.netAreaSqft,
      grossAreaSqft: r.grossAreaSqft,
      unitStatus: r.unitStatus,
      relationship: "RESERVED",
      relationshipLabel: "Active Reservation",
      primaryHref: `/reservations/${r.id}`,
      totalPrice: r.targetDownPayment ?? r.tokenAmount,
      paidAmount: r.tokenAmount,
      balance: formatDecimal(
        clampZero(
          parseDecimal(r.targetDownPayment ?? r.tokenAmount) -
            parseDecimal(r.tokenAmount),
        ),
      ),
      reservationId: r.id,
    });
  }

  // Historical / completed / cancelled units
  for (const b of bookingRows) {
    if (unitsMap.has(b.unitId)) continue;
    const net = parseDecimal(b.netPrice);
    const paid = parseDecimal(b.paidTotal);
    unitsMap.set(b.unitId, {
      unitId: b.unitId,
      unitCode: b.unitCode,
      unitNumber: b.unitNumber,
      floorName: b.floorName,
      blockName: b.blockName,
      categoryName: b.categoryName,
      netAreaSqft: b.netAreaSqft,
      grossAreaSqft: b.grossAreaSqft,
      unitStatus: b.unitStatus,
      relationship: b.status === "COMPLETED" ? "SOLD" : "HISTORICAL",
      relationshipLabel: `${b.bookingNo} (${b.status})`,
      primaryHref: `/bookings/${b.id}`,
      totalPrice: b.netPrice,
      paidAmount: b.paidTotal,
      balance: formatDecimal(clampZero(net - paid)),
      bookingId: b.id,
      bookingNo: b.bookingNo,
    });
  }

  for (const r of reservationRows) {
    if (unitsMap.has(r.unitId)) continue;
    unitsMap.set(r.unitId, {
      unitId: r.unitId,
      unitCode: r.unitCode,
      unitNumber: r.unitNumber,
      floorName: r.floorName,
      blockName: r.blockName,
      categoryName: r.categoryName,
      netAreaSqft: r.netAreaSqft,
      grossAreaSqft: r.grossAreaSqft,
      unitStatus: r.unitStatus,
      relationship: "HISTORICAL",
      relationshipLabel: `Reservation (${r.status})`,
      primaryHref: `/reservations/${r.id}`,
      totalPrice: r.tokenAmount,
      paidAmount: r.tokenAmount,
      balance: "0.00",
      reservationId: r.id,
    });
  }

  for (const s of saleRows) {
    if (unitsMap.has(s.unitId)) continue;
    unitsMap.set(s.unitId, {
      unitId: s.unitId,
      unitCode: s.unitCode,
      unitNumber: s.unitNumber,
      floorName: s.floorName,
      blockName: s.blockName,
      categoryName: s.categoryName,
      netAreaSqft: s.netAreaSqft,
      grossAreaSqft: s.grossAreaSqft,
      unitStatus: s.unitStatus,
      relationship: "HISTORICAL",
      relationshipLabel: `Sale (${s.status})`,
      primaryHref: `/sold/${s.id}`,
      totalPrice: s.salePrice,
      paidAmount: s.salePrice,
      balance: "0.00",
      saleId: s.id,
    });
  }

  const assignorTransferLinks = await db
    .select({ transferId: unitTransferAssignors.transferId })
    .from(unitTransferAssignors)
    .where(eq(unitTransferAssignors.clientId, clientId));
  const assignorTransferIds = [
    ...new Set(assignorTransferLinks.map((r) => r.transferId)),
  ];
  const transferredOutWhere =
    assignorTransferIds.length > 0
      ? and(
          eq(unitTransfers.status, "COMPLETED"),
          or(
            eq(unitTransfers.fromClientId, clientId),
            inArray(unitTransfers.id, assignorTransferIds),
          ),
        )
      : and(
          eq(unitTransfers.fromClientId, clientId),
          eq(unitTransfers.status, "COMPLETED"),
        );

  const transferredOut = await db
    .select({
      transfer: unitTransfers,
      unitCode: units.unitCode,
      unitNumber: units.unitNumber,
      floorName: floors.name,
      blockName: blocks.name,
      categoryName: categories.name,
      netAreaSqft: units.netAreaSqft,
      grossAreaSqft: units.grossAreaSqft,
      unitStatus: units.status,
    })
    .from(unitTransfers)
    .innerJoin(units, eq(unitTransfers.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .innerJoin(blocks, eq(floors.blockId, blocks.id))
    .innerJoin(categories, eq(units.categoryId, categories.id))
    .where(transferredOutWhere);

  for (const row of transferredOut) {
    if (unitsMap.has(row.transfer.unitId)) continue;
    unitsMap.set(row.transfer.unitId, {
      unitId: row.transfer.unitId,
      unitCode: row.unitCode,
      unitNumber: row.unitNumber,
      floorName: row.floorName,
      blockName: row.blockName,
      categoryName: row.categoryName,
      netAreaSqft: row.netAreaSqft,
      grossAreaSqft: row.grossAreaSqft,
      unitStatus: row.unitStatus,
      relationship: "HISTORICAL",
      relationshipLabel: `Transferred out (${row.transfer.transferNo})`,
      primaryHref: `/transfers/${row.transfer.id}`,
      totalPrice: row.transfer.frozenNetPricePkr ?? "0.00",
      paidAmount: row.transfer.frozenPaidTotalPkr ?? "0.00",
      balance: "0.00",
      bookingId: row.transfer.bookingId ?? undefined,
      saleId: row.transfer.saleId ?? undefined,
    });
  }

  const associatedUnits = [...unitsMap.values()];
  const bookingIdsForParties = associatedUnits
    .map((u) => u.bookingId)
    .filter((id): id is string => Boolean(id));
  const saleIdsForParties = associatedUnits
    .map((u) => u.saleId)
    .filter((id): id is string => Boolean(id));
  const [bookingPartyMap, salePartyMap] = await Promise.all([
    listBookingPartiesByIds(bookingIdsForParties),
    listSalePartiesByIds(saleIdsForParties),
  ]);
  for (const unit of associatedUnits) {
    const parties =
      (unit.bookingId ? bookingPartyMap.get(unit.bookingId) : undefined) ??
      (unit.saleId ? salePartyMap.get(unit.saleId) : undefined) ??
      [];
    if (!isJointDeal(parties)) continue;
    const others = parties
      .filter((p) => p.client.id !== clientId)
      .map((p) => p.client.fullName);
    unit.isJoint = true;
    unit.jointWith = formatJointNames(others);
    unit.relationshipLabel = `${unit.relationshipLabel} · Joint`;
  }

  // Index non-voided payments & down-payment receipts by receiptNo for installment row actions
  const receiptByNo = new Map<string, CustomerInstallmentLinkedReceipt>();
  for (const p of paymentRows) {
    if (p.isVoided) continue;
    receiptByNo.set(p.receiptNo.trim(), {
      id: p.id,
      receiptNo: p.receiptNo,
      amount: p.amount,
      paidAt: p.paidAt,
      source: "payment",
    });
  }
  for (const rec of receiptRows) {
    const key = rec.receiptNo.trim();
    if (receiptByNo.has(key)) continue;
    if (rec.bookingId) {
      const b = bookingById.get(rec.bookingId);
      receiptByNo.set(key, {
        id: rec.bookingId,
        receiptNo: rec.receiptNo,
        amount: b?.downPayment ?? "0.00",
        paidAt: rec.createdAt,
        source: "down-payment",
      });
    }
  }

  // Index latest non-cancelled invoice per installmentId (invoiceRows is ordered by issueDate DESC)
  const invoiceByInstallmentId = new Map<string, CustomerInstallmentLinkedInvoice>();
  for (const inv of invoiceRows) {
    if (inv.status === "CANCELLED") continue;
    const ids = Array.isArray(inv.installmentIds) ? inv.installmentIds : [];
    for (const instId of ids) {
      if (!invoiceByInstallmentId.has(instId)) {
        invoiceByInstallmentId.set(instId, {
          id: inv.id,
          invoiceNo: inv.invoiceNo,
          title: inv.title,
          amountDue: inv.amountDue,
          dueDate: inv.dueDate,
          status: inv.status,
        });
      }
    }
  }

  // Build installments
  const allInstallments: CustomerInstallmentRow[] = installmentRows.map((inst) => {
    const b = bookingById.get(inst.bookingId);
    const amountPaisa = parseDecimal(inst.amount);
    const paidPaisa = parseDecimal(inst.paidAmount);
    const remainingPaisa = clampZero(amountPaisa - paidPaisa);
    const isOpen =
      inst.status === "PENDING" || inst.status === "PARTIAL" || inst.status === "OVERDUE";
    const isOverdue =
      b?.status === "ACTIVE" &&
      isOpen &&
      remainingPaisa > 0n &&
      (inst.status === "OVERDUE" || isDueDatePassed(inst.dueDate, now));

    const linkedReceipts: CustomerInstallmentLinkedReceipt[] = [];
    if (inst.receiptNos) {
      const seen = new Set<string>();
      for (const rawNo of inst.receiptNos.split(",")) {
        const trimmed = rawNo.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        const match = receiptByNo.get(trimmed);
        if (match) linkedReceipts.push(match);
      }
    }

    return {
      id: inst.id,
      bookingId: inst.bookingId,
      bookingNo: b?.bookingNo ?? "—",
      bookingStatus: b?.status ?? "ACTIVE",
      unitId: b?.unitId ?? "",
      unitCode: b?.unitCode ?? "—",
      seq: inst.seq,
      type: inst.type,
      label: inst.label,
      dueDate: inst.dueDate,
      amount: inst.amount,
      paidAmount: inst.paidAmount,
      remainingAmount: formatDecimal(remainingPaisa),
      status: isOverdue ? "OVERDUE" : inst.status,
      paidAt: inst.paidAt,
      receiptNos: inst.receiptNos,
      surchargeWaived: inst.surchargeWaived,
      surchargeWaivedAmount: inst.surchargeWaivedAmount,
      surchargePaidAmount: inst.surchargePaidAmount,
      linkedReceipts,
      linkedInvoice: invoiceByInstallmentId.get(inst.id) ?? null,
      isOverdue,
      daysOverdue: isOverdue ? computeDaysOverdue(inst.dueDate, now) : 0,
    };
  });

  const overdueInstallments = allInstallments.filter((i) => i.isOverdue);
  const upcomingInstallments = allInstallments.filter(
    (i) =>
      i.bookingStatus === "ACTIVE" &&
      !i.isOverdue &&
      (i.status === "PENDING" || i.status === "PARTIAL") &&
      parseDecimal(i.remainingAmount) > 0n,
  );

  // Build unified payments & receipts list
  const seenReceiptNos = new Set<string>();
  const paymentsAndReceipts: CustomerReceiptPaymentRow[] = [];

  for (const p of paymentRows) {
    const b = bookingById.get(p.bookingId);
    seenReceiptNos.add(p.receiptNo);
    paymentsAndReceipts.push({
      id: p.id,
      source: "BOOKING_PAYMENT",
      voucherSource: "payment",
      voucherId: p.id,
      receiptNo: p.receiptNo,
      unitCode: b?.unitCode ?? "—",
      category: p.category as PaymentCategory,
      method: p.method,
      amount: p.amount,
      surchargeAmount: p.surchargeAmount,
      paidAt: p.paidAt,
      isVoided: p.isVoided,
      referenceHref: `/bookings/${p.bookingId}`,
    });
  }

  for (const rp of resPaymentRows) {
    const r = reservationById.get(rp.reservationId);
    seenReceiptNos.add(rp.receiptNo);
    paymentsAndReceipts.push({
      id: rp.id,
      source: "RESERVATION_PAYMENT",
      voucherSource: "token",
      voucherId: rp.id,
      receiptNo: rp.receiptNo,
      unitCode: r?.unitCode ?? "—",
      category: rp.paymentType,
      method: rp.method,
      amount: rp.amount,
      surchargeAmount: "0.00",
      paidAt: rp.paidAt,
      isVoided: rp.isVoided,
      referenceHref: `/reservations/${rp.reservationId}`,
    });
  }

  for (const rec of receiptRows) {
    if (seenReceiptNos.has(rec.receiptNo)) continue;
    const b = rec.bookingId ? bookingById.get(rec.bookingId) : undefined;
    const s = rec.saleId ? saleById.get(rec.saleId) : undefined;
    paymentsAndReceipts.push({
      id: rec.id,
      source: "RECEIPT",
      voucherSource: rec.bookingId ? "down-payment" : rec.saleId ? "sale" : null,
      voucherId: rec.bookingId ?? rec.saleId ?? null,
      receiptNo: rec.receiptNo,
      unitCode: b?.unitCode ?? s?.unitCode ?? "—",
      category: rec.type,
      method: s?.paymentMethod ?? null,
      amount: b?.downPayment ?? s?.salePrice ?? "0.00",
      surchargeAmount: "0.00",
      paidAt: rec.createdAt,
      isVoided: false,
      referenceHref: rec.bookingId
        ? `/bookings/${rec.bookingId}`
        : rec.saleId
          ? `/sold/${rec.saleId}`
          : "/billing",
    });
  }

  paymentsAndReceipts.sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());

  // Compute summary metrics across active portfolio
  let totalValue = 0n;
  let totalPaid = 0n;

  for (const b of bookingRows) {
    if (b.status === "ACTIVE") {
      totalValue += parseDecimal(b.netPrice);
      totalPaid += parseDecimal(b.paidTotal);
    } else if (b.status === "COMPLETED" && !activeSaleBookingIds.has(b.id)) {
      totalValue += parseDecimal(b.netPrice);
      totalPaid += parseDecimal(b.paidTotal);
    }
  }
  for (const s of saleRows) {
    if (s.status === "ACTIVE") {
      totalValue += parseDecimal(s.salePrice);
      totalPaid += parseDecimal(s.salePrice);
    }
  }
  for (const r of reservationRows) {
    if (r.status === "ACTIVE") {
      totalPaid += parseDecimal(r.tokenAmount);
    }
  }

  const overdueAmount = overdueInstallments.reduce(
    (sum, item) => sum + parseDecimal(item.remainingAmount),
    0n,
  );

  // Build BookingScheduleDetail for active bookings so RecordPaymentDialog works inline
  const activeBookingSchedules: BookingScheduleDetail[] = bookingRows
    .filter((b) => b.status === "ACTIVE")
    .map((b) => {
      const net = parseDecimal(b.netPrice);
      const paid = parseDecimal(b.paidTotal);
      const balance = clampZero(net - paid);
      const paidPercent =
        net > 0n ? Math.min(100, Math.round((Number(paid) / Number(net)) * 100)) : 0;

      const bInsts = allInstallments.filter((i) => i.bookingId === b.id);
      const nextUnpaid = bInsts.find(
        (i) => i.status === "PENDING" || i.status === "PARTIAL" || i.status === "OVERDUE",
      );
      const bOverdue = bInsts
        .filter((i) => i.isOverdue)
        .reduce((sum, i) => sum + parseDecimal(i.remainingAmount), 0n);

      const bPayments = paymentRows.filter((p) => p.bookingId === b.id);

      return {
        id: b.id,
        bookingNo: b.bookingNo,
        status: b.status,
        plan: b.plan,
        netPrice: b.netPrice,
        downPayment: b.downPayment,
        paidTotal: b.paidTotal,
        balance: formatDecimal(balance),
        paidPercent,
        surchargeExempt: b.surchargeExempt,
        startDate: b.startDate,
        nextDueDate: nextUnpaid?.dueDate ?? null,
        overdueAmount: formatDecimal(bOverdue),
        unit: {
          id: b.unitId,
          unitCode: b.unitCode,
          floorName: b.floorName,
          blockName: b.blockName,
          status: b.unitStatus,
          version: b.unitVersion,
        },
        schedule: bInsts.map((i) => ({
          id: i.id,
          seq: i.seq,
          label: i.label,
          type: i.type,
          dueDate: i.dueDate,
          amount: i.amount,
          paidAmount: i.paidAmount,
          balance: i.remainingAmount,
          status: i.status,
          paidAt: i.paidAt,
          receiptNos: i.receiptNos,
          surchargeWaived: i.surchargeWaived,
          surchargeWaivedAmount: i.surchargeWaivedAmount,
          surchargePaidAmount: i.surchargePaidAmount,
          isOverdue: i.isOverdue,
        })),
        payments: bPayments.map((p) => ({
          id: p.id,
          receiptNo: p.receiptNo,
          category: p.category,
          amount: p.amount,
          surchargeAmount: p.surchargeAmount,
          method: p.method,
          chequeNo: p.chequeNo,
          bank: p.bank,
          reference: p.reference,
          paidAt: p.paidAt,
          notes: p.notes,
          receiverName: null,
          isVoided: p.isVoided,
          voidedAt: p.voidedAt,
          voidedReason: p.voidedReason,
          proofPath: p.proofPath,
          proofMimeType: p.proofMimeType,
          proofUploadedAt: p.proofUploadedAt,
        })),
      };
    });

  return {
    client: {
      id: clientRow.id,
      title: clientRow.title,
      fullName: clientRow.fullName,
      relationPrefix: clientRow.relationPrefix,
      relationName: clientRow.relationName,
      cnic: clientRow.cnic,
      phone: clientRow.phone,
      phoneOffice: clientRow.phoneOffice,
      phoneRes: clientRow.phoneRes,
      mobile2: clientRow.mobile2,
      email: clientRow.email,
      homeAddress: clientRow.homeAddress,
      postalAddress: clientRow.postalAddress,
      createdAt: clientRow.createdAt,
      updatedAt: clientRow.updatedAt,
      photoUrl: clientPhoto.previewUrl,
      photoFullUrl: clientPhoto.fullUrl,
    },
    nextOfKin: kinRows.map((k) => {
      const kp = pickPhoto("KIN", "KIN_PHOTO", "KIN_LIVE_PHOTO", k.id);
      return {
        id: k.id,
        name: k.name,
        relationPrefix: k.relationPrefix,
        relationName: k.relationName,
        relation: k.relation,
        cnic: k.cnic,
        phone: k.phone,
        address: k.address,
        photoUrl: kp.previewUrl,
      };
    }),
    summary: {
      totalUnits: associatedUnits.length,
      activeUnits: associatedUnits.filter((u) => u.relationship !== "HISTORICAL").length,
      totalValue: formatDecimal(totalValue),
      totalPaid: formatDecimal(totalPaid),
      outstandingBalance: formatDecimal(clampZero(totalValue - totalPaid)),
      overdueAmount: formatDecimal(overdueAmount),
      overdueCount: overdueInstallments.length,
      upcomingCount: upcomingInstallments.length,
    },
    associatedUnits,
    activeBookingSchedules,
    overdueInstallments,
    upcomingInstallments,
    allInstallments,
    bookings: bookingRows.map((b) => {
      const net = parseDecimal(b.netPrice);
      const paid = parseDecimal(b.paidTotal);
      const paidPercent =
        net > 0n ? Math.min(100, Math.round((Number(paid) / Number(net)) * 100)) : 0;
      return {
        id: b.id,
        bookingNo: b.bookingNo,
        applicationFormNo: b.applicationFormNo,
        registrationNo: b.registrationNo,
        unitId: b.unitId,
        unitCode: b.unitCode,
        floorName: b.floorName,
        plan: b.plan,
        installmentCount: b.installmentCount,
        netPrice: b.netPrice,
        downPayment: b.downPayment,
        paidTotal: b.paidTotal,
        balance: formatDecimal(clampZero(net - paid)),
        paidPercent,
        status: b.status,
        startDate: b.startDate,
        createdAt: b.createdAt,
      };
    }),
    reservations: reservationRows.map((r) => ({
      id: r.id,
      unitId: r.unitId,
      unitCode: r.unitCode,
      floorName: r.floorName,
      status: r.status,
      tokenAmount: r.tokenAmount,
      targetDownPayment: r.targetDownPayment,
      tokenReceiptNo: r.tokenReceiptNo,
      startAt: r.startAt,
      expiresAt: r.expiresAt,
      durationDays: r.durationDays,
      createdAt: r.createdAt,
    })),
    sales: saleRows.map((s) => ({
      id: s.id,
      unitId: s.unitId,
      unitCode: s.unitCode,
      floorName: s.floorName,
      registrationNo: s.registrationNo,
      applicationFormNo: s.applicationFormNo,
      salePrice: s.salePrice,
      soldAt: s.soldAt,
      status: s.status,
      bookingId: s.bookingId,
      paymentMethod: s.paymentMethod,
    })),
    invoices: invoiceRows,
    paymentsAndReceipts,
    agreements: agreementRows.map((a) => ({
      id: a.id,
      agreementNo: a.agreementNo,
      unitId: a.unitId,
      unitCode: a.unitCode,
      bookingId: a.bookingId,
      saleId: a.saleId,
      status: a.status,
      agreementDate: a.agreementDate,
      signedFileName: a.signedFileName,
      signedUploadedAt: a.signedUploadedAt,
      hasSignedCopy: Boolean(a.signedStoragePath),
      signedDownloadUrl: a.signedStoragePath
        ? (agreementSignedUrlByPath.get(a.signedStoragePath) ?? null)
        : null,
    })),
    documents: docRows.map((d) => ({
      id: d.id,
      ownerType: d.ownerType,
      docType: d.docType,
      mimeType: d.mimeType,
      kinId: d.kinId,
    })),
    documentUrls,
    ledger: ledgerReport,
  };
}

export async function getClientPrefill(clientId: string) {
  if (!UUID_REGEX.test(clientId)) {
    return null;
  }

  const [clientRow] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);

  if (!clientRow) {
    return null;
  }

  const [kinRow] = await db
    .select()
    .from(nextOfKin)
    .where(eq(nextOfKin.clientId, clientId))
    .orderBy(desc(nextOfKin.createdAt))
    .limit(1);

  const normalizeTitle = (val: string): "Mr" | "Mrs" | "Ms" =>
    val === "Mrs" || val === "Ms" ? val : "Mr";
  const normalizePrefix = (val: string): "S/O" | "D/O" | "W/O" =>
    val === "D/O" || val === "W/O" ? val : "S/O";

  return {
    clientId: clientRow.id,
    initialClient: {
      title: normalizeTitle(clientRow.title),
      fullName: clientRow.fullName,
      relationPrefix: normalizePrefix(clientRow.relationPrefix),
      relationName: clientRow.relationName,
      cnic: clientRow.cnic,
      phone: clientRow.phone,
      phoneOffice: clientRow.phoneOffice ?? "",
      phoneRes: clientRow.phoneRes ?? "",
      mobile2: clientRow.mobile2 ?? "",
      email: clientRow.email ?? "",
      homeAddress: clientRow.homeAddress,
      postalAddress: clientRow.postalAddress,
    },
    initialNextOfKin: kinRow
      ? {
          name: kinRow.name,
          relationPrefix: normalizePrefix(kinRow.relationPrefix),
          relationName: kinRow.relationName,
          relation: kinRow.relation,
          cnic: kinRow.cnic ?? "",
          phone: kinRow.phone,
          address: kinRow.address ?? "",
        }
      : undefined,
  };
}
