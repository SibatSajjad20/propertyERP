import { NextRequest } from "next/server";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRole } from "@/db/schema/enums";
import {
  AppError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
  errorMessage,
} from "@/lib/errors";
import { sanitizeDownloadFilename } from "@/lib/http-filename";
import { parseSpreadsheetBuffer } from "@/features/import/excel";

vi.mock("@/lib/auth", () => ({
  requireSession: vi.fn(),
  clearUserFlagsCache: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
  },
  withTransientDbRetry: vi.fn(async <T>(fn: () => Promise<T>) => fn()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("better-auth/crypto", () => ({
  hashPassword: vi.fn(async () => "hashed-pw"),
}));

vi.mock("@react-pdf/renderer", () => ({
  renderToBuffer: vi.fn(async () => Buffer.from("%PDF-1.4\n")),
  StyleSheet: { create: <T>(styles: T): T => styles },
  Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
  Document: () => null,
  Page: () => null,
  View: () => null,
  Text: () => null,
  Image: () => null,
  Svg: () => null,
  Path: () => null,
  Line: () => null,
}));

vi.mock("@/features/sales/queries", () => ({
  getBookingDetail: vi.fn(),
  getSoldDetail: vi.fn(),
}));

vi.mock("@/features/sales/document-numbers", () => ({
  allocateReceiptNumber: vi.fn(async () => "SM-DPR-26-0099"),
  allocateBookingNumber: vi.fn(async () => "SM-BK-2026-0001"),
  allocateDocumentNumbers: vi.fn(async () => ({
    serialNo: 1,
    applicationFormNo: "SM-GF-S1-26-001",
    registrationNo: "ASSH-GF-S1-26-SM001",
  })),
  allocatePaymentReceiptNumber: vi.fn(async () => "SM-REC-2026-0001"),
  allocateTokenReceiptNumber: vi.fn(async () => "SM-TOK-2026-0001"),
}));

vi.mock("@/features/documents/pdf/render", () => ({
  renderReceiptPdf: vi.fn(async () => Buffer.from("%PDF-1.4\n")),
  renderFormPdf: vi.fn(async () => Buffer.from("%PDF-1.4\n")),
}));

const { bossStartMock } = vi.hoisted(() => ({
  bossStartMock: vi.fn(),
}));

vi.mock("pg-boss", () => ({
  PgBoss: class MockPgBoss {
    on() {}
    start() {
      return bossStartMock();
    }
  },
}));

vi.mock("@/features/reports/queries", () => ({
  getClientLedgerReport: vi.fn(),
  getBookedUnitsReport: vi.fn(),
  getDetailedCollectionsReport: vi.fn(),
  getInstallmentsReport: vi.fn(),
  getReservedUnitsReport: vi.fn(),
  getSoldUnitsReport: vi.fn(),
  getSummaryReport: vi.fn(),
}));

vi.mock("@/features/reports/pdf/overdue-notice-document", () => ({
  OverdueNoticePdf: vi.fn(() => null),
}));

vi.mock("@/features/documents/receipts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/documents/receipts")>();
  return {
    ...actual,
    getCompanySettingsRow: vi.fn(async () => ({
      id: "11111111-1111-4111-8111-111111111111",
      bankName: "Old Bank",
      accountTitle: "Old Title",
      iban: "PK00OLD",
    })),
  };
});

import { buildBookingReceiptPdf } from "@/features/documents/receipts";
import { getBookingDetail } from "@/features/sales/queries";

import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { user } from "@/db/schema/auth";
import { blocks, categories, floors } from "@/db/schema/property";
import {
  agreements,
  authorizedSignatories,
  companySettings,
  reservations,
} from "@/db/schema/sales";
import { unitMergeRequests, units } from "@/db/schema/units";
import { requireSession } from "@/lib/auth";
import { getBoss } from "@/lib/jobs";
import { getClientLedgerReport } from "@/features/reports/queries";
import { OverdueNoticePdf } from "@/features/reports/pdf/overdue-notice-document";
import { GET as paymentPdfGet } from "@/app/api/documents/payment/[id]/pdf/route";
import { GET as reportPdfGet } from "@/app/api/documents/reports/[type]/pdf/route";
import { GET as noticePdfGet } from "@/app/api/documents/client-ledger/[id]/notice/pdf/route";
import { POST as usersPost } from "@/app/api/users/route";
import { POST as importErrorsPost } from "@/app/api/import/errors/route";
import { GET as fullExportGet } from "@/app/api/export/full/route";
import { GET as inventoryExportGet } from "@/app/api/export/inventory/route";
import { setUserDisabled } from "@/features/users/actions";
import { saveCompanySettings } from "@/features/settings/actions";
import { createReservation, extendReservation } from "@/features/sales/actions";
import { upsertClientAndKin } from "@/features/sales/client-upsert";
import { updateAgreement } from "@/features/agreements/actions";
import { approveUnitMerge } from "@/features/units/merge-actions";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";
const UUID_4 = "44444444-4444-4444-8444-444444444444";
const UUID_5 = "55555555-5555-4555-8555-555555555555";
const PROP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function mockRole(role: UserRole, id = `${role.toLowerCase()}-1`, name: string = role) {
  vi.mocked(requireSession).mockResolvedValue({
    user: { id, role, name, email: `${id}@sardarsmall.local` },
  } as Awaited<ReturnType<typeof requireSession>>);
}

describe("H3 (completion): xlsx removed; ExcelJS + RFC-4180 CSV parser", () => {
  it("parses CSV with UTF-8 BOM, quoted commas, and escaped quotes", async () => {
    const csv =
      '\uFEFFUnit Code,Unit No,Floor,Category,Notes\r\nGF-S1,S1,Ground,Shop,"Corner, ""Prime"" shop"\r\n';
    const parsed = await parseSpreadsheetBuffer(Buffer.from(csv, "utf8"), "units.csv");
    expect(parsed.sheetName).toBe("CSV");
    expect(parsed.dataRows).toBe(1);
    expect(parsed.rawRows[0]?.["Unit Code"]).toBe("GF-S1");
    expect(parsed.rawRows[0]?.["Notes"]).toBe('Corner, "Prime" shop');
  });

  it("rejects legacy .xls files with a clear migration message", async () => {
    await expect(
      parseSpreadsheetBuffer(Buffer.from("dummy"), "legacy-schedule.xls"),
    ).rejects.toThrow("Legacy .xls binary spreadsheets are not supported");
  });
});

describe("M1: ensureReceiptNo uses ON CONFLICT DO NOTHING (no 25P02 aborted tx)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles concurrent receipt insert race via onConflictDoNothing and returns winner's receiptNo", async () => {
    mockRole("SALES", "sales-1", "Sales Rep");
    vi.mocked(getBookingDetail).mockResolvedValue({
      booking: {
        id: UUID_1,
        bookingNo: "SM-BK-2026-0001",
        serialNo: 1,
        applicationFormNo: "SM-GF-S1-26-001",
        registrationNo: "ASSH-GF-S1-26-SM001",
        unitCode: "GF-S1",
        floorName: "Ground",
        categoryName: "Shop",
        grossAreaSqft: "300.00",
        netAreaSqft: "280.00",
        ratePerSqftPkr: "25000.00",
        netPrice: "7500000.00",
        downPayment: "1500000.00",
        installmentCount: 12,
        plan: "MONTHLY",
        createdAt: new Date("2026-01-01"),
        updatedAt: new Date("2026-01-01"),
        bookingOffice: "SARDAR'S MALL",
        salesAgent: "Sales Rep",
        createdByName: "Sales Rep",
        clientName: "Ahmed Khan",
        clientRelationPrefix: "S/O",
        clientRelationName: "Tariq",
        clientCnic: "37405-1234567-1",
        clientEmail: "a@example.com",
        clientPhone: "03001234567",
        homeAddress: "Rawalpindi",
      },
      payments: [
        {
          amount: "1500000.00",
          isVoided: false,
          paidAt: new Date("2026-01-01"),
          method: "BANK_TRANSFER",
          bank: "HBL",
          reference: "TX-1",
          chequeNo: null,
          notes: null,
        },
      ],
      installments: [{ amount: "500000.00", type: "REGULAR" }],
    } as never);

    // Non-tx selects for listActiveSignatories + getCompanySettingsRow
    const dbSelectChain = {
      from: vi.fn((table: unknown) => {
        if (table === authorizedSignatories) {
          return {
            where: () => ({
              orderBy: async () => [
                { id: UUID_2, name: "Director", designation: "Director", isActive: true },
              ],
            }),
          };
        }
        return {
          limit: async () => [
            {
              id: UUID_3,
              bankName: "HBL",
              accountTitle: "Sardar's Mall",
              iban: "PK00HBL",
            },
          ],
        };
      }),
    };
    vi.mocked(db.select).mockReturnValue(dbSelectChain as never);

    // Inside ensureReceiptNo transaction:
    // 1) Initial SELECT returns [] (no receipt yet)
    // 2) INSERT ... ON CONFLICT DO NOTHING RETURNING returns [] (lost race!)
    // 3) Follow-up SELECT succeeds in same healthy tx and returns winner's receiptNo
    let onConflictCalled = false;
    const selectResults = [[], [{ receiptNo: "SM-DPR-26-0042" }]];
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => selectResults.shift() ?? [],
          }),
        }),
      }),
      insert: () => ({
        values: () => ({
          onConflictDoNothing: () => {
            onConflictCalled = true;
            return {
              returning: async () => [], // concurrent winner inserted first
            };
          },
        }),
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const result = await buildBookingReceiptPdf(UUID_1);
    expect(onConflictCalled).toBe(true);
    expect(result.receiptNo).toBe("SM-DPR-26-0042");
  });
});

