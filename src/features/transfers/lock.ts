import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { unitTransfers } from "@/db/schema/transfers";
import { ValidationError } from "@/lib/errors";
import { OPEN_TRANSFER_STATUSES, TRANSFER_OPEN_ERROR } from "./constants";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function findOpenTransferForUnit(tx: Tx, unitId: string) {
  const [row] = await tx
    .select({
      id: unitTransfers.id,
      transferNo: unitTransfers.transferNo,
      status: unitTransfers.status,
    })
    .from(unitTransfers)
    .where(
      and(
        eq(unitTransfers.unitId, unitId),
        inArray(unitTransfers.status, [...OPEN_TRANSFER_STATUSES]),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function assertNoOpenTransfer(tx: Tx, unitId: string) {
  const open = await findOpenTransferForUnit(tx, unitId);
  if (open) {
    throw new ValidationError(TRANSFER_OPEN_ERROR);
  }
}
