import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import type { UserRole } from "@/db/schema/enums";

vi.mock("@/lib/auth", () => ({
  requireSession: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(),
    execute: vi.fn(),
    transaction: vi.fn(),
  },
  withTransientDbRetry: vi.fn(async <T>(fn: () => Promise<T>) => fn()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/features/sales/document-numbers", () => ({
  allocatePaymentReceiptNumber: vi.fn(async () => "SM-REC-2026-0099"),
  allocateBookingNumber: vi.fn(async () => "SM-BK-2026-0001"),
  allocateDocumentNumbers: vi.fn(async () => ({
    serialNo: 1,
    applicationFormNo: "SM-GF-S12-26-001",
    registrationNo: "ASSH-GF-S12-26-SM001",
  })),
  allocateReceiptNumber: vi.fn(async () => "SM-DPR-26-0001"),
  allocateTokenReceiptNumber: vi.fn(async () => "SM-TOK-2026-0001"),
}));

import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { bookings, installments, payments, reservations, sales } from "@/db/schema/sales";
import { units, unitStatusHistory } from "@/db/schema/units";
import { proxy } from "@/proxy";
import {
  expireReservationsCron,
  maybeExpireOverdueReservations,
  noteAutoExpirableReservation,
  resetAutoExpireCacheForTests,
} from "@/features/sales/cron";
import {
  editPayment,
  recordInstallmentPayment,
  rescheduleInstallments,
  voidPayment,
} from "@/features/installments/actions";
import { recordPayment } from "@/features/sales/actions";
import {
  getDashboardBundle,
  invalidateDashboardBundleCache,
} from "@/features/dashboard/queries";
import { requireSession } from "@/lib/auth";

const BOOKING_ID = "11111111-1111-4111-8111-111111111111";
const UNIT_ID = "22222222-2222-4222-8222-222222222222";
const CLIENT_ID = "33333333-3333-4333-8333-333333333333";
const PAYMENT_1_ID = "44444444-4444-4444-8444-444444444444";
const PAYMENT_2_ID = "55555555-5555-4555-8555-555555555555";
const INST_1_ID = "66666666-6666-4666-8666-666666666666";
const INST_2_ID = "77777777-7777-4777-8777-777777777777";
const RES_ID = "88888888-8888-4888-8888-888888888888";

function mockRole(role: UserRole) {
  vi.mocked(requireSession).mockResolvedValue({
    user: { id: `${role.toLowerCase()}-user-1`, role, name: role },
  } as Awaited<ReturnType<typeof requireSession>>);
}