describe("M2: PDF/export route hardening, filename sanitization, and overdue notice integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sanitizes Content-Disposition filenames against header injection", () => {
    expect(sanitizeDownloadFilename('report"; filename="evil.exe\r\n')).toBe(
      "report_filename_evil.exe",
    );
    expect(sanitizeDownloadFilename("../../../etc/passwd")).toBe(".._.._.._etc_passwd");
    expect(sanitizeDownloadFilename("sardars-mall-summary-2026-12-07.pdf")).toBe(
      "sardars-mall-summary-2026-12-07.pdf",
    );
  });

  it("payment/[id]/pdf does NOT compare non-UUID receiptNo against payments.id UUID column", async () => {
    mockRole("SALES");
    let capturedWhere: SQL | undefined;
    const chain = {
      from: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      where: vi.fn((cond: SQL) => {
        capturedWhere = cond;
        return chain;
      }),
      limit: vi.fn(async () => []),
    };
    vi.mocked(db.select).mockReturnValue(chain as never);

    const res = await paymentPdfGet(
      new NextRequest(
        "https://erp.example.com/api/documents/payment/SM-REC-2026-0001/pdf",
      ),
      { params: Promise.resolve({ id: "SM-REC-2026-0001" }) },
    );

    expect(res.status).toBe(404);
    expect(capturedWhere).toBeDefined();
    const compiled = new PgDialect().sqlToQuery(capturedWhere!);
    expect(compiled.sql).toContain('"payments"."receipt_no"');
    expect(compiled.sql).not.toContain('"payments"."id"');
  });

  it("reports/[type]/pdf rejects unknown report types with 404 instead of interpolating into header", async () => {
    mockRole("ADMIN");
    const res = await reportPdfGet(
      new NextRequest("https://erp.example.com/api/documents/reports/evil/pdf"),
      { params: Promise.resolve({ type: 'summary"; filename="evil.pdf' }) },
    );
    expect(res.status).toBe(404);
  });

  it("client-ledger/[id]/notice/pdf ignores spoofed amount/issuer/milestone query params and logs audit entry", async () => {
    mockRole("SALES", "sales-user-7", "Ali Sales");
    vi.mocked(getClientLedgerReport).mockResolvedValue({
      client: {
        id: UUID_1,
        title: "Mr",
        fullName: "Ahmed Khan",
        relationPrefix: "S/O",
        relationName: "Tariq",
        cnic: "37405-1234567-1",
        phone: "0300-1234567",
        homeAddress: "Rawalpindi",
        postalAddress: "Rawalpindi",
      },
      units: [
        {
          unitId: UUID_2,
          unitCode: "GF-S12",
          floorName: "Ground",
          categoryName: "Shop",
          grossAreaSqft: "300",
          netAreaSqft: "280",
          bookingId: "SM-BK-1",
          relationType: "BOOKED",
        },
      ],
      selectedUnitId: UUID_2,
      selectedUnitDetails: {
        unitId: UUID_2,
        unitCode: "GF-S12",
        floorName: "Ground",
        categoryName: "Shop",
        grossAreaSqft: "300",
        netAreaSqft: "280",
        bookingNo: "SM-BK-1",
        applicationFormNo: "SM-GF-S12-26-001",
        plan: "MONTHLY",
        status: "ACTIVE",
      },
      scheduleRows: [
        {
          seq: 1,
          label: "Installment #1",
          dueDate: "2026-10-01",
          amountPkr: "250000",
          paidAmountPkr: "50000",
          status: "OVERDUE",
          surchargePkr: null,
        },
      ],
    } as never);

    const selectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn(async () => [
        { name: "Chief Accountant", designation: "Head of Finance" },
      ]),
    };
    vi.mocked(db.select).mockReturnValue(selectChain as never);

    const auditEntries: Array<Record<string, unknown>> = [];
    vi.mocked(db.insert).mockImplementation(
      (table: unknown) =>
        ({
          values: async (val: Record<string, unknown>) => {
            if (table === auditLog) auditEntries.push(val);
          },
        }) as never,
    );

    const req = new NextRequest(
      `https://erp.example.com/api/documents/client-ledger/${UUID_1}/notice/pdf?seq=1&amount=999999999&issuer=FakeCEO&designation=SupremeBoss&milestone=ForgedMilestone`,
    );
    const res = await noticePdfGet(req, { params: Promise.resolve({ id: UUID_1 }) });

    expect(res.status).toBe(200);
    const pdfCallArg = vi.mocked(OverdueNoticePdf).mock.calls[0]?.[0];
    // Amount strictly from DB (250,000 - 50,000 = 200,000), ignoring ?amount=999999999
    expect(pdfCallArg?.data.installment.pendingAmountPkr).toBe("200,000");
    // Milestone strictly from DB row label
    expect(pdfCallArg?.data.installment.milestoneName).toBe("Installment #1");
    // Issuer falls back to session user when query param doesn't match an active signatory
    expect(pdfCallArg?.data.issuedBy.name).toBe("Ali Sales");
    expect(pdfCallArg?.data.issuedBy.designation).toBe("Recovery & Accounts Management");
    // Notice issuance recorded in audit_log
    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0]?.entity).toBe("overdue_notice");
    expect(auditEntries[0]?.action).toBe("CREATE");
  });
});

