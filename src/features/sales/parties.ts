import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  bookingParties,
  bookings,
  clients,
  nextOfKin,
  saleParties,
  sales,
} from "@/db/schema/sales";
import { ValidationError } from "@/lib/errors";
import type { SalesTx } from "./client-upsert";
import {
  upsertClientAndKin,
  type ClientUpsertInput,
  type KinUpsertInput,
} from "./client-upsert";
import { formatJointNames, MAX_JOINT_BUYERS } from "./schema";

export { formatJointNames, MAX_JOINT_BUYERS };

export type DealPartyClient = {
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
};

export type DealPartyKin = {
  id: string;
  name: string;
  relationPrefix: string;
  relationName: string;
  relation: string;
  cnic: string | null;
  phone: string;
  address: string | null;
};

export type DealParty = {
  sortOrder: number;
  client: DealPartyClient;
  nextOfKin: DealPartyKin | null;
};

export function isJointDeal(parties: DealParty[]): boolean {
  return parties.length > 1;
}

export function partyDisplayName(party: DealParty): string {
  const title = party.client.title?.trim();
  const prefix = title ? (title.endsWith(".") ? title : `${title}.`) : "";
  return [prefix, party.client.fullName].filter(Boolean).join(" ").trim();
}

export async function upsertDealBuyers(
  tx: SalesTx,
  primary: { client: ClientUpsertInput; nextOfKin?: KinUpsertInput | null },
  additional: Array<{ client: ClientUpsertInput; nextOfKin?: KinUpsertInput | null }>,
) {
  const all = [primary, ...additional];
  if (all.length < 1 || all.length > MAX_JOINT_BUYERS) {
    throw new ValidationError(
      `A unit can have between 1 and ${MAX_JOINT_BUYERS} buyers.`,
    );
  }
  const cnics = all.map((b) => b.client.cnic.trim());
  if (new Set(cnics).size !== cnics.length) {
    throw new ValidationError("Each joint buyer must have a distinct CNIC.");
  }

  const saved: Array<{
    client: Awaited<ReturnType<typeof upsertClientAndKin>>["client"];
    kin: Awaited<ReturnType<typeof upsertClientAndKin>>["kin"];
  }> = [];
  for (const buyer of all) {
    const result = await upsertClientAndKin(tx, buyer.client, buyer.nextOfKin);
    if (!result.kin && buyer.nextOfKin) {
      throw new ValidationError("Next of kin is required for every buyer.");
    }
    saved.push(result);
  }
  return saved;
}

export async function insertBookingParties(
  tx: SalesTx,
  bookingId: string,
  clientIds: string[],
) {
  if (clientIds.length === 0) return;
  await tx.insert(bookingParties).values(
    clientIds.map((clientId, index) => ({
      bookingId,
      clientId,
      sortOrder: index,
    })),
  );
}

export async function insertSaleParties(
  tx: SalesTx,
  saleId: string,
  clientIds: string[],
) {
  if (clientIds.length === 0) return;
  await tx.insert(saleParties).values(
    clientIds.map((clientId, index) => ({
      saleId,
      clientId,
      sortOrder: index,
    })),
  );
}

export async function copySalePartiesFromBooking(
  tx: SalesTx,
  saleId: string,
  bookingId: string,
  fallbackClientId: string,
) {
  const existing = await tx
    .select({ clientId: bookingParties.clientId, sortOrder: bookingParties.sortOrder })
    .from(bookingParties)
    .where(eq(bookingParties.bookingId, bookingId))
    .orderBy(asc(bookingParties.sortOrder));
  const clientIds =
    existing.length > 0 ? existing.map((p) => p.clientId) : [fallbackClientId];
  await insertSaleParties(tx, saleId, clientIds);
}

function mapPartyRows(
  rows: Array<{
    sortOrder: number;
    client: typeof clients.$inferSelect;
    kin: typeof nextOfKin.$inferSelect | null;
  }>,
): DealParty[] {
  return rows.map((row) => ({
    sortOrder: row.sortOrder,
    client: {
      id: row.client.id,
      title: row.client.title,
      fullName: row.client.fullName,
      relationPrefix: row.client.relationPrefix,
      relationName: row.client.relationName,
      cnic: row.client.cnic,
      phone: row.client.phone,
      phoneOffice: row.client.phoneOffice,
      phoneRes: row.client.phoneRes,
      mobile2: row.client.mobile2,
      email: row.client.email,
      homeAddress: row.client.homeAddress,
      postalAddress: row.client.postalAddress,
    },
    nextOfKin: row.kin
      ? {
          id: row.kin.id,
          name: row.kin.name,
          relationPrefix: row.kin.relationPrefix,
          relationName: row.kin.relationName,
          relation: row.kin.relation,
          cnic: row.kin.cnic,
          phone: row.kin.phone,
          address: row.kin.address,
        }
      : null,
  }));
}

export async function listBookingParties(bookingId: string): Promise<DealParty[]> {
  const rows = await db
    .select({
      sortOrder: bookingParties.sortOrder,
      client: clients,
      kin: nextOfKin,
    })
    .from(bookingParties)
    .innerJoin(clients, eq(bookingParties.clientId, clients.id))
    .leftJoin(nextOfKin, eq(nextOfKin.clientId, clients.id))
    .where(eq(bookingParties.bookingId, bookingId))
    .orderBy(asc(bookingParties.sortOrder));
  return mapPartyRows(rows);
}

