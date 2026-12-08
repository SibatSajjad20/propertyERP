import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { reservations } from "@/db/schema/sales";
import { units } from "@/db/schema/units";
import { invalidateDashboardBundleCache } from "@/features/dashboard/queries";
import { changeUnitStatusInTx } from "@/features/units/status-service";
import { logger } from "@/lib/logger";
import { parseDecimal } from "@/lib/money";

const SWEEP_COOLDOWN_MS = 5 * 60_000;
const LAZY_SWEEP_BATCH_LIMIT = 50;

let nextSweepNotBeforeMs = 0;
let inflightSweep: Promise<{ expiredCount: number; expiredIds: string[] }> | null = null;

/**
 * Pulls the lazy expiration watermark forward when a new tokenless reservation
 * is created with an expiry earlier than the cached next-check time.
 * Purely in-memory — zero DB calls.
 */
export function noteAutoExpirableReservation(expiresAt: Date) {
  const ts = expiresAt.getTime();
  if (!Number.isFinite(ts)) return;
  if (nextSweepNotBeforeMs === 0 || ts < nextSweepNotBeforeMs) {
    nextSweepNotBeforeMs = ts;
  }
}

export function resetAutoExpireCacheForTests() {
  nextSweepNotBeforeMs = 0;
  inflightSweep = null;
}

async function expireCandidates(
  candidates: Array<{ id: string }>,
  now: Date,
): Promise<{ expiredCount: number; expiredIds: string[] }> {
  const expiredIds: string[] = [];

  for (const res of candidates) {
    try {
      const didExpire = await db.transaction(async (tx) => {
        // Re-lock and re-verify ACTIVE + expired + no token money inside the transaction
        // so concurrent extensions, conversions, cancellations, or overlapping runs cannot race.
        // Reservations with token_amount > 0 require manual cancellation by a manager.
        const [lockedRes] = await tx
          .select()
          .from(reservations)
          .where(
            and(
              eq(reservations.id, res.id),
              eq(reservations.status, "ACTIVE"),
              sql`${reservations.expiresAt} < ${now}`,
              sql`${reservations.tokenAmount} <= 0`,
            ),
          )
          .for("update", { skipLocked: true });

        if (!lockedRes) {
          return false;
        }

        if (parseDecimal(lockedRes.tokenAmount ?? "0") > 0n) {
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
        expiredIds.push(res.id);
      }
    } catch (err) {
      logger.error({ err, reservationId: res.id }, "failed to expire reservation");
    }
  }

  if (expiredIds.length > 0) {
    invalidateDashboardBundleCache();
  }

  return { expiredCount: expiredIds.length, expiredIds };
}

/**
 * Expires specific reservation IDs that were already identified as overdue & tokenless
 * by a query that already read those rows (avoids any extra SELECT round-trip).
 */
export async function expireReservationIds(
  ids: string[],
): Promise<{ expiredCount: number; expiredIds: string[] }> {
  if (ids.length === 0) {
    return { expiredCount: 0, expiredIds: [] };
  }
  const uniqueIds = Array.from(new Set(ids));
  return expireCandidates(
    uniqueIds.map((id) => ({ id })),
    new Date(),
  );
}

/**
 * Full cron sweep (invoked by `/api/cron/expire-reservations`).
 * Only auto-expires ACTIVE reservations with no token money (token_amount <= 0).
 */
export async function expireReservationsCron() {
  const now = new Date();
  const expired = await db
    .select({
      id: reservations.id,
      unitId: reservations.unitId,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.status, "ACTIVE"),
        sql`${reservations.expiresAt} < ${now}`,
        sql`${reservations.tokenAmount} <= 0`,
      ),
    );

  const { expiredCount } = await expireCandidates(expired, now);
  return { expiredCount };
}

/**
 * Zero-overhead lazy sweep for pages that don't already query `reservations`
 * (e.g., inventory, unit detail/edit when RESERVED, dashboard cache misses).
 *
 * Uses an in-memory watermark set to `min(earliestUpcomingTokenlessExpiry, now + 5m)`
 * so normal requests perform 0 extra DB queries and concurrent requests coalesce into 1.
 */
export async function maybeExpireOverdueReservations(): Promise<{
  expiredCount: number;
  expiredIds: string[];
}> {
  const nowMs = Date.now();
  if (nowMs < nextSweepNotBeforeMs) {
    return { expiredCount: 0, expiredIds: [] };
  }

  if (inflightSweep) {
    return inflightSweep;
  }

  inflightSweep = (async () => {
    try {
      const now = new Date();
      // Single indexed scan (reservations_status_expires_at_idx) returns both
      // overdue rows to expire right now and the earliest upcoming expiry for the watermark.
      const rows = await db
        .select({
          id: reservations.id,
          expiresAt: reservations.expiresAt,
        })
        .from(reservations)
        .where(
          and(eq(reservations.status, "ACTIVE"), sql`${reservations.tokenAmount} <= 0`),
        )
        .orderBy(asc(reservations.expiresAt))
        .limit(LAZY_SWEEP_BATCH_LIMIT);

      const overdue: Array<{ id: string }> = [];
      let earliestUpcomingMs: number | null = null;

      for (const row of rows) {
        const expMs = new Date(row.expiresAt).getTime();
        if (expMs < now.getTime()) {
          overdue.push({ id: row.id });
        } else if (earliestUpcomingMs === null || expMs < earliestUpcomingMs) {
          earliestUpcomingMs = expMs;
        }
      }

      const result =
        overdue.length > 0
          ? await expireCandidates(overdue, now)
          : { expiredCount: 0, expiredIds: [] };

      const cooldownTarget = Date.now() + SWEEP_COOLDOWN_MS;
      if (overdue.length === LAZY_SWEEP_BATCH_LIMIT) {
        // More overdue rows may remain beyond the batch limit; allow immediate re-check.
        nextSweepNotBeforeMs = 0;
      } else if (earliestUpcomingMs !== null) {
        nextSweepNotBeforeMs = Math.min(earliestUpcomingMs, cooldownTarget);
      } else {
        nextSweepNotBeforeMs = cooldownTarget;
      }

      return result;
    } catch (err) {
      logger.error({ err }, "lazy reservation expiration sweep failed");
      // Back off briefly on transient error so we don't amplify DB issues.
      nextSweepNotBeforeMs = Date.now() + 30_000;
      return { expiredCount: 0, expiredIds: [] };
    } finally {
      inflightSweep = null;
    }
  })();

  return inflightSweep;
}

/**
 * Targeted check for a single unit (only called when unit.status === 'RESERVED').
 * Uses `reservations_unit_id_idx` to release an overdue tokenless hold on that unit
 * immediately even if another serverless instance created a short reservation.
 */
export async function expireOverdueReservationForUnit(unitId: string): Promise<boolean> {
  const now = new Date();
  const rows = await db
    .select({ id: reservations.id })
    .from(reservations)
    .where(
      and(
        eq(reservations.unitId, unitId),
        eq(reservations.status, "ACTIVE"),
        sql`${reservations.expiresAt} < ${now}`,
        sql`${reservations.tokenAmount} <= 0`,
      ),
    )
    .limit(1);

  if (rows.length === 0) {
    return false;
  }

  const { expiredCount } = await expireCandidates(rows, now);
  return expiredCount > 0;
}
