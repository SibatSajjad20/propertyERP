import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { UserRole } from "@/db/schema/enums";
import { ForbiddenError, ValidationError } from "@/lib/errors";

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
  withTransientDbRetry: vi.fn(async (fn: () => Promise<unknown>) => fn()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  usePathname: () => "/reports/commissions",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/features/dashboard/queries", () => ({
  invalidateDashboardBundleCache: vi.fn(),
  invalidateNavCountsCache: vi.fn(),
}));

vi.mock("@/features/units/status-service", () => ({
  changeUnitStatusInTx: vi.fn(async () => ({})),
}));

vi.mock("@/features/sales/client-upsert", () => ({
  upsertClientAndKin: vi.fn(async () => ({
    client: { id: "client-1" },
    kin: { id: "kin-1" },
  })),
}));

vi.mock("@/features/sales/document-numbers", () => ({
  allocateBookingNumber: vi.fn(async () => "SM-BK-2026-0999"),
  allocatePaymentReceiptNumber: vi.fn(async () => "SM-REC-2026-0999"),
  allocateReceiptNumber: vi.fn(async () => "SM-REC-2026-0999"),
  allocateTokenReceiptNumber: vi.fn(async () => "SM-TOK-2026-0999"),
  allocateDocumentNumbers: vi.fn(async () => ({
    serialNo: 999,
    applicationFormNo: "APP-0999",
    registrationNo: "REG-0999",
  })),
}));

vi.mock("@/features/billing/sync", () => ({
  cancelReservationInvoicesInTx: vi.fn(async () => {}),
  syncBookingInvoicesInTx: vi.fn(async () => {}),
  syncReservationInvoicesInTx: vi.fn(async () => {}),
}));

import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import {
  bookings,
  buybacks,
  commissionPayments,
  commissions,
  installments,
  payments,
  refunds,
  reservations,
  sales,
} from "@/db/schema/sales";
import { units } from "@/db/schema/units";
import { requireSession } from "@/lib/auth";
import {
  calculateBuybackWithCommission,
  calculateCommission,
  calculateRefund,
} from "@/features/sales/calculator";
import { createBookingSchema } from "@/features/sales/schema";
import {
  buybackSale,
  createBooking,
  recordCommissionPayout,
  returnBooking,
  voidCommissionPayment,
} from "@/features/sales/actions";
import {
  DEFAULT_COMMISSION_DRAFT,
  PaymentPlanPanel,
  type PaymentPlanStateFields,
} from "@/features/sales/components/payment-plan-panel";
import { CommissionsReportScreen } from "@/features/reports/components/commissions-report-screen";

const UNIT_ID = "11111111-1111-4111-8111-111111111111";
const BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const COMMISSION_ID = "33333333-3333-4333-8333-333333333333";
const PAYOUT_ID = "44444444-4444-4444-8444-444444444444";
const CLIENT_ID = "55555555-5555-4555-8555-555555555555";

function mockRole(role: UserRole) {
  vi.mocked(requireSession).mockResolvedValue({
    user: { id: `${role.toLowerCase()}-1`, role, name: role },
  } as Awaited<ReturnType<typeof requireSession>>);
}

function validBaseBookingPayload() {
  return {
    unitId: UNIT_ID,
    client: {
      title: "Mr" as const,
      fullName: "Ahmed Khan",
      relationPrefix: "S/O" as const,
      relationName: "Tariq Khan",
      cnic: "3520112345671",
      phone: "03001234567",
      homeAddress: "House 12, Sector F-8, Islamabad",
      postalAddress: "House 12, Sector F-8, Islamabad",
    },
    nextOfKin: {
      name: "Bilal Khan",
      relationPrefix: "S/O" as const,
      relationName: "Ahmed Khan",
      relation: "Son",
      cnic: "3520176543211",
      phone: "03011234567",
    },
    downPaymentType: "PERCENT" as const,
    downPaymentValue: "25",
    possessionType: "PERCENT" as const,
    possessionValue: "15",
    plan: "MONTHLY" as const,
    installmentCount: 12,
    startDate: "2027-01-01",
    paymentMethod: "CASH" as const,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Commission Calculator", () => {
  it("computes percentage commission against net price (20% of 1 Cr = 20 lac)", () => {
    const res = calculateCommission("10000000.00", "PERCENT", "20");
    expect(res.commissionAmountPkr).toBe("2000000.00");
    expect(res.effectivePercent).toBe(20);
  });

  it("computes fixed amount commission and effective percentage", () => {
    const res = calculateCommission("10000000.00", "AMOUNT", "1500000");
    expect(res.commissionAmountPkr).toBe("1500000.00");
    expect(res.effectivePercent).toBe(15);
  });

  it("deducts 20 lac paid commission from a 1 Cr unit buyback refund -> 80 lac net refund", () => {
    const res = calculateBuybackWithCommission({
      originalPricePkr: "10000000.00",
      grossBuybackAmountPkr: "10000000.00",
      commissionDeductedPkr: "2000000.00",
    });
    expect(res.grossBuybackAmountPkr).toBe("10000000.00");
    expect(res.commissionDeductedPkr).toBe("2000000.00");
    expect(res.netBuybackAmountPkr).toBe("8000000.00");
    expect(res.differencePkr).toBe("2000000.00");
    expect(res.isGain).toBe(true);
  });

  it("deducts paid commission alongside cancellation penalty in calculateRefund", () => {
    const res = calculateRefund({
      paidTotalPkr: "4000000.00",
      deductionType: "PERCENT",
      deductionValue: "10",
      commissionDeductedPkr: "2000000.00",
    });
    expect(res.penaltyDeductionPkr).toBe("400000.00");
    expect(res.commissionDeductedPkr).toBe("2000000.00");
    expect(res.deductionPkr).toBe("2400000.00");
    expect(res.refundAmountPkr).toBe("1600000.00");
  });
});

