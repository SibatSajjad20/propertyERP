import "server-only";

import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { db, sql, withTransientDbRetry } from "@/db";
import { user } from "@/db/schema/auth";
import type { AgreementStatus } from "@/db/schema/enums";
import { blocks, categories, floors } from "@/db/schema/property";
import {
  agreements,
  bookings,
  clients,
  installments,
  nextOfKin,
  payments,
  sales,
} from "@/db/schema/sales";
import {
  listBookingParties,
  listSaleParties,
  resolveParties,
} from "@/features/sales/parties";
import { units } from "@/db/schema/units";
import {
  CLIENT_DOCUMENTS_BUCKET,
  SIGNED_READ_SECONDS,
} from "@/features/documents/constants";
import { effectivePricingArea, formatUnitDisplayCode } from "@/lib/area";
import { getSupabaseServer, isStorageConfigured } from "@/lib/supabase-server";

function toIsoDate(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const d = new Date(val);
  return isNaN(d.getTime()) ? String(val) : d.toISOString();
}

function requireIsoDate(
  val: Date | string | null | undefined,
  fallback?: string,
): string {
  return toIsoDate(val) ?? fallback ?? new Date().toISOString();
}

export interface AgreementListItem {
  id: string;
  agreementNo: string;
  status: AgreementStatus;
  bookingId: string | null;
  bookingNo: string | null;
  saleId: string | null;
  unitId: string;
  unitCode: string;
  unitDisplay: string;
  floorName: string;
  categoryName: string;
  clientId: string;
  clientName: string;
  clientCnic: string;
  clientPhone: string;
  sellerName: string;
  agreementDate: string;
  anticipatedCompletionDate: string;
  hasSignedCopy: boolean;
  signedFileName: string | null;
  createdAt: string;
}

