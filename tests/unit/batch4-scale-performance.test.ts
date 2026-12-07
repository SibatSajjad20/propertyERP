import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRole } from "@/db/schema/enums";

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

vi.mock("@/features/dashboard/queries", () => ({
  invalidateDashboardBundleCache: vi.fn(),
  invalidateNavCountsCache: vi.fn(),
}));

import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { importBatches } from "@/db/schema/import";
import {
  bookings,
  buybacks,
  clients,
  installments,
  nextOfKin,
  payments,
  refunds,
  sales,
} from "@/db/schema/sales";
import { units } from "@/db/schema/units";
import { requireSession } from "@/lib/auth";
import { listImportBatches } from "@/features/import/queries";
import { getClientProfileWithBookings } from "@/features/installments/queries";
import { listSoldUnits } from "@/features/sales/queries";
import { listAgreements } from "@/features/agreements/queries";
import { fullExportSheets } from "@/features/export/queries";
import {
  allocateAgreementNumber,
  allocateBookingNumber,
  allocateDocumentNumbers,
  allocatePaymentReceiptNumber,
  allocateTokenReceiptNumber,
} from "@/features/sales/document-numbers";
import { getBookedUnitsReport, getSummaryReport } from "@/features/reports/queries";
import { commitImportBatch } from "@/features/import/actions";

const CLIENT_ID = "11111111-1111-4111-8111-111111111111";
const PROP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BLOCK_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FLOOR_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CAT_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const BATCH_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function mockRole(role: UserRole) {
  vi.mocked(requireSession).mockResolvedValue({
    user: { id: `${role.toLowerCase()}-1`, role, name: role },
  } as Awaited<ReturnType<typeof requireSession>>);
}

