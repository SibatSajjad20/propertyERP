import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { reservations } from "@/db/schema/sales";
import { units } from "@/db/schema/units";
import { invalidateDashboardBundleCache } from "@/features/dashboard/queries";
import { changeUnitStatusInTx } from "@/features/units/status-service";
import { logger } from "@/lib/logger";

export async function expireReservationsCron() {
  const now = new Date();
  const expired = await db
    .select({
      id: reservations.id,
      unitId: reservations.unitId,
    })
    .from(reservations)
    .where(
      and(eq(reservations.status, "ACTIVE"), sql`${reservations.expiresAt} < ${now}`),
    );

  let expiredCount = 0;
  for (const res of expired) {
    try {
      const didExpire = await db.transaction(async (tx) => {
        // Re-lock and re-verify ACTIVE + expired inside the transaction so concurrent
        // extensions, conversions, cancellations, or overlapping cron runs cannot race.
        const [lockedRes] = await tx
          .select()
          .from(reservations)
          .where(
            and(
              eq(reservations.id, res.id),
              eq(reservations.status, "ACTIVE"),
              sql`${reservations.expiresAt} < ${now}`,
            ),
          )
          .for("update", { skipLocked: true });

        if (!lockedRes) {
          return false;
        }

        const [unit] = await tx
          .select()
          .from(units)
          .where(eq(units.id, lockedRes.unitId))
          .for("update");

        if (unit && unit.status === "RESERVED") {
          await changeUnitStatusInTx(
            tx,
            {
              unitId: unit.id,
              expectedVersion: unit.version,
              toStatus: "AVAILABLE",
              reason: "Reservation expired automatically",
            },
            { id: null, role: "ADMIN" },
          );
        }

        await tx
          .update(reservations)
          .set({
            status: "EXPIRED",
            updatedAt: new Date(),
          })
          .where(eq(reservations.id, lockedRes.id));

        return true;
      });
      if (didExpire) {
        expiredCount++;
      }
    } catch (err) {
      logger.error({ err, reservationId: res.id }, "failed to expire reservation");
    }
  }

  if (expiredCount > 0) {
    invalidateDashboardBundleCache();
  }

  return { expiredCount };
}