describe("M3: Transactions, row locks, property checks, and audit trails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("POST /api/users returns 401 on unauthenticated request instead of 500", async () => {
    vi.mocked(requireSession).mockRejectedValue(
      new UnauthorizedError("Sign in required"),
    );
    const res = await usersPost(
      new Request("https://erp.example.com/api/users", {
        method: "POST",
        body: JSON.stringify({ name: "Test" }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("setUserDisabled locks active admins inside a transaction and prevents disabling the last admin", async () => {
    mockRole("ADMIN", "admin-self");
    const lockedTables: unknown[] = [];

    const tx = {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            orderBy: () => ({
              for: async () => {
                lockedTables.push(table);
                return [{ id: "admin-target" }]; // only 1 active admin
              },
            }),
            for: async () => {
              lockedTables.push(table);
              return [
                {
                  id: "admin-target",
                  name: "Target",
                  email: "t@example.com",
                  role: "ADMIN",
                  disabled: false,
                  mustChangePassword: false,
                },
              ];
            },
          }),
        }),
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(setUserDisabled({ id: "admin-target", disabled: true })).rejects.toThrow(
      "Keep at least one active administrator.",
    );
    expect(lockedTables).toEqual([user, user]);
  });

  it("saveCompanySettings runs in a transaction and writes company_settings audit entry", async () => {
    mockRole("ADMIN", "admin-1");
    const auditEntries: Array<Record<string, unknown>> = [];

    const tx = {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            for: async () =>
              table === companySettings
                ? [
                    {
                      id: UUID_1,
                      bankName: "Old Bank",
                      accountTitle: "Old",
                      iban: "PK00",
                    },
                  ]
                : [],
          }),
          for: async () =>
            table === authorizedSignatories
              ? [{ id: UUID_2, name: "Old Sig", designation: "Mgr", isActive: true }]
              : [],
        }),
      }),
      update: () => ({
        set: () => ({
          where: async () => undefined,
        }),
      }),
      insert: (table: unknown) => ({
        values: async (val: Record<string, unknown>) => {
          if (table === auditLog) auditEntries.push(val);
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const res = await saveCompanySettings({
      bankName: "HBL",
      accountTitle: "Sardar's Mall",
      iban: "PK36SCBL0000001123456702",
      signatories: [
        { name: "Director Ops", designation: "Director", sortOrder: 0, isActive: true },
      ],
    });

    expect(res).toEqual({ ok: true });
    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0]?.entity).toBe("company_settings");
    expect(auditEntries[0]?.action).toBe("UPDATE");
  });

  it("createReservation rejects non-sellable units", async () => {
    mockRole("SALES");
    const tx = {
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: () => ({
            returning: async () => [{ id: UUID_3, fullName: "Buyer" }],
          }),
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
            for: async () => [
              { id: UUID_1, unitCode: "GF-A1", status: "AVAILABLE", isSellable: false },
            ],
          }),
        }),
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(
      createReservation({
        unitId: UUID_1,
        durationDays: 7,
        client: {
          fullName: "Buyer Name",
          relationPrefix: "S/O",
          relationName: "Father Name",
          cnic: "37405-1234567-1",
          phone: "03001234567",
          homeAddress: "Rawalpindi",
          postalAddress: "Rawalpindi",
        },
      }),
    ).rejects.toThrow("This unit is not sellable");
  });

  it("extendReservation runs inside a transaction with FOR UPDATE, blocks expired reservations, and audits valid extensions", async () => {
    mockRole("ADMIN", "admin-1");

    // 1. Expired reservation blocked
    const expiredTx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [
              {
                id: UUID_1,
                unitId: UUID_2,
                status: "ACTIVE",
                expiresAt: new Date(Date.now() - 60_000),
                durationDays: 7,
              },
            ],
          }),
        }),
      }),
    };
    vi.mocked(db.transaction).mockImplementationOnce(async (fn) =>
      fn(expiredTx as never),
    );

    await expect(
      extendReservation({ reservationId: UUID_1, additionalDays: 3 }),
    ).rejects.toThrow("Cannot extend an already expired reservation");

    // 2. Active unexpired reservation extended + audited
    const auditEntries: Array<Record<string, unknown>> = [];
    const futureExpiry = new Date(Date.now() + 86_400_000);
    const activeTx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [
              {
                id: UUID_1,
                unitId: UUID_2,
                status: "ACTIVE",
                expiresAt: futureExpiry,
                durationDays: 7,
              },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (vals: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => [{ id: UUID_1, unitId: UUID_2, ...vals }],
          }),
        }),
      }),
      insert: (table: unknown) => ({
        values: async (val: Record<string, unknown>) => {
          if (table === auditLog) auditEntries.push(val);
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementationOnce(async (fn) => fn(activeTx as never));

    const extended = await extendReservation({
      reservationId: UUID_1,
      additionalDays: 5,
    });
    expect(extended.durationDays).toBe(12);
    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0]?.action).toBe("RESERVATION_EXTEND");
  });

  it("upsertClientAndKin uses atomic onConflictDoUpdate on clients.cnic", async () => {
    const onConflictSpy = vi.fn(() => ({
      returning: async () => [{ id: UUID_1, cnic: "37405-1234567-1", fullName: "Test" }],
    }));
    const tx = {
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: onConflictSpy,
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
    };

    const result = await upsertClientAndKin(
      tx as never,
      {
        fullName: "Test",
        relationPrefix: "S/O",
        relationName: "Father",
        cnic: "37405-1234567-1",
        phone: "03001234567",
        homeAddress: "Addr",
        postalAddress: "Addr",
      },
      null,
    );

    expect(result.client.id).toBe(UUID_1);
    expect(onConflictSpy).toHaveBeenCalledTimes(1);
  });

  it("updateAgreement blocks edits once SIGNED_UPLOADED and audits draft/generated updates", async () => {
    mockRole("ADMIN", "admin-1");
    const payload = {
      id: UUID_1,
      sellerName: "Sardar Group",
      agreementDate: "2026-12-07",
      anticipatedCompletionDate: "2028-12-01",
      buyerNationality: "Pakistani",
      nomineeNationality: "Pakistani",
    };

    // 1. SIGNED_UPLOADED blocked
    const signedTx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [{ id: UUID_1, status: "SIGNED_UPLOADED" }],
          }),
        }),
      }),
    };
    vi.mocked(db.transaction).mockImplementationOnce(async (fn) => fn(signedTx as never));

    await expect(updateAgreement(payload)).rejects.toThrow(
      "Cannot modify an agreement after the signed copy has been uploaded",
    );

    // 2. GENERATED allowed + audited
    const auditEntries: Array<Record<string, unknown>> = [];
    const draftTx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [
              {
                id: UUID_1,
                status: "GENERATED",
                sellerName: "Old Seller",
                agreementDate: new Date("2026-01-01"),
                anticipatedCompletionDate: "2028-01-01",
                buyerNationality: "Pakistani",
                nomineeNationality: "Pakistani",
                witness1Name: null,
                witness2Name: null,
                notes: null,
              },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (vals: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => [{ id: UUID_1, ...vals }],
          }),
        }),
      }),
      insert: (table: unknown) => ({
        values: async (val: Record<string, unknown>) => {
          if (table === auditLog) auditEntries.push(val);
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementationOnce(async (fn) => fn(draftTx as never));

    const updated = await updateAgreement(payload);
    expect(updated).toEqual({ success: true, id: UUID_1 });
    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0]?.entity).toBe("agreement");
    expect(auditEntries[0]?.action).toBe("UPDATE");
  });

  it("approveUnitMerge locks units with deterministic orderBy and rejects cross-property floor overrides", async () => {
    mockRole("ADMIN", "admin-1");
    let usedOrderByOnUnits = false;

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === unitMergeRequests) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: UUID_5,
                    propertyId: PROP_A,
                    status: "PENDING",
                    targetFloorId: UUID_3,
                    targetCategoryId: UUID_4,
                    proposedUnitCode: "GF-S1-2",
                    proposedUnitNumber: "S1-2",
                    proposedNetAreaSqft: "500.00",
                    proposedGrossAreaSqft: "550.00",
                    proposedRatePerSqftPkr: "25000.00",
                    proposedPriceAdjustmentPkr: "0",
                    proposedPriceAdjustmentReason: null,
                    sourceUnitsSnapshot: [
                      { id: UUID_2, unitCode: "GF-S2" },
                      { id: UUID_1, unitCode: "GF-S1" },
                    ],
                  },
                ],
              }),
            };
          }
          if (table === units) {
            return {
              where: () => ({
                orderBy: () => {
                  usedOrderByOnUnits = true;
                  return {
                    for: async () => [
                      { id: UUID_1, unitCode: "GF-S1", status: "AVAILABLE", version: 1 },
                      { id: UUID_2, unitCode: "GF-S2", status: "AVAILABLE", version: 1 },
                    ],
                  };
                },
              }),
            };
          }
          if (table === floors) {
            return {
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [{ id: UUID_3, propertyId: PROP_B }], // DIFFERENT property!
                }),
              }),
            };
          }
          if (table === categories) {
            return {
              where: () => ({
                limit: async () => [{ id: UUID_4, name: "Shop", propertyId: PROP_A }],
              }),
            };
          }
          return { where: () => ({ limit: async () => [] }) };
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(
      approveUnitMerge({
        mergeRequestId: UUID_5,
        targetFloorId: UUID_3,
      }),
    ).rejects.toThrow("Target floor must belong to the same property");
    expect(usedOrderByOnUnits).toBe(true);
  });
});