describe("C2: Proxy & Reservation Expiry Cron", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows /api/cron/expire-reservations without a session cookie while redirecting protected routes", () => {
    const cronReq = new NextRequest(
      "https://erp.example.com/api/cron/expire-reservations",
      {
        headers: { authorization: "Bearer test-secret" },
      },
    );
    const cronRes = proxy(cronReq);
    expect(cronRes.status).toBe(200);
    expect(cronRes.headers.get("location")).toBeNull();

    const appReq = new NextRequest("https://erp.example.com/dashboard");
    const appRes = proxy(appReq);
    expect(appRes.status).toBe(307);
    expect(appRes.headers.get("location")).toBe("https://erp.example.com/login");
  });

  it("expires reservation using nullable actorId (null, never 'system') and FOR UPDATE SKIP LOCKED", async () => {
    const selectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: RES_ID, unitId: UNIT_ID }]),
    };
    vi.mocked(db.select).mockReturnValue(selectChain as never);

    const insertedHistory: Array<Record<string, unknown>> = [];
    const insertedAudit: Array<Record<string, unknown>> = [];
    const lockCalls: Array<{ table: unknown; mode: string; opts: unknown }> = [];
    const reservationUpdates: Array<Record<string, unknown>> = [];

    const unitRow = {
      id: UNIT_ID,
      unitCode: "GF-01",
      status: "RESERVED" as const,
      isSellable: true,
      version: 3,
      archivedAt: null,
      ratePerSqftPkr: "20000.00",
      netAreaSqft: "500.00",
      grossAreaSqft: "500.00",
      priceAdjustmentPkr: "0",
      soldPricePkr: null,
      bookingRef: "RES-GF-01",
    };

    vi.mocked(db.transaction).mockImplementation(async (fn) => {
      let currentTable: unknown = null;
      const tx = {
        select: () => tx,
        from: (table: unknown) => {
          currentTable = table;
          return tx;
        },
        where: () => tx,
        for: async (mode: string, opts?: unknown) => {
          lockCalls.push({ table: currentTable, mode, opts });
          if (currentTable === reservations) {
            return [{ id: RES_ID, unitId: UNIT_ID, status: "ACTIVE" }];
          }
          if (currentTable === units) {
            return [unitRow];
          }
          return [];
        },
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: () => ({
              returning: async () => {
                if (table === units) return [{ ...unitRow, ...values }];
                return [];
              },
              then: (resolve: (v: unknown) => void) => {
                if (table === reservations) reservationUpdates.push(values);
                resolve(undefined);
              },
            }),
          }),
        }),
        insert: (table: unknown) => ({
          values: async (values: Record<string, unknown>) => {
            if (table === unitStatusHistory) insertedHistory.push(values);
            if (table === auditLog) insertedAudit.push(values);
          },
        }),
      };
      return fn(tx as never);
    });

    const result = await expireReservationsCron();

    expect(result).toEqual({ expiredCount: 1 });
    expect(lockCalls[0]).toEqual({
      table: reservations,
      mode: "update",
      opts: { skipLocked: true },
    });
    expect(insertedHistory).toHaveLength(1);
    expect(insertedHistory[0]?.actorId).toBeNull();
    expect(insertedAudit).toHaveLength(1);
    expect(insertedAudit[0]?.actorId).toBeNull();
    expect(reservationUpdates).toEqual([expect.objectContaining({ status: "EXPIRED" })]);
  });

  it("skips expiring a reservation if concurrently extended/converted/locked inside tx", async () => {
    const selectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: RES_ID, unitId: UNIT_ID }]),
    };
    vi.mocked(db.select).mockReturnValue(selectChain as never);

    let unitQueried = false;
    vi.mocked(db.transaction).mockImplementation(async (fn) => {
      let currentTable: unknown = null;
      const tx = {
        select: () => tx,
        from: (table: unknown) => {
          currentTable = table;
          return tx;
        },
        where: () => tx,
        for: async () => {
          if (currentTable === reservations) return []; // already extended or locked
          if (currentTable === units) unitQueried = true;
          return [];
        },
      };
      return fn(tx as never);
    });

    const result = await expireReservationsCron();
    expect(result).toEqual({ expiredCount: 0 });
    expect(unitQueried).toBe(false);
  });

  it("never auto-expires reservations that have token money recorded (manual cancellation required)", async () => {
    const selectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: RES_ID, unitId: UNIT_ID }]),
    };
    vi.mocked(db.select).mockReturnValue(selectChain as never);

    let unitQueried = false;
    let reservationUpdated = false;
    vi.mocked(db.transaction).mockImplementation(async (fn) => {
      let currentTable: unknown = null;
      const tx = {
        select: () => tx,
        from: (table: unknown) => {
          currentTable = table;
          return tx;
        },
        where: () => tx,
        for: async () => {
          if (currentTable === reservations) {
            return [
              { id: RES_ID, unitId: UNIT_ID, status: "ACTIVE", tokenAmount: "50000.00" },
            ];
          }
          if (currentTable === units) unitQueried = true;
          return [];
        },
        update: () => ({
          set: () => ({
            where: async () => {
              reservationUpdated = true;
            },
          }),
        }),
      };
      return fn(tx as never);
    });

    const result = await expireReservationsCron();
    expect(result).toEqual({ expiredCount: 0 });
    expect(unitQueried).toBe(false);
    expect(reservationUpdated).toBe(false);
  });

  it("maybeExpireOverdueReservations uses in-memory watermark to avoid extra DB visits and coalesces concurrent sweeps", async () => {
    resetAutoExpireCacheForTests();
    const futureExpiry = new Date(Date.now() + 2 * 60_000);
    const selectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ id: RES_ID, expiresAt: futureExpiry }]),
    };
    vi.mocked(db.select).mockReturnValue(selectChain as never);

    // Concurrent calls coalesce into a single DB query
    const [r1, r2] = await Promise.all([
      maybeExpireOverdueReservations(),
      maybeExpireOverdueReservations(),
    ]);
    expect(r1).toEqual({ expiredCount: 0, expiredIds: [] });
    expect(r2).toEqual({ expiredCount: 0, expiredIds: [] });
    expect(db.select).toHaveBeenCalledTimes(1);

    // Subsequent calls before the watermark perform ZERO extra DB queries
    await maybeExpireOverdueReservations();
    await maybeExpireOverdueReservations();
    expect(db.select).toHaveBeenCalledTimes(1);

    // Recording a newly created reservation that expires immediately pulls the watermark forward
    noteAutoExpirableReservation(new Date(Date.now() - 1_000));
    await maybeExpireOverdueReservations();
    expect(db.select).toHaveBeenCalledTimes(2);
  });
});