describe("Commission Schema Validation", () => {
  it("accepts enabled commission with optional receiptNo and optional proof on bank transfer, and formats CNIC", () => {
    const parsed = createBookingSchema.safeParse({
      ...validBaseBookingPayload(),
      commission: {
        enabled: true,
        brokerName: "Tariq Mahmood",
        brokerCnic: "3520198765431",
        brokerPhone: "03009876543",
        commissionType: "PERCENT",
        commissionValue: "20",
        paidNowPkr: "2000000",
        method: "BANK_TRANSFER",
      },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.commission?.enabled) {
      expect(parsed.data.commission.brokerCnic).toBe("35201-9876543-1");
    }
  });

  it("rejects enabled commission missing middleman identity fields", () => {
    const parsed = createBookingSchema.safeParse({
      ...validBaseBookingPayload(),
      commission: {
        enabled: true,
        brokerName: "A",
        brokerCnic: "123",
        brokerPhone: "0300",
        commissionType: "AMOUNT",
        commissionValue: "2000000",
        method: "CASH",
      },
    });
    expect(parsed.success).toBe(false);
  });
});

describe("Commission Lifecycle Server Actions", () => {
  beforeEach(() => {
    mockRole("SALES");
  });

  it("createBooking saves 20% commission on 1 Cr unit without altering client netPrice or client payments", async () => {
    const insertedTables: Array<{ table: unknown; values: unknown }> = [];

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === units) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: UNIT_ID,
                    unitCode: "GF-01",
                    status: "AVAILABLE",
                    isSellable: true,
                    version: 1,
                    ratePerSqftPkr: "10000.00",
                    grossAreaSqft: "1000.00",
                    netAreaSqft: "1000.00",
                    priceAdjustmentPkr: "0.00",
                  },
                ],
              }),
            };
          }
          if (table === reservations) {
            return {
              where: () => ({
                for: async () => [],
              }),
            };
          }
          return { where: () => ({ for: async () => [] }) };
        },
      }),
      insert: (table: unknown) => ({
        values: (vals: unknown) => {
          insertedTables.push({ table, values: vals });
          return {
            returning: async () => {
              if (table === bookings) {
                return [{ id: BOOKING_ID, bookingNo: "SM-BK-2026-0999" }];
              }
              if (table === commissions) {
                const v = vals as Record<string, unknown>;
                return [{ id: COMMISSION_ID, ...v }];
              }
              return [{ id: "row-1" }];
            },
          };
        },
      }),
    };

    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const res = await createBooking({
      ...validBaseBookingPayload(),
      commission: {
        enabled: true,
        brokerName: "Tariq Mahmood",
        brokerCnic: "35201-9876543-1",
        brokerPhone: "03009876543",
        commissionType: "PERCENT",
        commissionValue: "20",
        paidNowPkr: "2000000",
        method: "BANK_TRANSFER",
        receiptNo: "TXN-88412",
        proofPath: "payment-proofs/11111111-1111-4111-8111-111111111111.png",
        proofMimeType: "image/png",
      },
    });

    expect(res.ok).toBe(true);

    const bookingInsert = insertedTables.find((x) => x.table === bookings)
      ?.values as Record<string, unknown>;
    expect(bookingInsert.netPrice).toBe("10000000.00");
    expect(bookingInsert.downPayment).toBe("2500000.00");

    const clientPaymentInsert = insertedTables.find((x) => x.table === payments)
      ?.values as Record<string, unknown>;
    expect(clientPaymentInsert.amount).toBe("2500000.00");

    const commInsert = insertedTables.find((x) => x.table === commissions)
      ?.values as Record<string, unknown>;
    expect(commInsert.commissionAmount).toBe("2000000.00");
    expect(commInsert.paidAmount).toBe("2000000.00");
    expect(commInsert.status).toBe("PAID");

    const commPayInsert = insertedTables.find((x) => x.table === commissionPayments)
      ?.values as Record<string, unknown>;
    expect(commPayInsert.amount).toBe("2000000.00");
    expect(commPayInsert.method).toBe("BANK_TRANSFER");
    expect(commPayInsert.receiptNo).toBe("TXN-88412");

    const auditInsert = insertedTables.find((x) => x.table === auditLog);
    expect(auditInsert).toBeDefined();
    expect(insertedTables.some((x) => x.table === installments)).toBe(true);
  });

  it("createBooking supports PENDING commission without creating a payout row", async () => {
    const insertedTables: Array<{ table: unknown; values: unknown }> = [];
    const tx = {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            for: async () =>
              table === units
                ? [
                    {
                      id: UNIT_ID,
                      unitCode: "GF-02",
                      status: "AVAILABLE",
                      isSellable: true,
                      version: 1,
                      ratePerSqftPkr: "10000.00",
                      grossAreaSqft: "1000.00",
                      netAreaSqft: "1000.00",
                      priceAdjustmentPkr: "0.00",
                    },
                  ]
                : [],
          }),
        }),
      }),
      insert: (table: unknown) => ({
        values: (vals: unknown) => {
          insertedTables.push({ table, values: vals });
          return {
            returning: async () => [
              {
                id: table === bookings ? BOOKING_ID : COMMISSION_ID,
                ...(vals as object),
              },
            ],
          };
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const res = await createBooking({
      ...validBaseBookingPayload(),
      commission: {
        enabled: true,
        brokerName: "Tariq Mahmood",
        brokerCnic: "35201-9876543-1",
        brokerPhone: "03009876543",
        commissionType: "AMOUNT",
        commissionValue: "500000",
        paidNowPkr: "0",
        method: "CASH",
      },
    });

    expect(res.ok).toBe(true);
    const commInsert = insertedTables.find((x) => x.table === commissions)
      ?.values as Record<string, unknown>;
    expect(commInsert.status).toBe("PENDING");
    expect(commInsert.paidAmount).toBe("0.00");
    expect(insertedTables.some((x) => x.table === commissionPayments)).toBe(false);
  });

  it("buybackSale deducts 20 lac paid commission from 1 Cr buyback -> 80 lac net refund & RECOVERED commission", async () => {
    mockRole("ADMIN");
    const insertedBuybacks: Array<Record<string, unknown>> = [];
    const updatedCommissions: Array<Record<string, unknown>> = [];

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === units) {
            return {
              where: () => ({
                for: async () => [
                  { id: UNIT_ID, unitCode: "GF-01", status: "SOLD", version: 2 },
                ],
              }),
            };
          }
          if (table === bookings) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: BOOKING_ID,
                    unitId: UNIT_ID,
                    clientId: CLIENT_ID,
                    status: "COMPLETED",
                    netPrice: "10000000.00",
                  },
                ],
              }),
            };
          }
          if (table === sales) {
            return {
              where: () => ({
                for: async () => [],
              }),
            };
          }
          if (table === commissions) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: COMMISSION_ID,
                    bookingId: BOOKING_ID,
                    commissionAmount: "2000000.00",
                    paidAmount: "2000000.00",
                    recoveredAmount: "0.00",
                    status: "PAID",
                  },
                ],
              }),
            };
          }
          return { where: () => ({ for: async () => [] }) };
        },
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown>) => {
          if (table === buybacks) insertedBuybacks.push(vals);
          return {
            returning: async () => [{ id: "bb-1", ...vals }],
          };
        },
      }),
      update: (table: unknown) => ({
        set: (vals: Record<string, unknown>) => ({
          where: async () => {
            if (table === commissions) updatedCommissions.push(vals);
          },
        }),
      }),
    };

    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const result = await buybackSale({
      unitId: UNIT_ID,
      bookingId: BOOKING_ID,
      grossBuybackAmountPkr: "10000000",
      commissionDeductedPkr: "2000000",
      buybackAmountPkr: "8000000",
      method: "CHEQUE",
      reason: "Client requested buyback; deduct paid middleman commission",
    });

    expect(result.buybackAmount).toBe("8000000.00");
    expect(insertedBuybacks[0]?.grossBuybackAmount).toBe("10000000.00");
    expect(insertedBuybacks[0]?.commissionDeducted).toBe("2000000.00");
    expect(insertedBuybacks[0]?.buybackAmount).toBe("8000000.00");
    expect(updatedCommissions[0]?.recoveredAmount).toBe("2000000.00");
    expect(updatedCommissions[0]?.status).toBe("RECOVERED");
  });

  it("returnBooking records commissionDeducted on refunds and marks commission RECOVERED", async () => {
    mockRole("ADMIN");
    const insertedRefunds: Array<Record<string, unknown>> = [];
    const updatedCommissions: Array<Record<string, unknown>> = [];

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === bookings) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: BOOKING_ID,
                    bookingNo: "SM-BK-2026-0999",
                    unitId: UNIT_ID,
                    clientId: CLIENT_ID,
                    status: "ACTIVE",
                    paidTotal: "4000000.00",
                  },
                ],
              }),
            };
          }
          if (table === units) {
            return {
              where: () => ({
                for: async () => [
                  { id: UNIT_ID, unitCode: "GF-01", status: "BOOKED", version: 2 },
                ],
              }),
            };
          }
          if (table === commissions) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: COMMISSION_ID,
                    bookingId: BOOKING_ID,
                    commissionAmount: "2000000.00",
                    paidAmount: "2000000.00",
                    recoveredAmount: "0.00",
                    status: "PAID",
                  },
                ],
              }),
            };
          }
          return { where: () => ({ for: async () => [] }) };
        },
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown>) => {
          if (table === refunds) insertedRefunds.push(vals);
          return {
            returning: async () => [{ id: "ref-1", ...vals }],
          };
        },
      }),
      update: (table: unknown) => ({
        set: (vals: Record<string, unknown>) => ({
          where: async () => {
            if (table === commissions) updatedCommissions.push(vals);
          },
        }),
      }),
    };

    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const refund = await returnBooking({
      bookingId: BOOKING_ID,
      deductionType: "AMOUNT",
      deductionValue: "0",
      commissionDeductedPkr: "2000000",
      method: "BANK_TRANSFER",
      reason: "Client cancelled booking after commission payout",
    });

    expect(refund.refundAmount).toBe("2000000.00");
    expect(insertedRefunds[0]?.commissionDeducted).toBe("2000000.00");
    expect(insertedRefunds[0]?.deduction).toBe("2000000.00");
    expect(updatedCommissions[0]?.status).toBe("RECOVERED");
  });

  it("allows SALES to record commission payout and restricts voiding to ADMIN", async () => {
    mockRole("SALES");
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [
              {
                id: COMMISSION_ID,
                bookingId: BOOKING_ID,
                unitId: UNIT_ID,
                commissionAmount: "2000000.00",
                paidAmount: "500000.00",
                recoveredAmount: "0.00",
                status: "PARTIAL",
              },
            ],
          }),
        }),
      }),
      insert: () => ({
        values: (vals: Record<string, unknown>) => ({
          returning: async () => [{ id: PAYOUT_ID, ...vals }],
        }),
      }),
      update: () => ({
        set: (vals: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => [{ id: COMMISSION_ID, ...vals }],
          }),
        }),
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const paid = await recordCommissionPayout({
      commissionId: COMMISSION_ID,
      amountPkr: "1500000",
      method: "CASH",
    });
    expect(paid.commission?.paidAmount).toBe("2000000.00");
    expect(paid.commission?.status).toBe("PAID");

    await expect(
      voidCommissionPayment({
        paymentId: PAYOUT_ID,
        reason: "Duplicate entry",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects commission payout exceeding pending balance", async () => {
    mockRole("ADMIN");
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [
              {
                id: COMMISSION_ID,
                bookingId: BOOKING_ID,
                unitId: UNIT_ID,
                commissionAmount: "2000000.00",
                paidAmount: "1500000.00",
                recoveredAmount: "0.00",
                status: "PARTIAL",
              },
            ],
          }),
        }),
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(
      recordCommissionPayout({
        commissionId: COMMISSION_ID,
        amountPkr: "600000",
        method: "CASH",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("Commission UI & Privacy Checks", () => {
  it("toggles middleman commission fields in PaymentPlanPanel without altering client net price", () => {
    function Harness() {
      const [state, setState] = React.useState<PaymentPlanStateFields>({
        discountType: "",
        discountValue: "",
        discountReason: "",
        downPaymentType: "PERCENT",
        downPaymentValue: "25",
        possessionType: "PERCENT",
        possessionValue: "15",
        optionalMilestoneMode: "NONE",
        balloonType: "PERCENT",
        balloonValue: "0",
        postPossessionType: "PERCENT",
        postPossessionValue: "0",
        postPossessionDueDate: "",
        adjustTokenAmount: true,
        plan: "MONTHLY",
        installmentCount: 12,
        installmentRounding: "NEAREST_100",
        bookingDate: "2026-12-14",
        startDate: "2027-01-14",
        paymentMethod: "CASH",
        chequeNo: "",
        bank: "",
        notes: "",
        commission: { ...DEFAULT_COMMISSION_DRAFT },
      });

      return (
        <PaymentPlanPanel
          listPricePkr="10000000.00"
          role="SALES"
          {...state}
          onChange={(patch) => setState((prev) => ({ ...prev, ...patch }))}
        />
      );
    }

    render(<Harness />);
    const toggle = screen.getByLabelText(/Add commission/i);
    fireEvent.click(toggle);

    expect(screen.getByLabelText(/^Full Name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^CNIC/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Phone/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Value/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Receipt \/ Ref No/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Value/i), {
      target: { value: "20" },
    });
    expect(screen.getAllByText(/Rs 20,00,000/).length).toBeGreaterThanOrEqual(1);
    // Client list/net price remains 1 Cr
    expect(screen.getByText("Rs 1,00,00,000")).toBeInTheDocument();
  });

  it("renders CommissionsReportScreen KPIs and middleman rows", () => {
    render(
      <CommissionsReportScreen
        filterOptions={{ properties: [], blocks: [], floors: [], categories: [] }}
        data={{
          kpi: {
            totalDeals: 1,
            totalAgreedPkr: "2000000.00",
            totalPaidPkr: "2000000.00",
            totalPendingPkr: "0.00",
            totalRecoveredPkr: "0.00",
          },
          rows: [
            {
              commissionId: COMMISSION_ID,
              bookingId: BOOKING_ID,
              bookingNo: "SM-BK-2026-0999",
              bookingStatus: "ACTIVE",
              unitId: UNIT_ID,
              unitCode: "GF-01",
              floorName: "Ground Floor",
              blockName: "A",
              categoryName: "Retail",
              clientName: "Ahmed Khan",
              brokerName: "Tariq Mahmood",
              brokerCnic: "35201-9876543-1",
              brokerPhone: "03009876543",
              commissionType: "PERCENT",
              commissionInputValue: "20.00",
              netPricePkr: "10000000.00",
              commissionAmountPkr: "2000000.00",
              paidAmountPkr: "2000000.00",
              pendingAmountPkr: "0.00",
              recoveredAmountPkr: "0.00",
              status: "PAID",
              latestMethod: "BANK_TRANSFER",
              latestReceiptNo: "TXN-88412",
              latestProofPath: null,
              latestProofMimeType: null,
              latestProofSignedUrl: null,
              latestPaidAt: new Date("2026-12-14"),
              createdAt: new Date("2026-12-14"),
            },
          ],
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Middleman Commissions Report" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Tariq Mahmood")).toBeInTheDocument();
    expect(screen.getByText("Ref #TXN-88412")).toBeInTheDocument();
  });

  it("verifies migration 0023 DDL and keeps client-facing PDFs/receipts isolated from commissions", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "src/db/migrations/0023_dapper_martin_li.sql"),
      "utf8",
    );
    expect(sql).toContain('CREATE TABLE "commissions"');
    expect(sql).toContain('CREATE TABLE "commission_payments"');
    expect(sql).toContain('ALTER TABLE "buybacks" ADD COLUMN "gross_buyback_amount"');
    expect(sql).toContain('ALTER TABLE "buybacks" ADD COLUMN "commission_deducted"');
    expect(sql).toContain('ALTER TABLE "refunds" ADD COLUMN "commission_deducted"');

    const bookingPdf = readFileSync(
      resolve(process.cwd(), "src/features/documents/pdf/form-document.tsx"),
      "utf8",
    );
    const receiptPdf = readFileSync(
      resolve(process.cwd(), "src/features/documents/pdf/receipt-document.tsx"),
      "utf8",
    );
    const ledgerPdf = readFileSync(
      resolve(process.cwd(), "src/features/reports/pdf/client-ledger-document.tsx"),
      "utf8",
    );
    expect(bookingPdf.toLowerCase()).not.toContain("commission");
    expect(receiptPdf.toLowerCase()).not.toContain("commission");
    expect(ledgerPdf.toLowerCase()).not.toContain("commission");
  });
});
