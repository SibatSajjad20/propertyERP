import "server-only";

import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema/auth";
import { categories, floors } from "@/db/schema/property";
import {
  agreements,
  bookingParties,
  bookings,
  clients,
  companySettings,
  invoices,
  payments,
  saleParties,
  sales,
} from "@/db/schema/sales";
import { unitTransferAssignors, unitTransfers } from "@/db/schema/transfers";
import { units } from "@/db/schema/units";
import { listBookingParties, listSaleParties } from "@/features/sales/parties";
import { formatDecimal, parseDecimal } from "@/lib/money";
import { DEFAULT_TRANSFER_FEE_PKR, OPEN_TRANSFER_STATUSES } from "./constants";

export async function getTransferFeeSetting(): Promise<string> {
  const [row] = await db
    .select({ transferFeePkr: companySettings.transferFeePkr })
    .from(companySettings)
    .limit(1);
  return row?.transferFeePkr ?? DEFAULT_TRANSFER_FEE_PKR;
}

export type TransferableUnit = {
  unitId: string;
  unitCode: string;
  floorName: string;
  categoryName: string;
  relationship: "BOOKED" | "SOLD";
  bookingId: string | null;
  bookingNo: string | null;
  saleId: string | null;
  listPrice: string;
  netPrice: string;
  paidTotal: string;
  balance: string;
  originalAgreementNo: string | null;
  originalAgreementDate: Date | null;
  openTransferId: string | null;
  openTransferNo: string | null;
  parties: Array<{
    clientId: string;
    title: string;
    fullName: string;
    relationPrefix: string;
    relationName: string;
    cnic: string;
    homeAddress: string;
  }>;
};

