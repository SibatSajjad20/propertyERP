import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRole } from "@/db/schema/enums";
import { ConflictError } from "@/lib/errors";

vi.mock("@/lib/auth", () => ({
  requireSession: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    transaction: vi.fn(),
  },
  withTransientDbRetry: vi.fn(async <T>(fn: () => Promise<T>) => fn()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/features/sales/document-numbers", () => ({
  allocatePaymentReceiptNumber: vi.fn(async () => "SM-REC-2026-0777"),
}));

vi.mock("@/features/dashboard/queries", () => ({
  getDashboardBundle: vi.fn(async () => ({
    stats: {},
    attention: {},
    floors: [],
    blocks: [],
    salesOverTime: [],
    collectionsByMonth: [],
    receivablePkr: "0",
    activeBookingsCount: 0,
    monthCollectedPkr: "0",
    lastMonthCollectedPkr: "0",
    recentBookings: [],
    overdueInstallments: [],
    dueNext7DaysInstallments: [],
  })),
  getDashboardFilterOptions: vi.fn(async () => ({ properties: [], blocks: [] })),
  getDashboardStats: vi.fn(async () => ({})),
  getRecentActivity: vi.fn(async () => [{ id: "act-1" }]),
  invalidateDashboardBundleCache: vi.fn(),
  invalidateNavCountsCache: vi.fn(),
}));

import { db } from "@/db";
import { bookings, payments } from "@/db/schema/sales";
import { requireSession } from "@/lib/auth";
import { getRecentActivity } from "@/features/dashboard/queries";
import { getDashboardData } from "@/features/dashboard/actions";
import { recordInstallmentPayment } from "@/features/installments/actions";

const BOOKING_A = "11111111-1111-4111-8111-111111111111";
const BOOKING_B = "22222222-2222-4222-8222-222222222222";
const UNIT_ID = "33333333-3333-4333-8333-333333333333";
const PAYMENT_ID = "44444444-4444-4444-8444-444444444444";

function mockRole(role: UserRole) {
  vi.mocked(requireSession).mockResolvedValue({
    user: { id: `${role.toLowerCase()}-1`, role, name: role },
  } as Awaited<ReturnType<typeof requireSession>>);
}

describe("C4 (Part 2): Payment idempotencyKey deduplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns existing payment cleanly on idempotent retry even after booking is COMPLETED", async () => {
    mockRole("SALES");
    const insertSpy = vi.fn();
    const existingPayment = {
      id: PAYMENT_ID,
      bookingId: BOOKING_A,
      receiptNo: "SM-REC-2026-0100",
      idempotencyKey: "idem-retry-12345678",
      amount: "500000.00",
    };

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === bookings) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: BOOKING_A,
                    unitId: UNIT_ID,
                    status: "COMPLETED",
                    netPrice: "5000000.00",
                    paidTotal: "5000000.00",
                  },
                ],
              }),
            };
          }
          if (table === payments) {
            return {
              where: () => ({
                limit: async () => [existingPayment],
              }),
            };
          }
          return { where: () => ({ limit: async () => [] }) };
        },
      }),
      insert: insertSpy,
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const res = await recordInstallmentPayment({
      bookingId: BOOKING_A,
      amountPkr: "500000.00",
      method: "BANK_TRANSFER",
      idempotencyKey: "idem-retry-12345678",
    });

    expect(res.payment.id).toBe(PAYMENT_ID);
    expect(res.receiptNo).toBe("SM-REC-2026-0100");
    expect(res.isCompleted).toBe(true);
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("rejects idempotencyKey reuse across a different booking with ConflictError", async () => {
    mockRole("SALES");
    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === bookings) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: BOOKING_A,
                    unitId: UNIT_ID,
                    status: "ACTIVE",
                    netPrice: "5000000.00",
                    paidTotal: "1000000.00",
                  },
                ],
              }),
            };
          }
          if (table === payments) {
            return {
              where: () => ({
                limit: async () => [
                  {
                    id: PAYMENT_ID,
                    bookingId: BOOKING_B,
                    receiptNo: "SM-REC-2026-0100",
                    idempotencyKey: "idem-other-booking-1",
                  },
                ],
              }),
            };
          }
          return { where: () => ({ limit: async () => [] }) };
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(
      recordInstallmentPayment({
        bookingId: BOOKING_A,
        amountPkr: "500000.00",
        method: "CASH",
        idempotencyKey: "idem-other-booking-1",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("L3: Dashboard activity feed gated on audit.read permission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides audit activity from SALES and INVENTORY_MANAGER, allows ADMIN", async () => {
    mockRole("SALES");
    const salesData = await getDashboardData();
    expect(salesData.activities).toEqual([]);
    expect(getRecentActivity).not.toHaveBeenCalled();

    mockRole("INVENTORY_MANAGER");
    const mgrData = await getDashboardData();
    expect(mgrData.activities).toEqual([]);
    expect(getRecentActivity).not.toHaveBeenCalled();

    mockRole("ADMIN");
    const adminData = await getDashboardData();
    expect(adminData.activities).toHaveLength(1);
    expect(getRecentActivity).toHaveBeenCalledTimes(1);
  });
});

describe("L1, L2, M4, H5: Production config hardening & migration DDL verification", () => {
  it("drops unsafe-eval from production CSP in next.config.ts", () => {
    const src = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");
    expect(src).toContain("? \"script-src 'self' 'unsafe-inline' 'unsafe-eval'\"");
    expect(src).toContain(": \"script-src 'self' 'unsafe-inline'\"");
  });

  it("guards fallback seed passwords in production in src/db/seed.ts", () => {
    const src = readFileSync(resolve(process.cwd(), "src/db/seed.ts"), "utf8");
    expect(src).toContain('const isProd = process.env.NODE_ENV === "production"');
    expect(src).toContain("mustChangePassword: isProd");
    expect(src).toContain(
      "!isProd || (process.env.INVENTORY_EMAIL && process.env.INVENTORY_PASSWORD)",
    );
    expect(src).toContain(
      "!isProd || (process.env.SALES_EMAIL && process.env.SALES_PASSWORD)",
    );
  });

  it("migration 0018 creates rate_limit, payments.idempotency_key, missing indexes, and active-per-unit partial uniques", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "src/db/migrations/0018_powerful_the_leader.sql"),
      "utf8",
    );
    expect(sql).toContain('CREATE TABLE "rate_limit"');
    expect(sql).toContain('ALTER TABLE "payments" ADD COLUMN "idempotency_key" text');
    expect(sql).toContain('CREATE UNIQUE INDEX "payments_idempotency_key_idx"');
    expect(sql).toContain('CREATE INDEX "account_user_id_idx"');
    expect(sql).toContain('CREATE INDEX "session_expires_at_idx"');
    expect(sql).toContain('CREATE INDEX "units_sold_at_idx"');
    expect(sql).toContain('CREATE INDEX "audit_log_entity_created_at_idx"');
    expect(sql).toContain('CREATE INDEX "audit_log_action_created_at_idx"');
    expect(sql).toContain('CREATE INDEX "installments_status_due_date_idx"');
    expect(sql).toContain('CREATE INDEX "reservations_status_expires_at_idx"');
    expect(sql).toContain('CREATE UNIQUE INDEX "bookings_one_active_per_unit_idx"');
    expect(sql).toContain('CREATE UNIQUE INDEX "reservations_one_active_per_unit_idx"');
    expect(sql).toContain('CREATE UNIQUE INDEX "sales_one_active_per_unit_idx"');
  });
});