describe("M5: Error allowlist, /api/import/errors cap, HTTP status codes, and jobs.ts recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("errorMessage uses strict allowlist and masks raw DB/runtime errors", () => {
    expect(errorMessage(new AppError("Allowed business message", "BAD_REQ", 400))).toBe(
      "Allowed business message",
    );
    expect(
      errorMessage(
        new Error('duplicate key value violates unique constraint "clients_cnic_idx"'),
      ),
    ).toBe("Something went wrong. Try again, or ask an administrator.");
    expect(
      errorMessage(new Error("Cannot read properties of undefined (reading 'id')")),
    ).toBe("Something went wrong. Try again, or ask an administrator.");
  });

  it("/api/import/errors enforces RBAC with 403 and rejects oversized headers/rows with 400", async () => {
    mockRole("SALES");
    const forbiddenRes = await importErrorsPost(
      new Request("https://erp.example.com/api/import/errors", {
        method: "POST",
        body: JSON.stringify({ headers: ["Unit Code"], errorRows: [] }),
      }),
    );
    expect(forbiddenRes.status).toBe(403);

    mockRole("ADMIN");
    const tooManyHeaders = Array.from({ length: 51 }, (_, i) => `Col_${i}`);
    const badRes = await importErrorsPost(
      new Request("https://erp.example.com/api/import/errors", {
        method: "POST",
        body: JSON.stringify({ headers: tooManyHeaders, errorRows: [] }),
      }),
    );
    expect(badRes.status).toBe(400);
  });

  it("/api/export/full and /api/export/inventory return 403 (not 400) for unauthorized roles", async () => {
    mockRole("SALES");
    const fullRes = await fullExportGet();
    expect(fullRes.status).toBe(403);

    const invRes = await inventoryExportGet(
      new NextRequest("https://erp.example.com/api/export/inventory"),
    );
    expect(invRes.status).toBe(403);
  });

  it("getBoss clears cached rejected promise so subsequent startup succeeds", async () => {
    const prevUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgres://local/test";
    try {
      bossStartMock.mockRejectedValueOnce(new Error("Transient DB blip"));
      await expect(getBoss()).rejects.toThrow("Transient DB blip");

      bossStartMock.mockResolvedValueOnce(undefined);
      const boss = await getBoss();
      expect(boss).toBeDefined();
      expect(bossStartMock).toHaveBeenCalledTimes(2);
    } finally {
      process.env.DATABASE_URL = prevUrl;
    }
  });
});

// Ensure unused imports aren't flagged
void blocks;
void agreements;
void reservations;
void ForbiddenError;
void ValidationError;
