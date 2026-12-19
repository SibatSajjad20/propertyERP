import "server-only";

import { and, eq, isNull } from "drizzle-orm";
import type { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import type { UserRole } from "@/db/schema/enums";
import { units, unitStatusHistory } from "@/db/schema/units";
import { effectivePricingArea } from "@/lib/area";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { computeTotalPrice } from "@/lib/money";
import { assertCan } from "@/lib/permissions";
import { assertNoOpenTransfer } from "@/features/transfers/lock";
import { type ChangeUnitStatusInput, STALE_UNIT_MESSAGE } from "./schema";
import {
  assertTransition,
  BOOKING_REF_REQUIRED_MESSAGE,
  CANCELLATION_REASON_MESSAGE,
  NOT_SELLABLE_MESSAGE,
  REVERSE_REASON_MESSAGE,
  REVERSE_REASON_MIN,
} from "./status";

export type UnitTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function asAuditJson(row: object): Record<string, unknown> {
  return JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
}

function staleUnit(): never {
  throw new ConflictError(STALE_UNIT_MESSAGE);
}

export async function changeUnitStatusInTx(
  tx: UnitTx,
  parsed: ChangeUnitStatusInput,
  sessionUser: { id: string | null; role: UserRole },
  options?: { importedSaleCorrection?: boolean },
) {
  assertCan(sessionUser.role, "units.change_status");

  if (parsed.toStatus === "SOLD") {
    assertCan(sessionUser.role, "units.sell");
  }

  const [current] = await tx
    .select()
    .from(units)
    .where(and(eq(units.id, parsed.unitId), isNull(units.archivedAt)))
    .for("update");

  if (!current || current.archivedAt) {
    throw new NotFoundError("Unit not found");
  }
  if (current.version !== parsed.expectedVersion) {
    staleUnit();
  }

  assertTransition(current.status, parsed.toStatus);

  const reversing = current.status === "SOLD" && parsed.toStatus === "AVAILABLE";
  if (reversing) {
    if (options?.importedSaleCorrection) {
      assertCan(sessionUser.role, "sales.correct_imported");
    } else {
      assertCan(sessionUser.role, "units.reverse_sale");
    }
    if (!parsed.reason || parsed.reason.length < REVERSE_REASON_MIN) {
      throw new ValidationError(REVERSE_REASON_MESSAGE);
    }
    await assertNoOpenTransfer(tx, current.id);
  }

  const returningBooking = current.status === "BOOKED" && parsed.toStatus === "AVAILABLE";
  if (returningBooking) {
    assertCan(sessionUser.role, "bookings.cancel");
    if (!parsed.reason || parsed.reason.length < REVERSE_REASON_MIN) {
      throw new ValidationError(CANCELLATION_REASON_MESSAGE);
    }
    await assertNoOpenTransfer(tx, current.id);
  }

  const cancellingReservation =
    current.status === "RESERVED" && parsed.toStatus === "AVAILABLE";
  if (cancellingReservation) {
    assertCan(sessionUser.role, "reservations.cancel");
  }

  if (parsed.toStatus === "RESERVED") {
    assertCan(sessionUser.role, "reservations.create");
  }

  if (parsed.toStatus === "BOOKED") {
    assertCan(sessionUser.role, "bookings.create");
  }

  if (parsed.toStatus === "SOLD") {
    if (!current.isSellable) {
      throw new ValidationError(NOT_SELLABLE_MESSAGE);
    }
    if (!parsed.bookingRef) {
      throw new ValidationError(BOOKING_REF_REQUIRED_MESSAGE);
    }
  }

  const now = new Date();
  const frozenPrice =
    parsed.toStatus === "SOLD"
      ? (parsed.soldPricePkr ??
        computeTotalPrice(
          current.ratePerSqftPkr,
          effectivePricingArea(current.grossAreaSqft, current.netAreaSqft),
          current.priceAdjustmentPkr,
        ))
      : null;
  const historySoldPrice = reversing ? current.soldPricePkr : frozenPrice;
  const historyBookingRef = reversing
    ? current.bookingRef
    : (parsed.bookingRef ?? current.bookingRef ?? null);

  const [row] = await tx
    .update(units)
    .set(
      parsed.toStatus === "SOLD"
        ? {
            status: parsed.toStatus,
            soldPricePkr: frozenPrice,
            soldAt: now,
            soldBy: sessionUser.id,
            bookingRef: parsed.bookingRef ?? current.bookingRef,
            version: current.version + 1,
            updatedAt: now,
          }
        : parsed.toStatus === "BOOKED"
          ? {
              status: parsed.toStatus,
              soldPricePkr: null,
              soldAt: null,
              soldBy: null,
              bookingRef: parsed.bookingRef ?? current.bookingRef,
              version: current.version + 1,
              updatedAt: now,
            }
          : parsed.toStatus === "RESERVED"
            ? {
                status: parsed.toStatus,
                soldPricePkr: null,
                soldAt: null,
                soldBy: null,
                bookingRef: parsed.bookingRef ?? current.bookingRef,
                version: current.version + 1,
                updatedAt: now,
              }
            : {
                status: parsed.toStatus,
                soldPricePkr: null,
                soldAt: null,
                soldBy: null,
                bookingRef: current.bookingRef,
                version: current.version + 1,
                updatedAt: now,
              },
    )
    .where(eq(units.id, current.id))
    .returning();

  if (!row) {
    staleUnit();
  }

  await tx.insert(unitStatusHistory).values({
    unitId: current.id,
    fromStatus: current.status,
    toStatus: parsed.toStatus,
    reason: parsed.reason ?? null,
    bookingRef: historyBookingRef,
    soldPricePkr: historySoldPrice,
    actorId: sessionUser.id,
  });

  await tx.insert(auditLog).values({
    actorId: sessionUser.id,
    entity: "unit",
    entityId: current.id,
    action: reversing
      ? options?.importedSaleCorrection
        ? "IMPORT_SALE_CORRECT"
        : "REVERSE_SALE"
      : parsed.toStatus === "SOLD"
        ? "SALE"
        : "STATUS_CHANGE",
    before: asAuditJson(current),
    after: asAuditJson(row),
  });

  return { row, fromStatus: current.status };
}