export async function listTransferableUnitsForClient(
  clientId: string,
): Promise<TransferableUnit[]> {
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
  const partyBookingIds = [...new Set(partyBookingLinks.map((r) => r.bookingId))];
  const partySaleIds = [...new Set(partySaleLinks.map((r) => r.saleId))];
  const bookingWhere =
    partyBookingIds.length > 0
      ? or(eq(bookings.clientId, clientId), inArray(bookings.id, partyBookingIds))
      : eq(bookings.clientId, clientId);
  const saleWhere =
    partySaleIds.length > 0
      ? or(eq(sales.clientId, clientId), inArray(sales.id, partySaleIds))
      : eq(sales.clientId, clientId);

  const bookingRows = await db
    .select({
      bookingId: bookings.id,
      bookingNo: bookings.bookingNo,
      clientId: bookings.clientId,
      unitId: units.id,
      unitCode: units.unitCode,
      floorName: floors.name,
      categoryName: categories.name,
      listPrice: bookings.listPrice,
      netPrice: bookings.netPrice,
      paidTotal: bookings.paidTotal,
      status: bookings.status,
      createdAt: bookings.createdAt,
    })
    .from(bookings)
    .innerJoin(units, eq(bookings.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .innerJoin(categories, eq(units.categoryId, categories.id))
    .where(and(bookingWhere, inArray(bookings.status, ["ACTIVE", "COMPLETED"])));

  const saleRows = await db
    .select({
      saleId: sales.id,
      bookingId: sales.bookingId,
      clientId: sales.clientId,
      unitId: units.id,
      unitCode: units.unitCode,
      floorName: floors.name,
      categoryName: categories.name,
      salePrice: sales.salePrice,
      soldAt: sales.soldAt,
    })
    .from(sales)
    .innerJoin(units, eq(sales.unitId, units.id))
    .innerJoin(floors, eq(units.floorId, floors.id))
    .innerJoin(categories, eq(units.categoryId, categories.id))
    .where(and(saleWhere, eq(sales.status, "ACTIVE")));

  const unitIds = [
    ...new Set([...bookingRows.map((b) => b.unitId), ...saleRows.map((s) => s.unitId)]),
  ];
  const openRows =
    unitIds.length === 0
      ? []
      : await db
          .select({
            id: unitTransfers.id,
            transferNo: unitTransfers.transferNo,
            unitId: unitTransfers.unitId,
          })
          .from(unitTransfers)
          .where(
            and(
              inArray(unitTransfers.unitId, unitIds),
              inArray(unitTransfers.status, [...OPEN_TRANSFER_STATUSES]),
            ),
          );
  const openByUnit = new Map(openRows.map((r) => [r.unitId, r]));

  const result: TransferableUnit[] = [];
  const seen = new Set<string>();

  for (const b of bookingRows) {
    if (seen.has(b.unitId)) continue;
    const parties = await listBookingParties(b.bookingId);
    const isParty =
      b.clientId === clientId || parties.some((p) => p.client.id === clientId);
    if (!isParty) continue;
    seen.add(b.unitId);
    const sale = saleRows.find((s) => s.unitId === b.unitId);
    const agrWhere = sale
      ? or(eq(agreements.bookingId, b.bookingId), eq(agreements.saleId, sale.saleId))
      : eq(agreements.bookingId, b.bookingId);
    const [agr] = await db
      .select({
        agreementNo: agreements.agreementNo,
        agreementDate: agreements.agreementDate,
      })
      .from(agreements)
      .where(agrWhere)
      .limit(1);
    const net = parseDecimal(b.netPrice);
    const paid = parseDecimal(b.paidTotal);
    const open = openByUnit.get(b.unitId);
    result.push({
      unitId: b.unitId,
      unitCode: b.unitCode,
      floorName: b.floorName,
      categoryName: b.categoryName,
      relationship: b.status === "COMPLETED" || sale ? "SOLD" : "BOOKED",
      bookingId: b.bookingId,
      bookingNo: b.bookingNo,
      saleId: sale?.saleId ?? null,
      listPrice: b.listPrice,
      netPrice: b.netPrice,
      paidTotal: b.paidTotal,
      balance: formatDecimal(net > paid ? net - paid : 0n),
      originalAgreementNo: agr?.agreementNo ?? null,
      originalAgreementDate: agr?.agreementDate ?? b.createdAt,
      openTransferId: open?.id ?? null,
      openTransferNo: open?.transferNo ?? null,
      parties: parties.map((p) => ({
        clientId: p.client.id,
        title: p.client.title,
        fullName: p.client.fullName,
        relationPrefix: p.client.relationPrefix,
        relationName: p.client.relationName,
        cnic: p.client.cnic,
        homeAddress: p.client.homeAddress,
      })),
    });
  }

  for (const s of saleRows) {
    if (seen.has(s.unitId)) continue;
    seen.add(s.unitId);
    const parties = await listSaleParties(s.saleId);
    const [agr] = await db
      .select({
        agreementNo: agreements.agreementNo,
        agreementDate: agreements.agreementDate,
      })
      .from(agreements)
      .where(eq(agreements.saleId, s.saleId))
      .limit(1);
    const open = openByUnit.get(s.unitId);
    result.push({
      unitId: s.unitId,
      unitCode: s.unitCode,
      floorName: s.floorName,
      categoryName: s.categoryName,
      relationship: "SOLD",
      bookingId: s.bookingId,
      bookingNo: null,
      saleId: s.saleId,
      listPrice: s.salePrice,
      netPrice: s.salePrice,
      paidTotal: s.salePrice,
      balance: "0.00",
      originalAgreementNo: agr?.agreementNo ?? null,
      originalAgreementDate: agr?.agreementDate ?? s.soldAt,
      openTransferId: open?.id ?? null,
      openTransferNo: open?.transferNo ?? null,
      parties: parties.map((p) => ({
        clientId: p.client.id,
        title: p.client.title,
        fullName: p.client.fullName,
        relationPrefix: p.client.relationPrefix,
        relationName: p.client.relationName,
        cnic: p.client.cnic,
        homeAddress: p.client.homeAddress,
      })),
    });
  }

  return result;
}

export type TransferListItem = {
  id: string;
  transferNo: string;
  status: (typeof unitTransfers.$inferSelect)["status"];
  unitId: string;
  unitCode: string;
  floorName: string;
  fromClientId: string;
  fromName: string;
  toClientId: string;
  toName: string;
  feeAmountPkr: string;
  submittedAt: Date;
  requestedByName: string | null;
};

export async function listTransfers(): Promise<TransferListItem[]> {
  const rows = await db
    .select({
      id: unitTransfers.id,
      transferNo: unitTransfers.transferNo,
      status: unitTransfers.status,
      unitId: unitTransfers.unitId,
      unitCode: unitTransfers.unitCodeSnapshot,
      floorName: unitTransfers.floorNameSnapshot,
      fromClientId: unitTransfers.fromClientId,
      fromName: clients.fullName,
      toClientId: unitTransfers.toClientId,
      toName: unitTransfers.toFullName,
      feeAmountPkr: unitTransfers.feeAmountPkr,
      submittedAt: unitTransfers.submittedAt,
      requestedByName: user.name,
    })
    .from(unitTransfers)
    .innerJoin(clients, eq(unitTransfers.fromClientId, clients.id))
    .leftJoin(user, eq(unitTransfers.requestedBy, user.id))
    .orderBy(desc(unitTransfers.createdAt));
  return rows;
}

export type TransferAssignorRow = typeof unitTransferAssignors.$inferSelect;

export type TransferDetail = {
  transfer: typeof unitTransfers.$inferSelect;
  assignors: TransferAssignorRow[];
  fromClient: typeof clients.$inferSelect;
  toClient: typeof clients.$inferSelect;
  requestedByName: string | null;
  approvedByName: string | null;
  completedByName: string | null;
  openInvoiceCount: number;
  previewListPricePkr: string;
  previewNetPricePkr: string;
  previewPaidTotalPkr: string;
  previewBalancePkr: string;
};

export async function getTransferDetail(id: string): Promise<TransferDetail | null> {
  const [row] = await db
    .select({
      transfer: unitTransfers,
      fromClient: clients,
    })
    .from(unitTransfers)
    .innerJoin(clients, eq(unitTransfers.fromClientId, clients.id))
    .where(eq(unitTransfers.id, id))
    .limit(1);
  if (!row) return null;

  const [toClient] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, row.transfer.toClientId))
    .limit(1);
  if (!toClient) return null;

  const assignors = await db
    .select()
    .from(unitTransferAssignors)
    .where(eq(unitTransferAssignors.transferId, id))
    .orderBy(asc(unitTransferAssignors.sortOrder));

  const actorIds = [
    row.transfer.requestedBy,
    row.transfer.approvedBy,
    row.transfer.completedBy,
  ].filter((v): v is string => Boolean(v));
  const actors =
    actorIds.length === 0
      ? []
      : await db
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(inArray(user.id, actorIds));
  const actorById = new Map(actors.map((a) => [a.id, a.name]));

  let openInvoiceCount = 0;
  let previewListPricePkr = row.transfer.frozenListPricePkr ?? "0.00";
  let previewNetPricePkr = row.transfer.frozenNetPricePkr ?? "0.00";
  let previewPaidTotalPkr = row.transfer.frozenPaidTotalPkr ?? "0.00";
  if (row.transfer.bookingId) {
    const [booking] = await db
      .select({
        listPrice: bookings.listPrice,
        netPrice: bookings.netPrice,
        paidTotal: bookings.paidTotal,
      })
      .from(bookings)
      .where(eq(bookings.id, row.transfer.bookingId))
      .limit(1);
    if (booking && !row.transfer.frozenNetPricePkr) {
      previewListPricePkr = booking.listPrice;
      previewNetPricePkr = booking.netPrice;
      previewPaidTotalPkr = booking.paidTotal;
    }
    const openInvoices = await db
      .select({ id: invoices.id })
      .from(invoices)
      .where(
        and(
          eq(invoices.bookingId, row.transfer.bookingId),
          inArray(invoices.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
        ),
      );
    openInvoiceCount = openInvoices.length;
  } else if (row.transfer.saleId && !row.transfer.frozenNetPricePkr) {
    const [sale] = await db
      .select({ salePrice: sales.salePrice })
      .from(sales)
      .where(eq(sales.id, row.transfer.saleId))
      .limit(1);
    if (sale) {
      previewListPricePkr = sale.salePrice;
      previewNetPricePkr = sale.salePrice;
      previewPaidTotalPkr = sale.salePrice;
    }
  }
  const previewBalancePaisa =
    parseDecimal(previewNetPricePkr) - parseDecimal(previewPaidTotalPkr);

  return {
    transfer: row.transfer,
    assignors,
    fromClient: row.fromClient,
    toClient,
    requestedByName: actorById.get(row.transfer.requestedBy) ?? null,
    approvedByName: row.transfer.approvedBy
      ? (actorById.get(row.transfer.approvedBy) ?? null)
      : null,
    completedByName: row.transfer.completedBy
      ? (actorById.get(row.transfer.completedBy) ?? null)
      : null,
    openInvoiceCount,
    previewListPricePkr,
    previewNetPricePkr,
    previewPaidTotalPkr,
    previewBalancePkr: formatDecimal(previewBalancePaisa > 0n ? previewBalancePaisa : 0n),
  };
}

export async function listCompletedTransfersForClient(clientId: string) {
  return db
    .select()
    .from(unitTransfers)
    .where(
      and(
        eq(unitTransfers.status, "COMPLETED"),
        or(
          eq(unitTransfers.fromClientId, clientId),
          eq(unitTransfers.toClientId, clientId),
        ),
      ),
    )
    .orderBy(desc(unitTransfers.completedAt));
}

export async function listTransfersForUnit(unitId: string) {
  return db
    .select()
    .from(unitTransfers)
    .where(eq(unitTransfers.unitId, unitId))
    .orderBy(desc(unitTransfers.createdAt));
}

export async function listFeePaymentsForBooking(bookingId: string) {
  return db
    .select()
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.category, "TRANSFER_FEE")));
}