export async function listAgreements(filters?: {
  status?: AgreementStatus | "ALL";
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<AgreementListItem[]> {
  return withTransientDbRetry(async () => {
    const conditions = [];
    if (filters?.status && filters.status !== "ALL") {
      conditions.push(eq(agreements.status, filters.status));
    }
    if (filters?.q?.trim()) {
      const term = `%${filters.q.trim()}%`;
      conditions.push(
        or(
          ilike(agreements.agreementNo, term),
          ilike(clients.fullName, term),
          ilike(clients.cnic, term),
          ilike(units.unitCode, term),
        ),
      );
    }

    const rows = await db
      .select({
        id: agreements.id,
        agreementNo: agreements.agreementNo,
        status: agreements.status,
        bookingId: agreements.bookingId,
        bookingNo: bookings.bookingNo,
        saleId: agreements.saleId,
        unitId: units.id,
        unitCode: units.unitCode,
        floorName: floors.name,
        categoryName: categories.name,
        clientId: clients.id,
        clientName: clients.fullName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        sellerName: agreements.sellerName,
        agreementDate: agreements.agreementDate,
        anticipatedCompletionDate: agreements.anticipatedCompletionDate,
        signedStoragePath: agreements.signedStoragePath,
        signedFileName: agreements.signedFileName,
        createdAt: agreements.createdAt,
      })
      .from(agreements)
      .innerJoin(units, eq(agreements.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(agreements.clientId, clients.id))
      .leftJoin(bookings, eq(agreements.bookingId, bookings.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(agreements.createdAt))
      .limit(Math.min(Math.max(filters?.limit ?? 500, 1), 2000))
      .offset(Math.max(filters?.offset ?? 0, 0));

    return rows.map((r) => ({
      id: r.id,
      agreementNo: r.agreementNo,
      status: r.status,
      bookingId: r.bookingId,
      bookingNo: r.bookingNo,
      saleId: r.saleId,
      unitId: r.unitId,
      unitCode: r.unitCode,
      unitDisplay: formatUnitDisplayCode(r.unitCode, r.categoryName),
      floorName: r.floorName,
      categoryName: r.categoryName,
      clientId: r.clientId,
      clientName: r.clientName,
      clientCnic: r.clientCnic,
      clientPhone: r.clientPhone,
      sellerName: r.sellerName,
      agreementDate: requireIsoDate(r.agreementDate),
      anticipatedCompletionDate: r.anticipatedCompletionDate,
      hasSignedCopy: Boolean(r.signedStoragePath),
      signedFileName: r.signedFileName,
      createdAt: requireIsoDate(r.createdAt),
    }));
  });
}

export async function getAgreementDetail(id: string) {
  return withTransientDbRetry(async () => {
    const [row] = await db
      .select({
        agreement: agreements,
        unitCode: units.unitCode,
        unitNumber: units.unitNumber,
        netAreaSqft: units.netAreaSqft,
        grossAreaSqft: units.grossAreaSqft,
        floorName: floors.name,
        blockName: blocks.name,
        categoryName: categories.name,
        clientTitle: clients.title,
        clientName: clients.fullName,
        clientRelationPrefix: clients.relationPrefix,
        clientRelationName: clients.relationName,
        clientCnic: clients.cnic,
        clientPhone: clients.phone,
        clientEmail: clients.email,
        clientAddress: clients.homeAddress,
        bookingNo: bookings.bookingNo,
        bookingNetPrice: bookings.netPrice,
        bookingDownPayment: bookings.downPayment,
        bookingPossessionAmount: bookings.possessionAmount,
        bookingPostPossessionAmount: bookings.postPossessionAmount,
        bookingPostPossessionDueDate: bookings.postPossessionDueDate,
        bookingBalloonTotalAmount: bookings.balloonTotalAmount,
        bookingTokenAdjusted: bookings.tokenAdjustedAmount,
        bookingPlan: bookings.plan,
        salePrice: sales.salePrice,
        saleApplicationFormNo: sales.applicationFormNo,
        createdByName: user.name,
      })
      .from(agreements)
      .innerJoin(units, eq(agreements.unitId, units.id))
      .innerJoin(floors, eq(units.floorId, floors.id))
      .innerJoin(blocks, eq(floors.blockId, blocks.id))
      .innerJoin(categories, eq(units.categoryId, categories.id))
      .innerJoin(clients, eq(agreements.clientId, clients.id))
      .leftJoin(bookings, eq(agreements.bookingId, bookings.id))
      .leftJoin(sales, eq(agreements.saleId, sales.id))
      .leftJoin(user, eq(agreements.createdBy, user.id))
      .where(eq(agreements.id, id))
      .limit(1);

    if (!row) return null;

    const [kin] = await db
      .select()
      .from(nextOfKin)
      .where(eq(nextOfKin.clientId, row.agreement.clientId))
      .limit(1);

    const scheduleRows = row.agreement.bookingId
      ? await db
          .select()
          .from(installments)
          .where(eq(installments.bookingId, row.agreement.bookingId))
          .orderBy(asc(installments.seq))
      : [];

    const [downPaymentPayment] = row.agreement.bookingId
      ? await db
          .select({
            receiptNo: payments.receiptNo,
            paidAt: payments.paidAt,
            amount: payments.amount,
          })
          .from(payments)
          .where(
            and(
              eq(payments.bookingId, row.agreement.bookingId),
              eq(payments.isVoided, false),
              eq(payments.category, "DOWN_PAYMENT"),
            ),
          )
          .limit(1)
      : [];

    let signedDownloadUrl: string | null = null;
    if (row.agreement.signedStoragePath && isStorageConfigured()) {
      try {
        const supabase = getSupabaseServer();
        const { data } = await supabase.storage
          .from(CLIENT_DOCUMENTS_BUCKET)
          .createSignedUrl(row.agreement.signedStoragePath, SIGNED_READ_SECONDS);
        signedDownloadUrl = data?.signedUrl ?? null;
      } catch {
        signedDownloadUrl = null;
      }
    }

    const storedParties = row.agreement.bookingId
      ? await listBookingParties(row.agreement.bookingId)
      : row.agreement.saleId
        ? await listSaleParties(row.agreement.saleId)
        : [];
    const parties = resolveParties(storedParties, {
      sortOrder: 0,
      client: {
        id: row.agreement.clientId,
        title: row.clientTitle || (row.clientRelationPrefix === "W/O" ? "Mrs" : "Mr"),
        fullName: row.clientName,
        relationPrefix: row.clientRelationPrefix,
        relationName: row.clientRelationName,
        cnic: row.clientCnic,
        phone: row.clientPhone,
        phoneOffice: null,
        phoneRes: null,
        mobile2: null,
        email: row.clientEmail,
        homeAddress: row.clientAddress,
        postalAddress: row.clientAddress,
      },
      nextOfKin: kin
        ? {
            id: kin.id,
            name: kin.name,
            relationPrefix: kin.relationPrefix,
            relationName: kin.relationName,
            relation: kin.relation,
            cnic: kin.cnic,
            phone: kin.phone,
            address: kin.address,
          }
        : null,
    });
    const buyers = parties.map((p) => ({
      title: p.client.title || (p.client.relationPrefix === "W/O" ? "Mrs" : "Mr"),
      fullName: p.client.fullName,
      relationPrefix: p.client.relationPrefix,
      relationName: p.client.relationName,
      cnic: p.client.cnic,
      nationality: row.agreement.buyerNationality,
      address: p.client.homeAddress,
      phone: p.client.phone,
      email: p.client.email ?? "",
    }));
    const nominees = parties
      .map((p) => p.nextOfKin)
      .filter((k): k is NonNullable<typeof k> => Boolean(k))
      .map((k) => ({
        name: k.name,
        relationPrefix: k.relationPrefix,
        relationName: k.relationName,
        relation: k.relation,
        cnic: k.cnic ?? "",
        nationality: row.agreement.nomineeNationality,
        address: k.address ?? row.clientAddress,
        phone: k.phone,
      }));

    return {
      agreement: {
        ...row.agreement,
        agreementDate: requireIsoDate(row.agreement.agreementDate),
        signedUploadedAt: toIsoDate(row.agreement.signedUploadedAt),
        createdAt: requireIsoDate(row.agreement.createdAt),
        updatedAt: requireIsoDate(row.agreement.updatedAt),
      },
      unit: {
        id: row.agreement.unitId,
        unitCode: row.unitCode,
        unitDisplay: formatUnitDisplayCode(row.unitCode, row.categoryName),
        floorName: row.floorName,
        blockName: row.blockName,
        categoryName: row.categoryName,
        grossAreaSqft: effectivePricingArea(row.grossAreaSqft, row.netAreaSqft),
      },
      buyer: {
        id: row.agreement.clientId,
        title: row.clientTitle || (row.clientRelationPrefix === "W/O" ? "Mrs" : "Mr"),
        fullName: row.clientName,
        relationPrefix: row.clientRelationPrefix,
        relationName: row.clientRelationName,
        cnic: row.clientCnic,
        phone: row.clientPhone,
        email: row.clientEmail ?? "",
        address: row.clientAddress,
        nationality: row.agreement.buyerNationality,
      },
      nominee: kin
        ? {
            name: kin.name,
            relationPrefix: kin.relationPrefix,
            relationName: kin.relationName,
            relation: kin.relation,
            cnic: kin.cnic ?? "",
            phone: kin.phone,
            address: kin.address ?? row.clientAddress,
            nationality: row.agreement.nomineeNationality,
          }
        : null,
      buyers,
      nominees,
      financials: {
        bookingNo: row.bookingNo,
        saleApplicationFormNo: row.saleApplicationFormNo,
        totalPricePkr: row.bookingNetPrice ?? row.salePrice ?? "0.00",
        bookingAmountPkr: row.bookingDownPayment ?? row.salePrice ?? "0.00",
        possessionAmountPkr: row.bookingPossessionAmount ?? "0.00",
        postPossessionAmountPkr: row.bookingPostPossessionAmount ?? "0.00",
        postPossessionDueDate: toIsoDate(row.bookingPostPossessionDueDate),
        balloonTotalAmountPkr: row.bookingBalloonTotalAmount ?? "0.00",
        tokenAdjustedAmountPkr: row.bookingTokenAdjusted ?? "0.00",
        plan: row.bookingPlan ?? "FULL",
        downPaymentReceiptNo: downPaymentPayment?.receiptNo ?? null,
        downPaymentPaidAt: toIsoDate(downPaymentPayment?.paidAt),
        downPaymentPaidAmountPkr:
          downPaymentPayment?.amount ?? row.bookingDownPayment ?? row.salePrice ?? "0.00",
      },
      scheduleRows: scheduleRows.map((i) => ({
        seq: i.seq,
        type: i.type,
        label: i.label || `Installment #${i.seq}`,
        dueDate: requireIsoDate(i.dueDate),
        amountPkr: i.amount,
        paidDate: toIsoDate(i.paidAt),
        paidAmountPkr: i.paidAmount,
        receiptNo: i.receiptNos || "—",
        surchargePkr: i.surchargePaidAmount || "0",
        status: i.status,
      })),
      createdByName: row.createdByName,
      signedDownloadUrl,
    };
  });
}

export interface AgreementCandidate {
  kind: "BOOKING" | "SALE";
  id: string;
  refNo: string;
  unitDisplay: string;
  floorName: string;
  clientName: string;
  clientCnic: string;
  totalPricePkr: string;
}

export async function listAgreementCandidates(): Promise<AgreementCandidate[]> {
  return withTransientDbRetry(async () => {
    const rows = await sql<
      Array<{
        kind: "BOOKING" | "SALE";
        id: string;
        refNo: string;
        unitCode: string;
        categoryName: string;
        floorName: string;
        clientName: string;
        clientCnic: string;
        totalPricePkr: string;
      }>
    >`
      (
        select 
          'BOOKING' as kind,
          b.id,
          b.booking_no as "refNo",
          u.unit_code as "unitCode",
          cat.name as "categoryName",
          f.name as "floorName",
          c.full_name as "clientName",
          c.cnic as "clientCnic",
          b.net_price::text as "totalPricePkr"
        from bookings b
        inner join units u on b.unit_id = u.id
        inner join floors f on u.floor_id = f.id
        inner join categories cat on u.category_id = cat.id
        inner join clients c on b.client_id = c.id
        where b.status in ('ACTIVE', 'COMPLETED')
        order by b.created_at desc
        limit 200
      )
      union all
      (
        select 
          'SALE' as kind,
          s.id,
          s.application_form_no as "refNo",
          u.unit_code as "unitCode",
          cat.name as "categoryName",
          f.name as "floorName",
          c.full_name as "clientName",
          c.cnic as "clientCnic",
          s.sale_price::text as "totalPricePkr"
        from sales s
        inner join units u on s.unit_id = u.id
        inner join floors f on u.floor_id = f.id
        inner join categories cat on u.category_id = cat.id
        inner join clients c on s.client_id = c.id
        where s.status = 'ACTIVE' and s.booking_id is null
        order by s.sold_at desc
        limit 200
      )
    `;

    return rows.map((r) => ({
      kind: r.kind,
      id: r.id,
      refNo: r.refNo,
      unitDisplay: formatUnitDisplayCode(r.unitCode, r.categoryName),
      floorName: r.floorName,
      clientName: r.clientName,
      clientCnic: r.clientCnic,
      totalPricePkr: r.totalPricePkr,
    }));
  });
}