describe("H6: Projection, N+1 batching, SQL search pushdown, and bounded queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("listImportBatches explicitly projects summary columns and omits rawRows JSONB", async () => {
    let capturedProjection: Record<string, unknown> | undefined;
    const chain = {
      from: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => []),
    };
    vi.mocked(db.select).mockImplementation((projection?: Record<string, unknown>) => {
      capturedProjection = projection;
      return chain as never;
    });

    await listImportBatches();

    expect(capturedProjection).toBeDefined();
    expect(capturedProjection).not.toHaveProperty("rawRows");
    expect(capturedProjection).not.toHaveProperty("batch");
    expect(capturedProjection).toHaveProperty("id");
    expect(capturedProjection).toHaveProperty("originalFilePath");
  });

  it("getClientProfileWithBookings executes constant 5 queries regardless of booking count (no 2*N+1)", async () => {
    const tenBookings = Array.from({ length: 10 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      bookingNo: `SM-BK-2026-00${i + 1}`,
      status: "ACTIVE",
      plan: "MONTHLY",
      netPrice: "5000000.00",
      downPayment: "1000000.00",
      paidTotal: "1000000.00",
      startDate: new Date("2026-01-01"),
      unitId: `10000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      unitCode: `GF-S${i + 1}`,
      unitVersion: 1,
      unitStatus: "BOOKED",
      floorName: "Ground",
      blockName: "Main",
    }));

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      const chain = {
        from: (table: unknown) => {
          if (table === clients) {
            return {
              where: () => ({
                limit: async () => [
                  {
                    id: CLIENT_ID,
                    fullName: "Investor A",
                    cnic: "37405-1234567-1",
                    phone: "03001234567",
                    email: null,
                    homeAddress: "Rawalpindi",
                    postalAddress: "Rawalpindi",
                  },
                ],
              }),
            };
          }
          if (table === nextOfKin) {
            return { where: () => ({ limit: async () => [] }) };
          }
          if (table === bookings) {
            return {
              innerJoin: () => ({
                innerJoin: () => ({
                  innerJoin: () => ({
                    where: () => ({
                      orderBy: async () => tenBookings,
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === installments) {
            return {
              where: () => ({
                orderBy: async () => [
                  {
                    id: "inst-1",
                    bookingId: tenBookings[0]!.id,
                    seq: 1,
                    label: "Inst #1",
                    type: "REGULAR",
                    dueDate: new Date("2026-02-01"),
                    amount: "500000.00",
                    paidAmount: "0.00",
                    status: "PENDING",
                    paidAt: null,
                    receiptNos: null,
                  },
                ],
              }),
            };
          }
          if (table === payments) {
            return {
              leftJoin: () => ({
                where: () => ({
                  orderBy: async () => [
                    {
                      id: "pay-1",
                      bookingId: tenBookings[0]!.id,
                      receiptNo: "SM-REC-2026-0001",
                      category: "DOWN_PAYMENT",
                      amount: "1000000.00",
                      method: "BANK_TRANSFER",
                      chequeNo: null,
                      bank: "HBL",
                      paidAt: new Date("2026-01-01"),
                      notes: null,
                      isVoided: false,
                      voidedAt: null,
                      voidedReason: null,
                      receiverName: "Admin",
                    },
                  ],
                }),
              }),
            };
          }
          return { where: () => ({ limit: async () => [] }) };
        },
      };
      return chain as never;
    });

    const profile = await getClientProfileWithBookings(CLIENT_ID);
    expect(profile).not.toBeNull();
    expect(profile!.bookings).toHaveLength(10);
    // 5 total queries (client, kin, bookings, batched installments, batched payments), NOT 23!
    expect(selectCount).toBe(5);
    expect(profile!.bookings[0]!.schedule).toHaveLength(1);
    expect(profile!.bookings[0]!.payments).toHaveLength(1);
    expect(profile!.bookings[1]!.schedule).toHaveLength(0);
  });

  it("listSoldUnits pushes search predicate into SQL WHERE and enforces SQL LIMIT", async () => {
    const capturedWheres: SQL[] = [];
    const capturedLimits: number[] = [];

    const makeChain = () => {
      const chain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn((cond?: SQL) => {
          if (cond) capturedWheres.push(cond);
          return chain;
        }),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn(async (n: number) => {
          capturedLimits.push(n);
          return [];
        }),
      };
      return chain;
    };
    vi.mocked(db.select).mockImplementation(() => makeChain() as never);

    await listSoldUnits({ q: "GF-S12", limit: 25, offset: 5 });

    expect(capturedLimits).toEqual([30, 30]);
    expect(capturedWheres).toHaveLength(2);
    const dialect = new PgDialect();
    for (const cond of capturedWheres) {
      const compiled = dialect.sqlToQuery(cond);
      expect(compiled.sql.toLowerCase()).toContain("ilike");
      expect(compiled.params).toContain("%GF-S12%");
    }
  });

  it("listAgreements always applies SQL LIMIT and OFFSET bounds", async () => {
    let capturedLimit: number | undefined;
    let capturedOffset: number | undefined;
    const chain = {
      from: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn((n: number) => {
        capturedLimit = n;
        return chain;
      }),
      offset: vi.fn(async (n: number) => {
        capturedOffset = n;
        return [];
      }),
    };
    vi.mocked(db.select).mockReturnValue(chain as never);

    await listAgreements();
    expect(capturedLimit).toBe(500);
    expect(capturedOffset).toBe(0);
  });

  it("fullExportSheets caps audit_log rows and omits large before/after JSONB blobs", async () => {
    let auditProjection: Record<string, unknown> | undefined;
    let auditLimit: number | undefined;

    vi.mocked(db.select).mockImplementation(
      (projection?: Record<string, unknown>) =>
        ({
          from: (table: unknown) => {
            if (table === auditLog) {
              auditProjection = projection;
              return {
                orderBy: () => ({
                  limit: async (n: number) => {
                    auditLimit = n;
                    return [];
                  },
                }),
              };
            }
            if (table === importBatches) {
              return { orderBy: () => ({ limit: async () => [] }) };
            }
            return Object.assign(Promise.resolve([]), {
              where: async () => [],
              orderBy: async () => [],
            });
          },
        }) as never,
    );

    const sheets = await fullExportSheets();
    expect(sheets).toHaveLength(10);
    expect(auditLimit).toBe(10_000);
    expect(auditProjection).toBeDefined();
    expect(auditProjection).not.toHaveProperty("before");
    expect(auditProjection).not.toHaveProperty("after");
  });
});

describe("H7: O(1) document counters, SQL-grouped reports, and batched commitImportBatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("document-numbers & agreement counters hit O(1) UPDATE fast-path without MAX() full-table scans", async () => {
    const selectSpy = vi.fn();
    let seq = 40;
    const tx = {
      select: selectSpy,
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ lastValue: ++seq }],
          }),
        }),
      }),
    };
    const date = new Date("2026-06-15");

    const doc = await allocateDocumentNumbers(tx as never, "GF-S12", date);
    expect(doc.serialNo).toBe(41);
    expect(await allocatePaymentReceiptNumber(tx as never, date)).toBe(
      "SM-REC-2026-0042",
    );
    expect(await allocateBookingNumber(tx as never, date)).toBe("SM-BK-2026-0043");
    expect(await allocateTokenReceiptNumber(tx as never, date)).toBe("SM-TOK-2026-0044");
    expect(await allocateAgreementNumber(tx as never, date)).toBe("SM-AGR-2026-0045");

    // Zero MAX() SELECT full-table scans executed on steady-state calls
    expect(selectSpy).not.toHaveBeenCalled();
  });

  it("document-numbers seeds once via MAX() + onConflictDoUpdate on cold-start miss", async () => {
    const onConflictSpy = vi.fn(() => ({
      returning: async () => [{ lastValue: 8 }],
    }));
    const tx = {
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [], // cold-start miss
          }),
        }),
      }),
      select: () => ({
        from: () => ({
          where: async () => [{ maxSeq: 7 }],
        }),
      }),
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: onConflictSpy,
        }),
      }),
    };

    const agrNo = await allocateAgreementNumber(tx as never, new Date("2026-06-15"));
    expect(agrNo).toBe("SM-AGR-2026-0008");
    expect(onConflictSpy).toHaveBeenCalledTimes(1);
  });

  it("getBookedUnitsReport aggregates installment dues in SQL GROUP BY instead of unbounded inArray", async () => {
    let groupedByInstallments = false;
    let callIdx = 0;
    vi.mocked(db.select).mockImplementation(() => {
      callIdx++;
      if (callIdx === 1) {
        const chain = {
          from: vi.fn().mockReturnThis(),
          innerJoin: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          orderBy: vi.fn(async () => [
            {
              bookingId: "bk-1",
              bookingNo: "SM-BK-2026-0001",
              unitId: "u-1",
              unitCode: "GF-S1",
              clientName: "Buyer",
              clientCnic: "37405-1234567-1",
              clientPhone: "03001234567",
              netPrice: "5000000.00",
              paidTotal: "1000000.00",
              plan: "MONTHLY",
              status: "ACTIVE",
            },
          ]),
        };
        return chain as never;
      }
      const aggChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        groupBy: vi.fn(async () => {
          groupedByInstallments = true;
          return [
            {
              bookingId: "bk-1",
              nextDueDate: new Date("2026-03-01"),
              overduePkr: "250000.00",
            },
          ];
        }),
      };
      return aggChain as never;
    });

    const report = await getBookedUnitsReport({ preset: "this_year" });
    expect(groupedByInstallments).toBe(true);
    expect(report.rows[0]?.overdueAmount).toBe("250000.00");
    expect(report.kpi.totalOverduePkr).toBe("250000.00");
  });

  it("getSummaryReport attaches outer WHERE predicates on sales, payments, refunds, buybacks, bookings, and installments", async () => {
    const tablesWithWhere = new Set<unknown>();
    vi.mocked(db.select).mockImplementation(
      () =>
        ({
          from: (table: unknown) => {
            const chain = {
              innerJoin: vi.fn().mockReturnThis(),
              leftJoin: vi.fn().mockReturnThis(),
              where: vi.fn(() => {
                tablesWithWhere.add(table);
                return chain;
              }),
              groupBy: vi.fn().mockReturnThis(),
              orderBy: vi.fn().mockReturnThis(),
              then: (resolve: (val: unknown[]) => void) => resolve([]),
            };
            return chain;
          },
        }) as never,
    );

    await getSummaryReport({ preset: "this_month" });

    expect(tablesWithWhere.has(sales)).toBe(true);
    expect(tablesWithWhere.has(payments)).toBe(true);
    expect(tablesWithWhere.has(refunds)).toBe(true);
    expect(tablesWithWhere.has(buybacks)).toBe(true);
    expect(tablesWithWhere.has(bookings)).toBe(true);
    expect(tablesWithWhere.has(installments)).toBe(true);
  });

  it("commitImportBatch batches unit lookups/inserts/audits per chunk and omits rawRows from auditLog.after", async () => {
    mockRole("ADMIN");

    // Mock loadImportContext queries (property, blocks, floors, categories, existingUnits)
    let ctxCall = 0;
    vi.mocked(db.select).mockImplementation(() => {
      ctxCall++;
      if (ctxCall === 1) {
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [{ id: PROP_ID, name: "Sardar's Mall" }],
              }),
            }),
          }),
        } as never;
      }
      if (ctxCall === 2) {
        return {
          from: () => ({
            where: async () => [{ id: BLOCK_ID, name: "Main" }],
          }),
        } as never;
      }
      if (ctxCall === 3) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: async () => [
                {
                  id: FLOOR_ID,
                  name: "Ground",
                  level: 0,
                  blockId: BLOCK_ID,
                  blockName: "Main",
                },
              ],
            }),
          }),
        } as never;
      }
      if (ctxCall === 4) {
        return {
          from: () => ({
            where: async () => [{ id: CAT_ID, name: "Shop", isSellableDefault: true }],
          }),
        } as never;
      }
      return {
        from: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: async () => [],
            }),
          }),
        }),
      } as never;
    });

    let unitSelectCalls = 0;
    let unitInsertCalls = 0;
    const unitAuditBatchSizes: number[] = [];
    let batchAuditAfter: Record<string, unknown> | undefined;

    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              for: async () => {
                unitSelectCalls++;
                return [];
              },
            }),
          }),
        }),
      }),
      insert: (table: unknown) => ({
        values: (vals: unknown) => {
          if (table === units) {
            unitInsertCalls++;
            const arr = Array.isArray(vals) ? vals : [vals];
            return {
              returning: async () =>
                arr.map((v, i) => ({
                  ...(v as Record<string, unknown>),
                  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
                })),
            };
          }
          if (table === importBatches) {
            return {
              returning: async () => [
                {
                  id: BATCH_ID,
                  ...(vals as Record<string, unknown>),
                },
              ],
            };
          }
          if (table === auditLog) {
            if (Array.isArray(vals)) {
              unitAuditBatchSizes.push(vals.length);
            } else {
              const entry = vals as { entity?: string; after?: Record<string, unknown> };
              if (entry.entity === "import_batch") {
                batchAuditAfter = entry.after;
              }
            }
            return Promise.resolve(undefined);
          }
          return Promise.resolve(undefined);
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const res = await commitImportBatch({
      fileName: "units.xlsx",
      mode: "UPSERT",
      createMissingStructure: false,
      mapping: {
        unitCode: "Code",
        unitNumber: "No",
        floor: "Floor",
        block: "Block",
        category: "Category",
        netAreaSqft: "Net",
        grossAreaSqft: "Gross",
        ratePerSqftPkr: "Rate",
        status: "Status",
      },
      rows: [
        {
          rowIndex: 2,
          unitCode: "GF-S1",
          unitNumber: "S1",
          floorName: "Ground",
          blockName: "Main",
          categoryName: "Shop",
          netAreaSqft: "250.00",
          grossAreaSqft: "280.00",
          ratePerSqftPkr: "20000.00",
          status: "AVAILABLE",
          buyer: null,
          subOwner: null,
          soldPricePkr: null,
          notes: null,
          isSellable: true,
          generatedUnitCode: false,
          originalRow: {
            Code: "GF-S1",
            No: "S1",
            Floor: "Ground",
            Block: "Main",
            Category: "Shop",
            Net: "250",
            Gross: "280",
            Rate: "20000",
            Status: "AVAILABLE",
          },
        },
        {
          rowIndex: 3,
          unitCode: "GF-S2",
          unitNumber: "S2",
          floorName: "Ground",
          blockName: "Main",
          categoryName: "Shop",
          netAreaSqft: "260.00",
          grossAreaSqft: "290.00",
          ratePerSqftPkr: "20000.00",
          status: "AVAILABLE",
          buyer: null,
          subOwner: null,
          soldPricePkr: null,
          notes: null,
          isSellable: true,
          generatedUnitCode: false,
          originalRow: {
            Code: "GF-S2",
            No: "S2",
            Floor: "Ground",
            Block: "Main",
            Category: "Shop",
            Net: "260",
            Gross: "290",
            Rate: "20000",
            Status: "AVAILABLE",
          },
        },
        {
          rowIndex: 4,
          unitCode: "GF-S3",
          unitNumber: "S3",
          floorName: "Ground",
          blockName: "Main",
          categoryName: "Shop",
          netAreaSqft: "270.00",
          grossAreaSqft: "300.00",
          ratePerSqftPkr: "20000.00",
          status: "AVAILABLE",
          buyer: null,
          subOwner: null,
          soldPricePkr: null,
          notes: null,
          isSellable: true,
          generatedUnitCode: false,
          originalRow: {
            Code: "GF-S3",
            No: "S3",
            Floor: "Ground",
            Block: "Main",
            Category: "Shop",
            Net: "270",
            Gross: "300",
            Rate: "20000",
            Status: "AVAILABLE",
          },
        },
      ],
    });

    expect(res.createdCount).toBe(3);
    // Batched: 1 unit lookup + 1 multi-row unit insert + 1 multi-row audit insert for all 3 rows!
    expect(unitSelectCalls).toBe(1);
    expect(unitInsertCalls).toBe(1);
    expect(unitAuditBatchSizes).toEqual([3]);
    // import_batch audit_log.after stores summary counts, NOT duplicated rawRows
    expect(batchAuditAfter).toBeDefined();
    expect(batchAuditAfter).not.toHaveProperty("rawRows");
    expect(batchAuditAfter?.createdCount).toBe(3);
  });
});
