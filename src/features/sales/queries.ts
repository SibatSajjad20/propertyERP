/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
import "server-only";

import { cache } from "react";
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db, withTransientDbRetry } from "@/db";
import { user } from "@/db/schema/auth";
import { blocks, categories, floors, properties } from "@/db/schema/property";
import {
  bookings,
  buybacks,
  clients,
  commissionPayments,
  commissions,
  installments,
  nextOfKin,
  payments,
  refunds,
  reservationPayments,
  reservations,
  sales,
} from "@/db/schema/sales";
import { unitTransfers } from "@/db/schema/transfers";
import {
  fallbackPartyFromPrimary,
  formatJointNames,
  isJointDeal,
  listBookingParties,
  listBookingPartiesByIds,
  listSaleParties,
  listSalePartiesByIds,
  resolveParties,
} from "./parties";
import { listCurrentDocumentsForClients } from "@/features/documents/queries";
import { units, unitStatusHistory } from "@/db/schema/units";
import { computeTotalPrice, formatDecimal, parseDecimal } from "@/lib/money";
import { expireReservationIds, maybeExpireOverdueReservations } from "./cron";

export async function getSelectableUnits(params: {
  floorId?: string;
  categoryId?: string;
  clientId?: string;
  unitId?: string;
  search?: string;
}) {
  return withTransientDbRetry(async () => {
    const search = params.search?.trim() ?? "";
    const now = new Date();
    const conditions = [isNull(units.archivedAt), eq(units.isSellable, true)];

    if (params.floorId) {
      conditions.push(eq(units.floorId, params.floorId));
    }
    if (params.categoryId) {
      conditions.push(eq(units.categoryId, params.categoryId));
    }
    if (params.unitId) {
      conditions.push(eq(units.id, params.unitId));
    }
    if (search.length >= 2) {
      const term = `%${search}%`;
      conditions.push(or(ilike(units.unitCode, term), ilike(units.unitNumber, term))!);
    }

    // Get active reservations (already fetched here — expire any overdue tokenless holds inline)
    const activeReservations = await db
      .select({
        id: reservations.id,
        unitId: reservations.unitId,
        clientId: reservations.clientId,
        expiresAt: reservations.expiresAt,
        tokenAmount: reservations.tokenAmount,
      })
      .from(reservations)
      .where(eq(reservations.status, "ACTIVE"));

    const overdueTokenlessIds = activeReservations
      .filter((r) => r.expiresAt < now && parseDecimal(r.tokenAmount ?? "0") <= 0n)
      .map((r) => r.id);

    let expiredIdSet = new Set<string>();
    if (overdueTokenlessIds.length > 0) {
      const { expiredIds } = await expireReservationIds(overdueTokenlessIds);
      expiredIdSet = new Set(expiredIds);
    }

    const stillActiveReservations =
      expiredIdSet.size > 0
        ? activeReservations.filter((r) => !expiredIdSet.has(r.id))
        : activeReservations;

    // A unit remains blocked if another client holds either an unexpired reservation
    // OR an expired token-backed reservation awaiting manual cancellation.
    const validReservedUnitIds = new Set(
      stillActiveReservations
        .filter(
          (r) =>
            (r.expiresAt > now || parseDecimal(r.tokenAmount ?? "0") > 0n) &&
            (!params.clientId || r.clientId !== params.clientId),
        )
        .map((r) => r.unitId),
    );

    const rows = await db
      .select({
        id: units.id,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        floorId: units.floorId,
        floorName: floors.name,
        floorLevel: floors.level,
        blockId: blocks.id,
        blockName: blocks.name,
        categoryId: units.categoryId,
        categoryName: categories.name,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        ratePerSqftPkr: units.ratePerSqftPkr,
        priceAdjustmentPkr: units.priceAdjustmentPkr,
        computedPricePkr: sql<string>`round((${units.ratePerSqftPkr} * coalesce(${units.grossAreaSqft}, ${units.netAreaSqft})) + coalesce(${units.priceAdjustmentPkr}, 0), 0)::numeric(14, 2)`,
        status: units.status,
        version: units.version,
      })
      .from(units)
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .where(and(...conditions))
      .orderBy(asc(floors.level), asc(units.unitNumber));

    // Filter: either AVAILABLE or RESERVED by current client (and not actively reserved by someone else)
    return rows.filter((r) => {
      if (validReservedUnitIds.has(r.id)) {
        return false;
      }
      if (r.status === "AVAILABLE") {
        return true;
      }
      if (r.status === "RESERVED" && params.clientId) {
        const match = stillActiveReservations.find((res) => res.unitId === r.id);
        return match && match.clientId === params.clientId;
      }
      return false;
    });
  });
}