export async function listSaleParties(saleId: string): Promise<DealParty[]> {
  const rows = await db
    .select({
      sortOrder: saleParties.sortOrder,
      client: clients,
      kin: nextOfKin,
    })
    .from(saleParties)
    .innerJoin(clients, eq(saleParties.clientId, clients.id))
    .leftJoin(nextOfKin, eq(nextOfKin.clientId, clients.id))
    .where(eq(saleParties.saleId, saleId))
    .orderBy(asc(saleParties.sortOrder));
  return mapPartyRows(rows);
}

export async function listBookingPartiesByIds(
  bookingIds: string[],
): Promise<Map<string, DealParty[]>> {
  const map = new Map<string, DealParty[]>();
  if (bookingIds.length === 0) return map;
  const rows = await db
    .select({
      bookingId: bookingParties.bookingId,
      sortOrder: bookingParties.sortOrder,
      client: clients,
      kin: nextOfKin,
    })
    .from(bookingParties)
    .innerJoin(clients, eq(bookingParties.clientId, clients.id))
    .leftJoin(nextOfKin, eq(nextOfKin.clientId, clients.id))
    .where(inArray(bookingParties.bookingId, bookingIds))
    .orderBy(asc(bookingParties.sortOrder));
  for (const row of rows) {
    const current = map.get(row.bookingId) ?? [];
    current.push(
      ...mapPartyRows([{ sortOrder: row.sortOrder, client: row.client, kin: row.kin }]),
    );
    map.set(row.bookingId, current);
  }
  return map;
}

export async function listSalePartiesByIds(
  saleIds: string[],
): Promise<Map<string, DealParty[]>> {
  const map = new Map<string, DealParty[]>();
  if (saleIds.length === 0) return map;
  const rows = await db
    .select({
      saleId: saleParties.saleId,
      sortOrder: saleParties.sortOrder,
      client: clients,
      kin: nextOfKin,
    })
    .from(saleParties)
    .innerJoin(clients, eq(saleParties.clientId, clients.id))
    .leftJoin(nextOfKin, eq(nextOfKin.clientId, clients.id))
    .where(inArray(saleParties.saleId, saleIds))
    .orderBy(asc(saleParties.sortOrder));
  for (const row of rows) {
    const current = map.get(row.saleId) ?? [];
    current.push(
      ...mapPartyRows([{ sortOrder: row.sortOrder, client: row.client, kin: row.kin }]),
    );
    map.set(row.saleId, current);
  }
  return map;
}

export async function listBookingPartiesByBookingNo(
  bookingNo: string,
): Promise<DealParty[]> {
  const [row] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(eq(bookings.bookingNo, bookingNo))
    .limit(1);
  if (!row) return [];
  return listBookingParties(row.id);
}

export function fallbackPartyFromPrimary(input: {
  id: string;
  title?: string | null;
  fullName: string;
  relationPrefix?: string | null;
  relationName?: string | null;
  cnic: string;
  phone?: string | null;
  phoneOffice?: string | null;
  phoneRes?: string | null;
  mobile2?: string | null;
  email?: string | null;
  homeAddress?: string | null;
  postalAddress?: string | null;
}): DealParty {
  return {
    sortOrder: 0,
    client: {
      id: input.id,
      title: input.title || "Mr",
      fullName: input.fullName,
      relationPrefix: input.relationPrefix || "S/O",
      relationName: input.relationName || "",
      cnic: input.cnic,
      phone: input.phone || "",
      phoneOffice: input.phoneOffice ?? null,
      phoneRes: input.phoneRes ?? null,
      mobile2: input.mobile2 ?? null,
      email: input.email ?? null,
      homeAddress: input.homeAddress || "",
      postalAddress: input.postalAddress || "",
    },
    nextOfKin: null,
  };
}

export function resolveParties(stored: DealParty[], fallback: DealParty): DealParty[] {
  return stored.length > 0 ? stored : [fallback];
}

/** Units whose active/completed booking or active sale has more than one buyer. */
export async function listJointUnitIds(unitIds: string[]): Promise<Set<string>> {
  if (unitIds.length === 0) return new Set();

  const [bookingRows, saleRows] = await Promise.all([
    db
      .select({ unitId: bookings.unitId })
      .from(bookingParties)
      .innerJoin(bookings, eq(bookingParties.bookingId, bookings.id))
      .where(
        and(
          inArray(bookings.unitId, unitIds),
          inArray(bookings.status, ["ACTIVE", "COMPLETED"]),
        ),
      )
      .groupBy(bookings.id, bookings.unitId)
      .having(sql`count(*) > 1`),
    db
      .select({ unitId: sales.unitId })
      .from(saleParties)
      .innerJoin(sales, eq(saleParties.saleId, sales.id))
      .where(and(inArray(sales.unitId, unitIds), eq(sales.status, "ACTIVE")))
      .groupBy(sales.id, sales.unitId)
      .having(sql`count(*) > 1`),
  ]);

  return new Set([
    ...bookingRows.map((row) => row.unitId),
    ...saleRows.map((row) => row.unitId),
  ]);
}