describe("C3 & C4: Installment Payment Integrity, Lock Order, Reschedule & Overpayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makePaymentFixture(overrides?: {
    bookingStatus?: "ACTIVE" | "COMPLETED" | "RETURNED" | "CANCELLED";
    bookingPaidTotal?: string;
    bookingNetPrice?: string;
    unitStatus?: "BOOKED" | "SOLD";
    instRows?: Array<Record<string, unknown>>;
    paymentRows?: Array<Record<string, unknown>>;
  }) {
    const bookingRow = {
      id: BOOKING_ID,
      unitId: UNIT_ID,
      clientId: CLIENT_ID,
      bookingNo: "SM-BK-2026-0001",
      serialNo: 1,
      applicationFormNo: "SM-GF-01-26-001",
      registrationNo: "ASSH-GF-01-26-SM001",
      netPrice: overrides?.bookingNetPrice ?? "500000.00",
      downPayment: "100000.00",
      tokenAdjustedAmount: "0.00",
      paidTotal: overrides?.bookingPaidTotal ?? "300000.00",
      status: overrides?.bookingStatus ?? "ACTIVE",
      surchargeExempt: false,
    };

    const unitRow = {
      id: UNIT_ID,
      unitCode: "GF-01",
      status: overrides?.unitStatus ?? "BOOKED",
      isSellable: true,
      version: 2,
      archivedAt: null,
      ratePerSqftPkr: "20000.00",
      netAreaSqft: "500.00",
      grossAreaSqft: "500.00",
      priceAdjustmentPkr: "0",
      soldPricePkr: null,
      bookingRef: "SM-BK-2026-0001",
    };

    const instRows = overrides?.instRows ?? [
      {
        id: INST_1_ID,
        bookingId: BOOKING_ID,
        seq: 1,
        type: "REGULAR" as const,
        dueDate: new Date("2026-01-01"),
        amount: "200000.00",
        paidAmount: "200000.00",
        status: "PAID" as const,
        paidAt: new Date("2026-02-15"),
        receiptNos: "SM-REC-2026-0002",
        surchargeWaived: false,
        surchargeWaivedAmount: "0.00",
        surchargePaidAmount: "500.00",
      },
      {
        id: INST_2_ID,
        bookingId: BOOKING_ID,
        seq: 2,
        type: "REGULAR" as const,
        dueDate: new Date("2026-06-01"),
        amount: "200000.00",
        paidAmount: "0.00",
        status: "PENDING" as const,
        paidAt: null,
        receiptNos: null,
        surchargeWaived: false,
        surchargeWaivedAmount: "0.00",
        surchargePaidAmount: "0.00",
      },
    ];

    const paymentRows = overrides?.paymentRows ?? [
      {
        id: PAYMENT_1_ID,
        bookingId: BOOKING_ID,
        receiptNo: "SM-REC-2026-0001",
        category: "DOWN_PAYMENT",
        amount: "100000.00",
        surchargeAmount: "0.00",
        method: "CASH",
        chequeNo: null,
        bank: null,
        notes: "Down payment",
        paidAt: new Date("2026-01-05"),
        createdAt: new Date("2026-01-05"),
        isVoided: false,
      },
      {
        id: PAYMENT_2_ID,
        bookingId: BOOKING_ID,
        receiptNo: "SM-REC-2026-0002",
        category: "INSTALLMENT",
        amount: "200500.00",
        surchargeAmount: "500.00",
        method: "CASH",
        chequeNo: null,
        bank: null,
        notes: "Inst 1 + surcharge",
        paidAt: new Date("2026-02-15"),
        createdAt: new Date("2026-02-15"),
        isVoided: false,
      },
    ];

    const lockOrder: unknown[] = [];
    const instUpdates: Array<Record<string, unknown>> = [];
    const deletedInstIds: unknown[] = [];
    const insertedSales: Array<Record<string, unknown>> = [];
    const insertedAudits: Array<Record<string, unknown>> = [];
    const insertedPayments: Array<Record<string, unknown>> = [];

    const readSelectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ id: PAYMENT_2_ID, bookingId: BOOKING_ID }]),
    };
    vi.mocked(db.select).mockReturnValue(readSelectChain as never);

    vi.mocked(db.transaction).mockImplementation(async (fn) => {
      let currentTable: unknown = null;
      const tx = {
        select: () => tx,
        from: (table: unknown) => {
          currentTable = table;
          return tx;
        },
        where: () => tx,
        orderBy: () => tx,
        for: async () => {
          lockOrder.push(currentTable);
          if (currentTable === bookings) return [bookingRow];
          if (currentTable === units) return [unitRow];
          if (currentTable === installments) return instRows;
          if (currentTable === payments) return paymentRows;
          return [];
        },
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: () => ({
              returning: async () => {
                if (table === units) return [{ ...unitRow, ...values }];
                return [];
              },
              then: (resolve: (v: unknown) => void) => {
                if (table === installments) instUpdates.push(values);
                resolve(undefined);
              },
            }),
          }),
        }),
        delete: (table: unknown) => ({
          where: async (cond: unknown) => {
            if (table === installments) deletedInstIds.push(cond);
          },
        }),
        insert: (table: unknown) => ({
          values: (values: unknown) => {
            if (table === sales) insertedSales.push(values as Record<string, unknown>);
            if (table === auditLog)
              insertedAudits.push(values as Record<string, unknown>);
            if (table === payments) {
              const created = {
                id: "99999999-9999-4999-8999-999999999999",
                createdAt: new Date(),
                ...(values as Record<string, unknown>),
              };
              insertedPayments.push(created);
              return { returning: async () => [created] };
            }
            if (table === installments) {
              return {
                returning: async () => (Array.isArray(values) ? values : [values]),
              };
            }
            return Promise.resolve(undefined);
          },
        }),
      };
      return fn(tx as never);
    });

    return {
      lockOrder,
      instUpdates,
      deletedInstIds,
      insertedSales,
      insertedAudits,
      insertedPayments,
    };
  }

  it("blocks SALES role from voiding payments (RBAC negative test)", async () => {
    mockRole("SALES");
    await expect(
      voidPayment({ paymentId: PAYMENT_2_ID, reason: "Duplicate receipt entry" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each(["RETURNED", "CANCELLED", "COMPLETED"] as const)(
    "blocks voidPayment on %s bookings to prevent resurrecting or desyncing sold units",
    async (status) => {
      mockRole("ADMIN");
      makePaymentFixture({ bookingStatus: status });

      await expect(
        voidPayment({ paymentId: PAYMENT_2_ID, reason: "Erroneous receipt entry" }),
      ).rejects.toBeInstanceOf(ValidationError);
    },
  );

  it("voidPayment acquires locks in canonical order (bookings -> units -> installments -> payments) and resets surchargePaidAmount", async () => {
    mockRole("ADMIN");
    const fx = makePaymentFixture();

    await voidPayment({ paymentId: PAYMENT_2_ID, reason: "Bounced cheque reversal" });

    expect(fx.lockOrder).toEqual([bookings, units, installments, payments]);
    expect(fx.instUpdates[0]).toEqual(
      expect.objectContaining({
        paidAmount: "0.00",
        paidAt: null,
        surchargePaidAmount: "0.00",
      }),
    );
  });

  it("editPayment transitions unit -> SOLD and inserts sales row when edited upward to 100%", async () => {
    mockRole("ADMIN");
    const fx = makePaymentFixture({
      paymentRows: [
        {
          id: PAYMENT_1_ID,
          bookingId: BOOKING_ID,
          receiptNo: "SM-REC-2026-0001",
          category: "DOWN_PAYMENT",
          amount: "100000.00",
          surchargeAmount: "0.00",
          method: "CASH",
          chequeNo: null,
          bank: null,
          notes: "Down payment",
          paidAt: new Date("2026-01-05"),
          createdAt: new Date("2026-01-05"),
          isVoided: false,
        },
        {
          id: PAYMENT_2_ID,
          bookingId: BOOKING_ID,
          receiptNo: "SM-REC-2026-0002",
          category: "INSTALLMENT",
          amount: "200000.00",
          surchargeAmount: "0.00",
          method: "CASH",
          chequeNo: null,
          bank: null,
          notes: "Inst 1",
          paidAt: new Date("2026-02-15"),
          createdAt: new Date("2026-02-15"),
          isVoided: false,
        },
      ],
    });

    await editPayment({
      paymentId: PAYMENT_2_ID,
      amountPkr: "400000.00",
      method: "BANK_TRANSFER",
      reason: "Corrected bank transfer receipt amount",
    });

    expect(fx.lockOrder.slice(0, 4)).toEqual([bookings, units, installments, payments]);
    expect(fx.insertedSales).toHaveLength(1);
    expect(fx.insertedSales[0]).toEqual(
      expect.objectContaining({
        unitId: UNIT_ID,
        bookingId: BOOKING_ID,
        salePrice: "500000.00",
        status: "ACTIVE",
      }),
    );
    // Preserves actual payment date (2026-02-15), never dueDate (2026-01-01)
    expect(fx.instUpdates[0]?.paidAt).toEqual(new Date("2026-02-15"));
  });

  it("rescheduleInstallments freezes PARTIAL installments instead of deleting them", async () => {
    mockRole("ADMIN");
    const fx = makePaymentFixture({
      instRows: [
        {
          id: INST_1_ID,
          bookingId: BOOKING_ID,
          seq: 1,
          type: "REGULAR" as const,
          dueDate: new Date("2026-01-01"),
          amount: "200000.00",
          paidAmount: "50000.00",
          status: "PARTIAL" as const,
          paidAt: null,
          receiptNos: "SM-REC-2026-0002",
          surchargeWaived: false,
          surchargeWaivedAmount: "0.00",
          surchargePaidAmount: "0.00",
        },
        {
          id: INST_2_ID,
          bookingId: BOOKING_ID,
          seq: 2,
          type: "REGULAR" as const,
          dueDate: new Date("2026-06-01"),
          amount: "200000.00",
          paidAmount: "0.00",
          status: "PENDING" as const,
          paidAt: null,
          receiptNos: null,
          surchargeWaived: false,
          surchargeWaivedAmount: "0.00",
          surchargePaidAmount: "0.00",
        },
      ],
    });

    await rescheduleInstallments({
      bookingId: BOOKING_ID,
      reason: "Restructured remaining balance after partial payment",
      installments: [
        { seq: 1, dueDate: "2026-07-01", amountPkr: "175000.00" },
        { seq: 2, dueDate: "2026-08-01", amountPkr: "175000.00" },
      ],
    });

    // PARTIAL inst-1 must be frozen at paidAmount=50000.00 & PAID, NOT deleted
    expect(fx.instUpdates).toContainEqual(
      expect.objectContaining({
        amount: "50000.00",
        status: "PAID",
      }),
    );
    // Only completely unpaid inst-2 is deleted
    expect(fx.deletedInstIds).toHaveLength(1);
  });

  it("rejects overpayment exceeding remaining booking balance (C4)", async () => {
    mockRole("SALES");
    makePaymentFixture({ bookingNetPrice: "500000.00", bookingPaidTotal: "450000.00" });

    await expect(
      recordInstallmentPayment({
        bookingId: BOOKING_ID,
        amountPkr: "100000.00",
        method: "CASH",
      }),
    ).rejects.toThrow(/exceeds remaining booking balance/);
  });

  it("legacy sales/actions.ts:recordPayment delegates through recordInstallmentPayment and writes audit log", async () => {
    mockRole("SALES");
    const fx = makePaymentFixture({
      bookingNetPrice: "500000.00",
      bookingPaidTotal: "300000.00",
    });

    const payment = await recordPayment({
      bookingId: BOOKING_ID,
      amountPkr: "50000.00",
      method: "CASH",
    });

    expect(payment.receiptNo).toBe("SM-REC-2026-0099");
    expect(fx.insertedAudits).toContainEqual(
      expect.objectContaining({
        entity: "payments",
        action: "PAYMENT_RECORD",
      }),
    );
  });
});

describe("C5: Dashboard netCollectedPkr SQL Excludes Voided Payments & Completed Booking Sales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateDashboardBundleCache();
  });

  it("filters payments_total by is_voided = false and sales_total by booking_id is null and status = ACTIVE", async () => {
    const emptySelectChain = {
      from: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
      then: (resolve: (v: unknown) => void) => resolve([]),
    };
    vi.mocked(db.select).mockReturnValue(emptySelectChain as never);

    let capturedSql = "";
    const dialect = new PgDialect();
    vi.mocked(db.execute).mockImplementation(((query: unknown) => {
      capturedSql = dialect.sqlToQuery(query as SQL).sql;
      return Promise.resolve([
        {
          payments_total: "300000.00",
          sales_total: "200000.00",
          refunds_total: "50000.00",
          refunds_month: "0.00",
          buybacks_total: "0.00",
          buybacks_month: "0.00",
          overdue_count: 0,
          overdue_pkr: "0.00",
          due_this_week_count: 0,
          due_this_week_pkr: "0.00",
          expiring_reservations_count: 0,
          receivable_pkr: "0.00",
          active_bookings_count: 1,
          month_collected_pkr: "300000.00",
          last_month_collected_pkr: "0.00",
        },
      ]);
    }) as unknown as typeof db.execute);

    const bundle = await getDashboardBundle();
    // 300k payments + 200k direct sales - 50k refunds = 450k
    expect(bundle.stats.netCollectedPkr).toBe("450000.00");
    expect(capturedSql).toMatch(
      /sum\("payments"\."amount"\)\s+filter\s+\(where\s+"payments"\."is_voided"\s*=\s*false\)/i,
    );
    expect(capturedSql).toMatch(
      /where\s+"sales"\."booking_id"\s+is\s+null\s+and\s+"sales"\."status"\s*=\s*'ACTIVE'/i,
    );
  });
});