export async function listBookings(filters?: { status?: string; q?: string }) {
  return withTransientDbRetry(async () => {
    const conditions = [];

    if (filters?.status && filters.status !== "ALL") {
      conditions.push(eq(bookings.status, filters.status as any));
    }

    if (filters?.q && filters.q.trim()) {
      const term = `%${filters.q.trim()}%`;
      conditions.push(
        or(
          ilike(bookings.bookingNo, term),
          ilike(bookings.applicationFormNo, term),
          ilike(bookings.registrationNo, term),
          sql`${bookings.serialNo}::text ilike ${term}`,
          ilike(units.unitCode, term),
          ilike(clients.fullName, term),
          ilike(clients.cnic, term),
          ilike(clients.phone, term),
        ),
      );
    }

    const now = new Date();
    const [rows, [kpiRow], [overdueRow]] = await Promise.all([
      db
        .select({
          id: bookings.id,
          bookingNo: bookings.bookingNo,
          serialNo: bookings.serialNo,
          applicationFormNo: bookings.applicationFormNo,
          registrationNo: bookings.registrationNo,
          status: bookings.status,
          listPrice: bookings.listPrice,
          netPrice: bookings.netPrice,
          downPayment: bookings.downPayment,
          paidTotal: bookings.paidTotal,
          plan: bookings.plan,
          installmentCount: bookings.installmentCount,
          startDate: bookings.startDate,
          createdAt: bookings.createdAt,
          unitId: units.id,
          unitCode: units.unitCode,
          unitVersion: units.version,
          floorName: floors.name,
          blockName: blocks.name,
          clientId: clients.id,
          clientName: clients.fullName,
          clientPhone: clients.phone,
          clientCnic: clients.cnic,
        })
        .from(bookings)
        .innerJoin(units, eq(bookings.unitId, units.id))
        .innerJoin(floors, eq(units.floorId, floors.id))
        .innerJoin(blocks, eq(floors.blockId, blocks.id))
        .innerJoin(clients, eq(bookings.clientId, clients.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(bookings.createdAt)),
      db
        .select({
          activeBookings: sql<number>`count(*) filter (where ${bookings.status} = 'ACTIVE')::int`,
          collectedPkr: sql<string>`coalesce(sum(${bookings.paidTotal}) filter (where ${bookings.status} in ('ACTIVE', 'COMPLETED')), 0)::text`,
          outstandingPkr: sql<string>`coalesce(sum(greatest(${bookings.netPrice} - ${bookings.paidTotal}, 0)) filter (where ${bookings.status} = 'ACTIVE'), 0)::text`,
        })
        .from(bookings),
      db
        .select({
          overduePkr: sql<string>`coalesce(sum(${installments.amount} - ${installments.paidAmount}), 0)::text`,
        })
        .from(installments)
        .innerJoin(bookings, eq(installments.bookingId, bookings.id))
        .where(
          and(
            eq(bookings.status, "ACTIVE"),
            lte(installments.dueDate, now),
            sql`${installments.paidAmount} < ${installments.amount}`,
          ),
        ),
    ]);

    const partiesByBooking = await listBookingPartiesByIds(rows.map((r) => r.id));

    return {
      rows: rows.map((r) => {
        const net = parseDecimal(r.netPrice);
        const paid = parseDecimal(r.paidTotal);
        const paidPercent =
          net > 0n ? Math.min(100, Math.round(Number((paid * 10_000n) / net) / 100)) : 0;
        const parties = resolveParties(
          partiesByBooking.get(r.id) ?? [],
          fallbackPartyFromPrimary({
            id: r.clientId,
            fullName: r.clientName,
            cnic: r.clientCnic,
            phone: r.clientPhone,
          }),
        );
        const joint = isJointDeal(parties);
        return {
          ...r,
          paidPercent,
          isJoint: joint,
          clientName: joint
            ? formatJointNames(parties.map((p) => p.client.fullName))
            : r.clientName,
          partyNames: parties.map((p) => p.client.fullName),
        };
      }),
      kpi: {
        activeBookings: Number(kpiRow?.activeBookings ?? 0),
        collectedPkr: formatDecimal(parseDecimal(kpiRow?.collectedPkr ?? "0")),
        outstandingPkr: formatDecimal(parseDecimal(kpiRow?.outstandingPkr ?? "0")),
        overduePkr: formatDecimal(parseDecimal(overdueRow?.overduePkr ?? "0")),
      },
    };
  });
}

export const getBookingDetail = cache(async function getBookingDetail(id: string) {
  return withTransientDbRetry(async () => {
    const [booking] = await db
      .select({
        id: bookings.id,
        bookingNo: bookings.bookingNo,
        serialNo: bookings.serialNo,
        applicationFormNo: bookings.applicationFormNo,
        registrationNo: bookings.registrationNo,
        status: bookings.status,
        listPrice: bookings.listPrice,
        discountType: bookings.discountType,
        discountValue: bookings.discountValue,
        discountReason: bookings.discountReason,
        netPrice: bookings.netPrice,
        downPaymentType: bookings.downPaymentType,
        downPaymentInputValue: bookings.downPaymentInputValue,
        downPayment: bookings.downPayment,
        possessionType: bookings.possessionType,
        possessionInputValue: bookings.possessionInputValue,
        possessionAmount: bookings.possessionAmount,
        postPossessionType: bookings.postPossessionType,
        postPossessionInputValue: bookings.postPossessionInputValue,
        postPossessionAmount: bookings.postPossessionAmount,
        postPossessionDueDate: bookings.postPossessionDueDate,
        balloonType: bookings.balloonType,
        balloonInputValue: bookings.balloonInputValue,
        balloonAmountPerYear: bookings.balloonAmountPerYear,
        balloonTotalAmount: bookings.balloonTotalAmount,
        tokenAdjustedAmount: bookings.tokenAdjustedAmount,
        reservationId: bookings.reservationId,
        plan: bookings.plan,
        installmentCount: bookings.installmentCount,
        startDate: bookings.startDate,
        paidTotal: bookings.paidTotal,
        surchargeExempt: bookings.surchargeExempt,
        surchargeExemptReason: bookings.surchargeExemptReason,
        salesAgent: bookings.salesAgent,
        bookingOffice: bookings.bookingOffice,
        createdAt: bookings.createdAt,
        updatedAt: bookings.updatedAt,
        createdByName: user.name,
        unitId: units.id,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        unitStatus: units.status,
        unitVersion: units.version,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        ratePerSqftPkr: units.ratePerSqftPkr,
        priceAdjustmentPkr: units.priceAdjustmentPkr,
        floorName: floors.name,
        floorLevel: floors.level,
        blockName: blocks.name,
        categoryName: categories.name,
        clientId: clients.id,
        clientTitle: clients.title,
        clientName: clients.fullName,
        clientRelationPrefix: clients.relationPrefix,
        clientRelationName: clients.relationName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        clientPhoneOffice: clients.phoneOffice,
        clientPhoneRes: clients.phoneRes,
        clientMobile2: clients.mobile2,
        clientEmail: clients.email,
        homeAddress: clients.homeAddress,
        postalAddress: clients.postalAddress,
      })
      .from(bookings)
      .innerJoin(units, eq(bookings.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(bookings.clientId, clients.id))
      .leftJoin(user, eq(bookings.createdBy, user.id))
      .where(eq(bookings.id, id))
      .limit(1);

    if (!booking) return null;

    const [[kin], installmentRows, paymentRows, refundRows, [commissionRow]] =
      await Promise.all([
        db
          .select()
          .from(nextOfKin)
          .where(eq(nextOfKin.clientId, booking.clientId))
          .limit(1),
        db
          .select()
          .from(installments)
          .where(eq(installments.bookingId, booking.id))
          .orderBy(asc(installments.seq)),
        db
          .select({
            id: payments.id,
            receiptNo: payments.receiptNo,
            category: payments.category,
            amount: payments.amount,
            surchargeAmount: payments.surchargeAmount,
            method: payments.method,
            chequeNo: payments.chequeNo,
            bank: payments.bank,
            reference: payments.reference,
            paidAt: payments.paidAt,
            proofPath: payments.proofPath,
            proofMimeType: payments.proofMimeType,
            proofUploadedAt: payments.proofUploadedAt,
            isVoided: payments.isVoided,
            notes: payments.notes,
            receivedByName: user.name,
            createdAt: payments.createdAt,
          })
          .from(payments)
          .leftJoin(user, eq(payments.receivedBy, user.id))
          .where(eq(payments.bookingId, booking.id))
          .orderBy(desc(payments.paidAt)),
        db
          .select({
            id: refunds.id,
            paidTotal: refunds.paidTotal,
            deduction: refunds.deduction,
            commissionDeducted: refunds.commissionDeducted,
            refundAmount: refunds.refundAmount,
            method: refunds.method,
            chequeNo: refunds.chequeNo,
            bank: refunds.bank,
            reason: refunds.reason,
            paidAt: refunds.paidAt,
            approvedByName: user.name,
            createdAt: refunds.createdAt,
          })
          .from(refunds)
          .leftJoin(user, eq(refunds.approvedBy, user.id))
          .where(eq(refunds.bookingId, booking.id))
          .orderBy(desc(refunds.createdAt)),
        db
          .select({
            id: commissions.id,
            bookingId: commissions.bookingId,
            unitId: commissions.unitId,
            brokerName: commissions.brokerName,
            brokerCnic: commissions.brokerCnic,
            brokerPhone: commissions.brokerPhone,
            commissionType: commissions.commissionType,
            commissionInputValue: commissions.commissionInputValue,
            commissionAmount: commissions.commissionAmount,
            paidAmount: commissions.paidAmount,
            recoveredAmount: commissions.recoveredAmount,
            status: commissions.status,
            notes: commissions.notes,
            createdAt: commissions.createdAt,
            createdByName: user.name,
          })
          .from(commissions)
          .leftJoin(user, eq(commissions.createdBy, user.id))
          .where(eq(commissions.bookingId, booking.id))
          .limit(1),
      ]);

    const commissionPaymentRows = commissionRow
      ? await db
          .select({
            id: commissionPayments.id,
            commissionId: commissionPayments.commissionId,
            amount: commissionPayments.amount,
            method: commissionPayments.method,
            receiptNo: commissionPayments.receiptNo,
            chequeNo: commissionPayments.chequeNo,
            bank: commissionPayments.bank,
            paidAt: commissionPayments.paidAt,
            proofPath: commissionPayments.proofPath,
            proofMimeType: commissionPayments.proofMimeType,
            proofUploadedAt: commissionPayments.proofUploadedAt,
            notes: commissionPayments.notes,
            isVoided: commissionPayments.isVoided,
            voidedReason: commissionPayments.voidedReason,
            paidByName: user.name,
            createdAt: commissionPayments.createdAt,
          })
          .from(commissionPayments)
          .leftJoin(user, eq(commissionPayments.paidBy, user.id))
          .where(eq(commissionPayments.commissionId, commissionRow.id))
          .orderBy(desc(commissionPayments.paidAt))
      : [];

    const commission = commissionRow
      ? {
          ...commissionRow,
          pendingAmount: formatDecimal(
            (() => {
              const total = parseDecimal(commissionRow.commissionAmount);
              const paid = parseDecimal(commissionRow.paidAmount);
              return total > paid ? total - paid : 0n;
            })(),
          ),
          payments: commissionPaymentRows,
        }
      : null;

    const now = new Date();
    const schedule = installmentRows.map((inst) => {
      const isPastDue = inst.dueDate < now;
      const isUnpaid = parseDecimal(inst.paidAmount) < parseDecimal(inst.amount);
      const computedStatus =
        inst.status === "PENDING" && isPastDue && isUnpaid ? "OVERDUE" : inst.status;

      return {
        ...inst,
        status: computedStatus,
      };
    });

    const netP = parseDecimal(booking.netPrice);
    const paidP = parseDecimal(booking.paidTotal);
    const paidPercent =
      netP > 0n ? Math.min(100, Math.round(Number((paidP * 10_000n) / netP) / 100)) : 0;
    const remainingPaisa = netP - paidP;

    const storedParties = await listBookingParties(booking.id);
    const parties = resolveParties(
      storedParties,
      fallbackPartyFromPrimary({
        id: booking.clientId,
        title: booking.clientTitle,
        fullName: booking.clientName,
        relationPrefix: booking.clientRelationPrefix,
        relationName: booking.clientRelationName,
        cnic: booking.clientCnic,
        phone: booking.clientPhone,
        phoneOffice: booking.clientPhoneOffice,
        phoneRes: booking.clientPhoneRes,
        mobile2: booking.clientMobile2,
        email: booking.clientEmail,
        homeAddress: booking.homeAddress,
        postalAddress: booking.postalAddress,
      }),
    );
    if (parties.length === 1 && !parties[0]!.nextOfKin && kin) {
      parties[0]!.nextOfKin = {
        id: kin.id,
        name: kin.name,
        relationPrefix: kin.relationPrefix,
        relationName: kin.relationName,
        relation: kin.relation,
        cnic: kin.cnic,
        phone: kin.phone,
        address: kin.address,
      };
    }

    const documents = await listCurrentDocumentsForClients([
      booking.clientId,
      ...parties.map((party) => party.client.id),
    ]);

    return {
      booking: {
        ...booking,
        paidPercent,
        remainingBalancePkr: formatDecimal(remainingPaisa > 0n ? remainingPaisa : 0n),
        isJoint: isJointDeal(parties),
        partyNames: parties.map((p) => p.client.fullName),
        jointClientName: isJointDeal(parties)
          ? formatJointNames(parties.map((p) => p.client.fullName))
          : booking.clientName,
      },
      parties,
      nextOfKin: kin ?? null,
      documents,
      signedUrls: [] as {
        id: string;
        previewUrl: string | null;
        fullUrl: string | null;
        mimeType: string;
      }[],
      installments: schedule,
      payments: paymentRows,
      refunds: refundRows,
      commission,
    };
  });
});

export const getBookingTitle = cache(async function getBookingTitle(id: string) {
  return withTransientDbRetry(async () => {
    const [row] = await db
      .select({ bookingNo: bookings.bookingNo })
      .from(bookings)
      .where(eq(bookings.id, id))
      .limit(1);
    return row?.bookingNo ?? null;
  });
});

export const getSoldTitle = cache(async function getSoldTitle(id: string) {
  return withTransientDbRetry(async () => {
    const [sale] = await db
      .select({ unitCode: units.unitCode })
      .from(sales)
      .innerJoin(units, eq(sales.unitId, units.id))
      .where(eq(sales.id, id))
      .limit(1);
    if (sale) return sale.unitCode;
    const [booking] = await db
      .select({ unitCode: units.unitCode })
      .from(bookings)
      .innerJoin(units, eq(bookings.unitId, units.id))
      .where(eq(bookings.id, id))
      .limit(1);
    return booking?.unitCode ?? null;
  });
});

export async function listReservations(filters?: { status?: string; q?: string }) {
  return withTransientDbRetry(async () => {
    if (filters?.status === "EXPIRED") {
      await maybeExpireOverdueReservations();
    }

    const conditions = [];

    if (filters?.status && filters.status !== "ALL") {
      conditions.push(eq(reservations.status, filters.status as any));
    }

    if (filters?.q && filters.q.trim()) {
      const term = `%${filters.q.trim()}%`;
      conditions.push(
        or(
          ilike(units.unitCode, term),
          ilike(clients.fullName, term),
          ilike(clients.cnic, term),
          ilike(clients.phone, term),
        ),
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const in24hIso = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const [rows, [kpiRow]] = await Promise.all([
      db
        .select({
          id: reservations.id,
          status: reservations.status,
          startAt: reservations.startAt,
          expiresAt: reservations.expiresAt,
          durationDays: reservations.durationDays,
          tokenAmount: reservations.tokenAmount,
          tokenReceiptNo: reservations.tokenReceiptNo,
          tokenAdjustedToBookingId: reservations.tokenAdjustedToBookingId,
          notes: reservations.notes,
          createdAt: reservations.createdAt,
          unitId: units.id,
          unitCode: units.unitCode,
          categoryName: categories.name,
          unitVersion: units.version,
          floorName: floors.name,
          blockName: blocks.name,
          clientId: clients.id,
          clientName: clients.fullName,
          clientPhone: clients.phone,
          clientCnic: clients.cnic,
          createdByName: user.name,
        })
        .from(reservations)
        .innerJoin(units, eq(reservations.unitId, units.id))
        .innerJoin(floors, eq(units.floorId, floors.id))
        .innerJoin(blocks, eq(floors.blockId, blocks.id))
        .innerJoin(categories, eq(units.categoryId, categories.id))
        .innerJoin(clients, eq(reservations.clientId, clients.id))
        .leftJoin(user, eq(reservations.createdBy, user.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(reservations.createdAt)),
      db
        .select({
          activeCount: sql<number>`count(*) filter (where ${reservations.status} = 'ACTIVE')::int`,
          expiringSoonCount: sql<number>`count(*) filter (where ${reservations.status} = 'ACTIVE' and ${reservations.expiresAt} > ${nowIso}::timestamptz and ${reservations.expiresAt} < ${in24hIso}::timestamptz)::int`,
          convertedCount: sql<number>`count(*) filter (where ${reservations.status} = 'CONVERTED')::int`,
          cancelledCount: sql<number>`count(*) filter (where ${reservations.status} in ('CANCELLED', 'EXPIRED'))::int`,
        })
        .from(reservations),
    ]);

    // Zero-extra-query check: inspect already-fetched rows for overdue tokenless holds.
    const overdueTokenlessIds = rows
      .filter(
        (r) =>
          r.status === "ACTIVE" &&
          new Date(r.expiresAt) < now &&
          parseDecimal(r.tokenAmount ?? "0") <= 0n,
      )
      .map((r) => r.id);

    let expiredIdSet: Set<string> | null = null;
    if (overdueTokenlessIds.length > 0) {
      const { expiredIds } = await expireReservationIds(overdueTokenlessIds);
      if (expiredIds.length > 0) {
        expiredIdSet = new Set(expiredIds);
      }
    }

    let finalRows = rows;
    let activeCount = Number(kpiRow?.activeCount ?? 0);
    let cancelledCount = Number(kpiRow?.cancelledCount ?? 0);

    if (expiredIdSet) {
      activeCount = Math.max(0, activeCount - expiredIdSet.size);
      cancelledCount += expiredIdSet.size;
      if (filters?.status === "ACTIVE") {
        finalRows = rows.filter((r) => !expiredIdSet.has(r.id));
      } else {
        finalRows = rows.map((r) =>
          expiredIdSet.has(r.id) ? { ...r, status: "EXPIRED" as const } : r,
        );
      }
    }

    return {
      rows: finalRows,
      kpi: {
        activeCount,
        expiringSoonCount: Number(kpiRow?.expiringSoonCount ?? 0),
        convertedCount: Number(kpiRow?.convertedCount ?? 0),
        cancelledCount,
      },
    };
  });
}

export const getReservationDetail = cache(async function getReservationDetail(
  id: string,
) {
  return withTransientDbRetry(async () => {
    const [res] = await db
      .select({
        id: reservations.id,
        status: reservations.status,
        startAt: reservations.startAt,
        expiresAt: reservations.expiresAt,
        durationDays: reservations.durationDays,
        tokenAmount: reservations.tokenAmount,
        targetDownPayment: reservations.targetDownPayment,
        tokenPaymentMethod: reservations.tokenPaymentMethod,
        tokenChequeNo: reservations.tokenChequeNo,
        tokenBank: reservations.tokenBank,
        tokenReference: reservations.tokenReference,
        tokenReceiptNo: reservations.tokenReceiptNo,
        tokenPaidAt: reservations.tokenPaidAt,
        tokenAdjustedToBookingId: reservations.tokenAdjustedToBookingId,
        notes: reservations.notes,
        cancelledAt: reservations.cancelledAt,
        cancelledReason: reservations.cancelledReason,
        createdAt: reservations.createdAt,
        createdByName: user.name,
        unitId: units.id,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        unitStatus: units.status,
        unitVersion: units.version,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        ratePerSqftPkr: units.ratePerSqftPkr,
        computedPricePkr: sql<string>`round((${units.ratePerSqftPkr} * coalesce(${units.grossAreaSqft}, ${units.netAreaSqft})) + coalesce(${units.priceAdjustmentPkr}, 0), 0)::numeric(14, 2)`,
        floorName: floors.name,
        floorLevel: floors.level,
        blockName: blocks.name,
        categoryName: categories.name,
        clientId: clients.id,
        clientTitle: clients.title,
        clientName: clients.fullName,
        clientRelationPrefix: clients.relationPrefix,
        clientRelationName: clients.relationName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        clientPhoneOffice: clients.phoneOffice,
        clientPhoneRes: clients.phoneRes,
        clientMobile2: clients.mobile2,
        clientEmail: clients.email,
        homeAddress: clients.homeAddress,
        postalAddress: clients.postalAddress,
      })
      .from(reservations)
      .innerJoin(units, eq(reservations.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(reservations.clientId, clients.id))
      .leftJoin(user, eq(reservations.createdBy, user.id))
      .where(eq(reservations.id, id))
      .limit(1);

    if (!res) return null;

    // Zero-extra-query check: if this reservation is overdue and has no token money,
    // expire it immediately and reflect the updated status in-place.
    if (
      res.status === "ACTIVE" &&
      new Date(res.expiresAt) < new Date() &&
      parseDecimal(res.tokenAmount ?? "0") <= 0n
    ) {
      const { expiredIds } = await expireReservationIds([res.id]);
      if (expiredIds.includes(res.id)) {
        res.status = "EXPIRED";
        res.unitStatus = "AVAILABLE";
      }
    }

    const [[kin], tokenPayments] = await Promise.all([
      db.select().from(nextOfKin).where(eq(nextOfKin.clientId, res.clientId)).limit(1),
      db
        .select({
          id: reservationPayments.id,
          receiptNo: reservationPayments.receiptNo,
          paymentType: reservationPayments.paymentType,
          amount: reservationPayments.amount,
          method: reservationPayments.method,
          chequeNo: reservationPayments.chequeNo,
          bank: reservationPayments.bank,
          reference: reservationPayments.reference,
          paidAt: reservationPayments.paidAt,
          proofPath: reservationPayments.proofPath,
          proofMimeType: reservationPayments.proofMimeType,
          proofUploadedAt: reservationPayments.proofUploadedAt,
          notes: reservationPayments.notes,
          isVoided: reservationPayments.isVoided,
          voidedAt: reservationPayments.voidedAt,
          voidedReason: reservationPayments.voidedReason,
          receivedByName: user.name,
        })
        .from(reservationPayments)
        .leftJoin(user, eq(reservationPayments.receivedBy, user.id))
        .where(eq(reservationPayments.reservationId, res.id))
        .orderBy(asc(reservationPayments.paidAt)),
    ]);

    return {
      reservation: res,
      nextOfKin: kin ?? null,
      tokenPayments,
    };
  });
});

export async function listSoldUnits(filters?: {
  q?: string;
  limit?: number;
  offset?: number;
}) {
  return withTransientDbRetry(async () => {
    const trimmed = filters?.q?.trim();
    const pattern = trimmed ? `%${trimmed}%` : null;
    const limit = Math.min(Math.max(filters?.limit ?? 500, 1), 2000);
    const offset = Math.max(filters?.offset ?? 0, 0);

    const soldVisible = ne(sales.status, "CORRECTED");
    const directWhere = pattern
      ? and(
          soldVisible,
          or(
            ilike(units.unitCode, pattern),
            ilike(clients.fullName, pattern),
            ilike(clients.cnic, pattern),
            ilike(clients.phone, pattern),
            ilike(bookings.bookingNo, pattern),
            ilike(sales.applicationFormNo, pattern),
            ilike(sales.registrationNo, pattern),
            sql`${sales.serialNo}::text ILIKE ${pattern}`,
          ),
        )
      : soldVisible;

    const completedConditions = [
      eq(bookings.status, "COMPLETED"),
      sql`not exists (select 1 from "sales" where "sales"."booking_id" = "bookings"."id")`,
    ];
    if (pattern) {
      completedConditions.push(
        or(
          ilike(units.unitCode, pattern),
          ilike(clients.fullName, pattern),
          ilike(clients.cnic, pattern),
          ilike(clients.phone, pattern),
          ilike(bookings.bookingNo, pattern),
          ilike(bookings.applicationFormNo, pattern),
          ilike(bookings.registrationNo, pattern),
          sql`${bookings.serialNo}::text ILIKE ${pattern}`,
        )!,
      );
    }

    // Query sales records (both direct sales and completed bookings with sales records)
    const directSalesQuery = db
      .select({
        id: sales.id,
        saleType:
          sql<string>`case when ${sales.bookingId} is not null then 'COMPLETED_BOOKING' else 'DIRECT_SALE' end`.as(
            "sale_type",
          ),
        unitId: units.id,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        clientId: clients.id,
        clientName: clients.fullName,
        clientPhone: clients.phone,
        clientCnic: clients.cnic,
        pricePkr: sales.salePrice,
        soldAt: sales.soldAt,
        status: sales.status,
        bookingNo: bookings.bookingNo,
        bookingId: sales.bookingId,
        serialNo: sales.serialNo,
        applicationFormNo: sales.applicationFormNo,
        registrationNo: sales.registrationNo,
        unitVersion: units.version,
        reference: sales.reference,
      })
      .from(sales)
      .innerJoin(units, eq(sales.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(sales.clientId, clients.id))
      .leftJoin(bookings, eq(sales.bookingId, bookings.id))
      .where(directWhere)
      .orderBy(desc(sales.soldAt))
      .limit(limit + offset);

    // Query completed bookings that do NOT already have a sales record
    const completedBookingsQuery = db
      .select({
        id: bookings.id,
        saleType: sql<string>`'COMPLETED_BOOKING'`.as("sale_type"),
        unitId: units.id,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        clientId: clients.id,
        clientName: clients.fullName,
        clientPhone: clients.phone,
        clientCnic: clients.cnic,
        pricePkr: bookings.netPrice,
        soldAt: bookings.updatedAt,
        status: sql<string>`'ACTIVE'`.as("status"),
        bookingNo: bookings.bookingNo,
        bookingId: bookings.id,
        serialNo: bookings.serialNo,
        applicationFormNo: bookings.applicationFormNo,
        registrationNo: bookings.registrationNo,
        unitVersion: units.version,
        reference: sql<string | null>`null`.as("reference"),
      })
      .from(bookings)
      .innerJoin(units, eq(bookings.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(bookings.clientId, clients.id))
      .where(and(...completedConditions))
      .orderBy(desc(bookings.updatedAt))
      .limit(limit + offset);

    const [directRows, completedRows] = await Promise.all([
      directSalesQuery,
      completedBookingsQuery,
    ]);

    const sortedSold = [...directRows, ...completedRows].sort(
      (a, b) => b.soldAt.getTime() - a.soldAt.getTime(),
    );
    const slicedSold = sortedSold.slice(offset, offset + limit);
    const saleIds = slicedSold
      .filter((s) => s.saleType === "DIRECT_SALE" || s.bookingId)
      .map((s) => s.id);
    const bookingIds = slicedSold
      .map((s) => s.bookingId)
      .filter((id): id is string => Boolean(id));
    const [salePartyMap, bookingPartyMap] = await Promise.all([
      listSalePartiesByIds(saleIds),
      listBookingPartiesByIds(bookingIds),
    ]);
    const allSold = slicedSold.map((s) => {
      const parties =
        (s.bookingId ? bookingPartyMap.get(s.bookingId) : undefined) ??
        salePartyMap.get(s.id) ??
        [];
      if (parties.length <= 1) return { ...s, isJoint: false as const };
      return {
        ...s,
        isJoint: true as const,
        clientName: formatJointNames(parties.map((p) => p.client.fullName)),
      };
    });

    let totalVolumePaisa = 0n;
    let activeSoldCount = 0;
    for (const s of sortedSold) {
      if (s.status === "ACTIVE") {
        activeSoldCount++;
        totalVolumePaisa += parseDecimal(s.pricePkr);
      }
    }

    const avgPricePkr =
      activeSoldCount > 0
        ? formatDecimal(totalVolumePaisa / BigInt(activeSoldCount))
        : "0.00";

    return {
      rows: allSold,
      kpi: {
        totalSold: activeSoldCount,
        totalVolumePkr: formatDecimal(totalVolumePaisa),
        avgPricePkr,
      },
    };
  });
}

export const getSoldDetail = cache(async function getSoldDetail(id: string) {
  return withTransientDbRetry(async () => {
    // Check if direct sale first
    const [sale] = await db
      .select({
        id: sales.id,
        unitId: sales.unitId,
        clientId: sales.clientId,
        bookingId: sales.bookingId,
        serialNo: sales.serialNo,
        applicationFormNo: sales.applicationFormNo,
        registrationNo: sales.registrationNo,
        salePrice: sales.salePrice,
        soldAt: sales.soldAt,
        notes: sales.notes,
        paymentMethod: sales.paymentMethod,
        chequeNo: sales.chequeNo,
        bank: sales.bank,
        reference: sales.reference,
        proofPath: sales.proofPath,
        proofMimeType: sales.proofMimeType,
        proofUploadedAt: sales.proofUploadedAt,
        salesAgent: sales.salesAgent,
        bookingOffice: sales.bookingOffice,
        status: sales.status,
        createdByName: user.name,
        createdAt: sales.createdAt,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        unitStatus: units.status,
        unitVersion: units.version,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        ratePerSqftPkr: units.ratePerSqftPkr,
        priceAdjustmentPkr: units.priceAdjustmentPkr,
        floorName: floors.name,
        floorLevel: floors.level,
        blockName: blocks.name,
        categoryName: categories.name,
        clientTitle: clients.title,
        clientName: clients.fullName,
        clientRelationPrefix: clients.relationPrefix,
        clientRelationName: clients.relationName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        clientPhoneOffice: clients.phoneOffice,
        clientPhoneRes: clients.phoneRes,
        clientMobile2: clients.mobile2,
        clientEmail: clients.email,
        homeAddress: clients.homeAddress,
        postalAddress: clients.postalAddress,
      })
      .from(sales)
      .innerJoin(units, eq(sales.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(sales.clientId, clients.id))
      .leftJoin(user, eq(sales.createdBy, user.id))
      .where(eq(sales.id, id))
      .limit(1);

    if (sale) {
      const [[buyback], [kin]] = await Promise.all([
        db
          .select({
            id: buybacks.id,
            buybackAmount: buybacks.buybackAmount,
            grossBuybackAmount: buybacks.grossBuybackAmount,
            commissionDeducted: buybacks.commissionDeducted,
            originalPrice: buybacks.originalPrice,
            method: buybacks.method,
            chequeNo: buybacks.chequeNo,
            bank: buybacks.bank,
            reason: buybacks.reason,
            paidAt: buybacks.paidAt,
            approvedByName: user.name,
            createdAt: buybacks.createdAt,
          })
          .from(buybacks)
          .leftJoin(user, eq(buybacks.approvedBy, user.id))
          .where(eq(buybacks.saleId, sale.id))
          .limit(1),
        db.select().from(nextOfKin).where(eq(nextOfKin.clientId, sale.clientId)).limit(1),
      ]);
      const storedParties = await listSaleParties(sale.id);
      const parties = resolveParties(
        storedParties,
        fallbackPartyFromPrimary({
          id: sale.clientId,
          title: sale.clientTitle,
          fullName: sale.clientName,
          relationPrefix: sale.clientRelationPrefix,
          relationName: sale.clientRelationName,
          cnic: sale.clientCnic,
          phone: sale.clientPhone,
          phoneOffice: sale.clientPhoneOffice,
          phoneRes: sale.clientPhoneRes,
          mobile2: sale.clientMobile2,
          email: sale.clientEmail,
          homeAddress: sale.homeAddress,
          postalAddress: sale.postalAddress,
        }),
      );
      if (parties.length === 1 && !parties[0]!.nextOfKin && kin) {
        parties[0]!.nextOfKin = {
          id: kin.id,
          name: kin.name,
          relationPrefix: kin.relationPrefix,
          relationName: kin.relationName,
          relation: kin.relation,
          cnic: kin.cnic,
          phone: kin.phone,
          address: kin.address,
        };
      }

      const documents = await listCurrentDocumentsForClients([
        sale.clientId,
        ...parties.map((party) => party.client.id),
      ]);

      return {
        type: "DIRECT_SALE" as const,
        data: {
          ...sale,
          isJoint: isJointDeal(parties),
          partyNames: parties.map((p) => p.client.fullName),
          jointClientName: isJointDeal(parties)
            ? formatJointNames(parties.map((p) => p.client.fullName))
            : sale.clientName,
          parties,
          nextOfKin: kin ?? null,
          documents,
          signedUrls: [] as {
            id: string;
            previewUrl: string | null;
            fullUrl: string | null;
            mimeType: string;
          }[],
        },
        buyback: buyback ?? null,
      };
    }

    // Otherwise check completed booking
    const bookingDetail = await getBookingDetail(id);
    if (bookingDetail) {
      const [buyback] = await db
        .select({
          id: buybacks.id,
          buybackAmount: buybacks.buybackAmount,
          grossBuybackAmount: buybacks.grossBuybackAmount,
          commissionDeducted: buybacks.commissionDeducted,
          originalPrice: buybacks.originalPrice,
          method: buybacks.method,
          chequeNo: buybacks.chequeNo,
          bank: buybacks.bank,
          reason: buybacks.reason,
          paidAt: buybacks.paidAt,
          approvedByName: user.name,
          createdAt: buybacks.createdAt,
        })
        .from(buybacks)
        .leftJoin(user, eq(buybacks.approvedBy, user.id))
        .where(eq(buybacks.bookingId, bookingDetail.booking.id))
        .limit(1);

      return {
        type: "COMPLETED_BOOKING" as const,
        data: bookingDetail,
        buyback: buyback ?? null,
      };
    }

    return null;
  });
});

export interface UnitTimelineEvent {
  id: string;
  type:
    | "RESERVATION"
    | "BOOKING"
    | "PAYMENT"
    | "SALE"
    | "BUYBACK"
    | "REFUND"
    | "STATUS_CHANGE"
    | "TRANSFER";
  title: string;
  date: Date;
  amountPkr?: string;
  actorName?: string;
  details?: Record<string, unknown>;
  badgeTone: "available" | "accent" | "primary" | "sold" | "muted";
}

export async function getUnitOwnershipTimeline(
  unitId: string,
): Promise<UnitTimelineEvent[]> {
  return withTransientDbRetry(async () => {
    const events: UnitTimelineEvent[] = [];

    const [resRows, bRows, sRows, bbRows, transferRows] = await Promise.all([
      // Reservations
      db
        .select({
          id: reservations.id,
          status: reservations.status,
          startAt: reservations.startAt,
          expiresAt: reservations.expiresAt,
          clientName: clients.fullName,
          actorName: user.name,
        })
        .from(reservations)
        .innerJoin(clients, eq(reservations.clientId, clients.id))
        .leftJoin(user, eq(reservations.createdBy, user.id))
        .where(eq(reservations.unitId, unitId)),

      // Bookings
      db
        .select({
          id: bookings.id,
          bookingNo: bookings.bookingNo,
          netPrice: bookings.netPrice,
          status: bookings.status,
          createdAt: bookings.createdAt,
          clientName: clients.fullName,
          actorName: user.name,
        })
        .from(bookings)
        .innerJoin(clients, eq(bookings.clientId, clients.id))
        .leftJoin(user, eq(bookings.createdBy, user.id))
        .where(eq(bookings.unitId, unitId)),

      // Direct sales
      db
        .select({
          id: sales.id,
          salePrice: sales.salePrice,
          soldAt: sales.soldAt,
          status: sales.status,
          clientName: clients.fullName,
          actorName: user.name,
        })
        .from(sales)
        .innerJoin(clients, eq(sales.clientId, clients.id))
        .leftJoin(user, eq(sales.createdBy, user.id))
        .where(eq(sales.unitId, unitId)),

      // Buybacks
      db
        .select({
          id: buybacks.id,
          buybackAmount: buybacks.buybackAmount,
          originalPrice: buybacks.originalPrice,
          reason: buybacks.reason,
          paidAt: buybacks.paidAt,
          clientName: clients.fullName,
          actorName: user.name,
        })
        .from(buybacks)
        .innerJoin(clients, eq(buybacks.clientId, clients.id))
        .leftJoin(user, eq(buybacks.approvedBy, user.id))
        .where(eq(buybacks.unitId, unitId)),

      db
        .select({
          id: unitTransfers.id,
          transferNo: unitTransfers.transferNo,
          status: unitTransfers.status,
          toFullName: unitTransfers.toFullName,
          completedAt: unitTransfers.completedAt,
          submittedAt: unitTransfers.submittedAt,
          feeAmountPkr: unitTransfers.feeAmountPkr,
          actorName: user.name,
        })
        .from(unitTransfers)
        .leftJoin(user, eq(unitTransfers.completedBy, user.id))
        .where(eq(unitTransfers.unitId, unitId)),
    ]);

    for (const r of resRows) {
      events.push({
        id: `res-${r.id}`,
        type: "RESERVATION",
        title: `Reserved by ${r.clientName} (${r.status})`,
        date: r.startAt,
        actorName: r.actorName ?? undefined,
        badgeTone: "accent",
        details: { status: r.status, expiresAt: r.expiresAt },
      });
    }

    const bookingIds = bRows.map((b) => b.id);
    const emptyPay: Array<{
      id: string;
      bookingId: string;
      receiptNo: string;
      amount: string;
      method: string;
      paidAt: Date;
      actorName: string | null;
    }> = [];
    const emptyRef: Array<{
      id: string;
      bookingId: string;
      refundAmount: string;
      deduction: string;
      reason: string;
      paidAt: Date;
      actorName: string | null;
    }> = [];

    const [pRowsAll, refRowsAll] =
      bookingIds.length === 0
        ? [emptyPay, emptyRef]
        : await Promise.all([
            db
              .select({
                id: payments.id,
                bookingId: payments.bookingId,
                receiptNo: payments.receiptNo,
                amount: payments.amount,
                method: payments.method,
                paidAt: payments.paidAt,
                actorName: user.name,
              })
              .from(payments)
              .leftJoin(user, eq(payments.receivedBy, user.id))
              .where(inArray(payments.bookingId, bookingIds)),
            db
              .select({
                id: refunds.id,
                bookingId: refunds.bookingId,
                refundAmount: refunds.refundAmount,
                deduction: refunds.deduction,
                reason: refunds.reason,
                paidAt: refunds.paidAt,
                actorName: user.name,
              })
              .from(refunds)
              .leftJoin(user, eq(refunds.approvedBy, user.id))
              .where(inArray(refunds.bookingId, bookingIds)),
          ]);

    const paymentsByBooking = new Map<string, typeof pRowsAll>();
    for (const p of pRowsAll) {
      const list = paymentsByBooking.get(p.bookingId) ?? [];
      list.push(p);
      paymentsByBooking.set(p.bookingId, list);
    }
    const refundsByBooking = new Map<string, typeof refRowsAll>();
    for (const ref of refRowsAll) {
      const list = refundsByBooking.get(ref.bookingId) ?? [];
      list.push(ref);
      refundsByBooking.set(ref.bookingId, list);
    }

    for (const b of bRows) {
      events.push({
        id: `bk-${b.id}`,
        type: "BOOKING",
        title: `Booked by ${b.clientName} (${b.bookingNo})`,
        date: b.createdAt,
        amountPkr: b.netPrice,
        actorName: b.actorName ?? undefined,
        badgeTone: "primary",
        details: { bookingNo: b.bookingNo, status: b.status },
      });

      for (const p of paymentsByBooking.get(b.id) ?? []) {
        events.push({
          id: `pay-${p.id}`,
          type: "PAYMENT",
          title: `Payment ${p.receiptNo} (${p.method})`,
          date: p.paidAt,
          amountPkr: p.amount,
          actorName: p.actorName ?? undefined,
          badgeTone: "primary",
        });
      }

      for (const ref of refundsByBooking.get(b.id) ?? []) {
        events.push({
          id: `ref-${ref.id}`,
          type: "REFUND",
          title: `Booking Return Refund (Deduction: Rs ${ref.deduction})`,
          date: ref.paidAt,
          amountPkr: ref.refundAmount,
          actorName: ref.actorName ?? undefined,
          badgeTone: "muted",
          details: { reason: ref.reason },
        });
      }
    }

    for (const s of sRows) {
      events.push({
        id: `sale-${s.id}`,
        type: "SALE",
        title:
          s.status === "CORRECTED"
            ? `Imported sale corrected (${s.clientName})`
            : `Direct Sale to ${s.clientName}`,
        date: s.soldAt,
        amountPkr: s.salePrice,
        actorName: s.actorName ?? undefined,
        badgeTone: s.status === "CORRECTED" ? "available" : "sold",
        details: { status: s.status },
      });
    }

    for (const bb of bbRows) {
      events.push({
        id: `bb-${bb.id}`,
        type: "BUYBACK",
        title: `Buyback from ${bb.clientName} (Orig: Rs ${bb.originalPrice})`,
        date: bb.paidAt,
        amountPkr: bb.buybackAmount,
        actorName: bb.actorName ?? undefined,
        badgeTone: "available",
        details: { reason: bb.reason },
      });
    }

    for (const transfer of transferRows) {
      events.push({
        id: `trf-${transfer.id}`,
        type: "TRANSFER",
        title: `Transfer ${transfer.transferNo} to ${transfer.toFullName} (${transfer.status})`,
        date: transfer.completedAt ?? transfer.submittedAt,
        amountPkr: transfer.feeAmountPkr,
        actorName: transfer.actorName ?? undefined,
        badgeTone: transfer.status === "COMPLETED" ? "primary" : "muted",
        details: { status: transfer.status },
      });
    }

    return events.sort((a, b) => b.date.getTime() - a.date.getTime());
  });
}

export async function getMonthlyRefundsAndBuybacks() {
  return withTransientDbRetry(async () => {
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [refundSum] = await db
      .select({
        total: sql<string>`coalesce(sum(${refunds.refundAmount}), 0)::text`,
      })
      .from(refunds)
      .where(sql`${refunds.paidAt} >= ${startOfMonth.toISOString()}`);

    const [buybackSum] = await db
      .select({
        total: sql<string>`coalesce(sum(${buybacks.buybackAmount}), 0)::text`,
      })
      .from(buybacks)
      .where(sql`${buybacks.paidAt} >= ${startOfMonth.toISOString()}`);

    const refundPaisa = parseDecimal(refundSum?.total ?? "0");
    const buybackPaisa = parseDecimal(buybackSum?.total ?? "0");
    const totalMonthReversalsPaisa = refundPaisa + buybackPaisa;

    return {
      refundsMonthPkr: formatDecimal(refundPaisa),
      buybacksMonthPkr: formatDecimal(buybackPaisa),
      totalMonthReversalsPkr: formatDecimal(totalMonthReversalsPaisa),
    };
  });
}

export type PendingDiscountApproval = {
  bookingId: string;
  bookingNo: string;
  unitId: string;
  unitCode: string;
  clientName: string;
  listPrice: string;
  netPrice: string;
  discountType: string | null;
  discountValue: string;
  discountReason: string | null;
  paidTotal: string;
  requestedByName: string | null;
  createdAt: Date;
};

export async function listPendingDiscountApprovals(): Promise<PendingDiscountApproval[]> {
  return withTransientDbRetry(async () => {
    const rows = await db
      .select({
        bookingId: bookings.id,
        bookingNo: bookings.bookingNo,
        unitId: units.id,
        unitCode: units.unitCode,
        clientName: clients.fullName,
        listPrice: bookings.listPrice,
        netPrice: bookings.netPrice,
        discountType: bookings.discountType,
        discountValue: bookings.discountValue,
        discountReason: bookings.discountReason,
        paidTotal: bookings.paidTotal,
        requestedByName: user.name,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(units, eq(bookings.unitId, units.id))
      .innerJoin(clients, eq(bookings.clientId, clients.id))
      .leftJoin(user, eq(bookings.createdBy, user.id))
      .where(eq(bookings.status, "PENDING_DISCOUNT"))
      .orderBy(desc(bookings.createdAt));
    return rows;
  });
}
