import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRole } from "@/db/schema/enums";
import { ConflictError, ForbiddenError, ValidationError } from "@/lib/errors";
import {
  sanitizeSpreadsheetText,
  sanitizeSpreadsheetValue,
} from "@/lib/spreadsheet-sanitize";
import {
  isValidAgreementPath,
  isValidClientDocumentPath,
  isValidMergeProofPath,
} from "@/features/documents/storage-paths";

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

vi.mock("@/lib/supabase-server", () => ({
  isStorageConfigured: vi.fn(() => true),
  getSupabaseServer: vi.fn(),
}));

vi.mock("@/features/dashboard/queries", () => ({
  getExportInventoryData: vi.fn(async () => []),
  getExportSoldUnitsData: vi.fn(async () => []),
  getExportFloorSummaryData: vi.fn(async () => []),
  invalidateDashboardBundleCache: vi.fn(),
  invalidateNavCountsCache: vi.fn(),
}));

import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { importBatches } from "@/db/schema/import";
import {
  bookings,
  buybacks,
  installments,
  refunds,
  reservations,
  sales,
} from "@/db/schema/sales";
import { units, unitStatusHistory } from "@/db/schema/units";
import { requireSession } from "@/lib/auth";
import { getSupabaseServer, isStorageConfigured } from "@/lib/supabase-server";
import { getExportInventoryData } from "@/features/dashboard/queries";
import { GET as exportRouteGet } from "@/app/api/export/route";
import { completeDocumentUpload } from "@/features/documents/actions";
import { completeSignedAgreementUpload } from "@/features/agreements/actions";
import { requestUnitMerge } from "@/features/units/merge-actions";
import {
  generateInventoryCsv,
  generateInventoryExcel,
} from "@/features/dashboard/export";
import { workbookToBuffer } from "@/features/export/workbook";
import { generateErrorRowsWorkbook } from "@/features/import/excel";
import { buybackSale, returnBooking } from "@/features/sales/actions";
import { archiveUnit, archiveUnitAction } from "@/features/units/actions";
import { rollbackLatestBatch } from "@/features/import/actions";

const UNIT_A = "11111111-1111-4111-8111-111111111111";
const UNIT_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_ID = "33333333-3333-4333-8333-333333333333";
const KIN_ID = "44444444-4444-4444-8444-444444444444";
const SALE_ID = "55555555-5555-4555-8555-555555555555";
const BOOKING_ID = "66666666-6666-4666-8666-666666666666";
const AGREEMENT_ID = "77777777-7777-4777-8777-777777777777";
const OTHER_AGREEMENT_ID = "88888888-8888-4888-8888-888888888888";
const FILE_UUID = "99999999-9999-4999-8999-999999999999";
const FLOOR_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CATEGORY_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BATCH_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const REFUND_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const BUYBACK_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function mockRole(role: UserRole) {
  vi.mocked(requireSession).mockResolvedValue({
    user: { id: `${role.toLowerCase()}-user-1`, role, name: role },
  } as Awaited<ReturnType<typeof requireSession>>);
}

function mockSupabaseStorage(opts: {
  signedUrls?: Array<{ signedUrl?: string; error?: string | null }>;
  signedError?: { message: string } | null;
  listEntries?: Array<{ name: string; metadata?: Record<string, unknown> }>;
}) {
  const bucket = {
    createSignedUrls: vi.fn(async () => ({
      data: opts.signedUrls ?? [
        { signedUrl: "https://storage.local/signed", error: null },
      ],
      error: opts.signedError ?? null,
    })),
    list: vi.fn(async () => ({
      data: opts.listEntries ?? [],
      error: null,
    })),
  };
  vi.mocked(getSupabaseServer).mockReturnValue({
    storage: {
      from: vi.fn(() => bucket),
    },
  } as unknown as ReturnType<typeof getSupabaseServer>);
  return bucket;
}

describe("H1: /api/export enforces units.export permission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks SALES role with 403 and does not execute export queries", async () => {
    mockRole("SALES");
    const req = new NextRequest(
      "https://erp.example.com/api/export?type=inventory&format=csv",
    );
    const res = await exportRouteGet(req);
    expect(res.status).toBe(403);
    expect(getExportInventoryData).not.toHaveBeenCalled();
  });

  it("allows INVENTORY_MANAGER and ADMIN to export inventory", async () => {
    vi.mocked(getExportInventoryData).mockResolvedValue([]);

    mockRole("INVENTORY_MANAGER");
    const resMgr = await exportRouteGet(
      new NextRequest("https://erp.example.com/api/export?type=inventory&format=csv"),
    );
    expect(resMgr.status).toBe(200);
    expect(resMgr.headers.get("Content-Type")).toContain("text/csv");

    mockRole("ADMIN");
    const resAdmin = await exportRouteGet(
      new NextRequest("https://erp.example.com/api/export?type=inventory&format=csv"),
    );
    expect(resAdmin.status).toBe(200);
  });
});

describe("H2: Storage path traversal & object metadata verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isStorageConfigured).mockReturnValue(true);
  });

  it("validates anchored UUID storage paths and rejects traversal/smuggling payloads", () => {
    expect(
      isValidClientDocumentPath({
        storagePath: `clients/${CLIENT_ID}/CNIC_FRONT-${FILE_UUID}.jpg`,
        ownerType: "CLIENT",
        clientId: CLIENT_ID,
        docType: "CNIC_FRONT",
      }),
    ).toBe(true);

    expect(
      isValidClientDocumentPath({
        storagePath: `kin/${KIN_ID}/CNIC_BACK-${FILE_UUID}.pdf`,
        ownerType: "KIN",
        clientId: CLIENT_ID,
        kinId: KIN_ID,
        docType: "CNIC_BACK",
      }),
    ).toBe(true);

    // Traversal, encoded dots, wrong prefix, wrong extension, extra segment
    const badClientPaths = [
      `clients/${CLIENT_ID}/../clients/${UNIT_B}/CNIC_FRONT-${FILE_UUID}.jpg`,
      `clients/${CLIENT_ID}/%2e%2e/secret.pdf`,
      `clients/${CLIENT_ID}\\CNIC_FRONT-${FILE_UUID}.jpg`,
      `clients/${CLIENT_ID}/CNIC_FRONT-${FILE_UUID}.html`,
      `clients/${CLIENT_ID}/nested/CNIC_FRONT-${FILE_UUID}.jpg`,
      `clients/${UNIT_B}/CNIC_FRONT-${FILE_UUID}.jpg`,
    ];
    for (const bad of badClientPaths) {
      expect(
        isValidClientDocumentPath({
          storagePath: bad,
          ownerType: "CLIENT",
          clientId: CLIENT_ID,
          docType: "CNIC_FRONT",
        }),
      ).toBe(false);
    }

    expect(
      isValidAgreementPath(AGREEMENT_ID, `agreements/${AGREEMENT_ID}/${FILE_UUID}.pdf`),
    ).toBe(true);
    expect(
      isValidAgreementPath(
        AGREEMENT_ID,
        `agreements/${OTHER_AGREEMENT_ID}/${FILE_UUID}.pdf`,
      ),
    ).toBe(false);
    expect(
      isValidAgreementPath(AGREEMENT_ID, `agreements/${AGREEMENT_ID}/../other.pdf`),
    ).toBe(false);

    expect(isValidMergeProofPath(`merge-proofs/${FILE_UUID}.pdf`)).toBe(true);
    expect(
      isValidMergeProofPath(`clients/${CLIENT_ID}/CNIC_FRONT-${FILE_UUID}.pdf`),
    ).toBe(false);
    expect(isValidMergeProofPath(`merge-proofs/../${FILE_UUID}.pdf`)).toBe(false);
  });

  it("completeDocumentUpload rejects traversal paths, missing storage objects, and spoofed size/MIME", async () => {
    mockRole("SALES");

    // 1. Traversal path rejected before touching storage
    await expect(
      completeDocumentUpload({
        ownerType: "CLIENT",
        clientId: CLIENT_ID,
        docType: "CNIC_FRONT",
        storagePath: `clients/${CLIENT_ID}/../other/${FILE_UUID}.jpg`,
        mimeType: "image/jpeg",
        sizeBytes: 1024,
      }),
    ).rejects.toThrow(ValidationError);

    const validPath = `clients/${CLIENT_ID}/CNIC_FRONT-${FILE_UUID}.jpg`;

    // 2. Missing storage object rejected
    mockSupabaseStorage({
      signedUrls: [{ error: "Object not found" }],
    });
    await expect(
      completeDocumentUpload({
        ownerType: "CLIENT",
        clientId: CLIENT_ID,
        docType: "CNIC_FRONT",
        storagePath: validPath,
        mimeType: "image/jpeg",
        sizeBytes: 1024,
      }),
    ).rejects.toThrow("Upload was not found in storage");

    // 3. Spoofed sizeBytes (client claims 100 bytes, actual object is 8 MB) rejected
    mockSupabaseStorage({
      signedUrls: [{ signedUrl: "https://storage.local/ok", error: null }],
      listEntries: [
        {
          name: `CNIC_FRONT-${FILE_UUID}.jpg`,
          metadata: { size: 8 * 1024 * 1024, mimetype: "image/jpeg" },
        },
      ],
    });
    await expect(
      completeDocumentUpload({
        ownerType: "CLIENT",
        clientId: CLIENT_ID,
        docType: "CNIC_FRONT",
        storagePath: validPath,
        mimeType: "image/jpeg",
        sizeBytes: 100,
      }),
    ).rejects.toThrow("5 MB");

    // 4. Spoofed MIME type (client claims image/jpeg, actual object is text/html) rejected
    mockSupabaseStorage({
      signedUrls: [{ signedUrl: "https://storage.local/ok", error: null }],
      listEntries: [
        {
          name: `CNIC_FRONT-${FILE_UUID}.jpg`,
          metadata: { size: 1024, mimetype: "text/html" },
        },
      ],
    });
    await expect(
      completeDocumentUpload({
        ownerType: "CLIENT",
        clientId: CLIENT_ID,
        docType: "CNIC_FRONT",
        storagePath: validPath,
        mimeType: "image/jpeg",
        sizeBytes: 1024,
      }),
    ).rejects.toThrow("Unsupported file type");
  });

  it("completeSignedAgreementUpload rejects cross-agreement paths and missing storage objects", async () => {
    mockRole("ADMIN");

    await expect(
      completeSignedAgreementUpload({
        agreementId: AGREEMENT_ID,
        storagePath: `agreements/${OTHER_AGREEMENT_ID}/${FILE_UUID}.pdf`,
        mimeType: "application/pdf",
        fileName: "signed.pdf",
      }),
    ).rejects.toThrow("Invalid storage path");

    mockSupabaseStorage({
      signedUrls: [{ error: "Object not found" }],
    });

    await expect(
      completeSignedAgreementUpload({
        agreementId: AGREEMENT_ID,
        storagePath: `agreements/${AGREEMENT_ID}/${FILE_UUID}.pdf`,
        mimeType: "application/pdf",
        fileName: "signed.pdf",
      }),
    ).rejects.toThrow("Signed agreement file was not found in storage");
  });

  it("requestUnitMerge rejects arbitrary proofStoragePath and missing storage objects", async () => {
    mockRole("INVENTORY_MANAGER");

    const baseMergePayload = {
      sourceUnitIds: [UNIT_A, UNIT_B],
      proposedUnitCode: "GF-S10-11",
      proposedUnitNumber: "S10-11",
      targetFloorId: FLOOR_ID,
      targetCategoryId: CATEGORY_ID,
      proposedNetAreaSqft: "600.00",
      proposedGrossAreaSqft: "650.00",
      proposedRatePerSqftPkr: "25000.00",
      proposedPriceAdjustmentPkr: "0",
      proofFileName: "approval.pdf",
      proofMimeType: "application/pdf",
      reason: "Combine adjacent shops",
    };

    await expect(
      requestUnitMerge({
        ...baseMergePayload,
        proofStoragePath: `clients/${CLIENT_ID}/CNIC_FRONT-${FILE_UUID}.pdf`,
      }),
    ).rejects.toThrow("Invalid proof document path");

    mockSupabaseStorage({
      signedUrls: [{ error: "Object not found" }],
    });

    await expect(
      requestUnitMerge({
        ...baseMergePayload,
        proofStoragePath: `merge-proofs/${FILE_UUID}.pdf`,
      }),
    ).rejects.toThrow("Merge proof file was not found in storage");
  });
});

describe("H3: Spreadsheet formula injection neutralization", () => {
  it("neutralizes formula triggers while preserving benign text, placeholders, and negative decimals", () => {
    expect(sanitizeSpreadsheetText("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeSpreadsheetText("+1+1")).toBe("'+1+1");
    expect(sanitizeSpreadsheetText("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(sanitizeSpreadsheetText("-2+3")).toBe("'-2+3");
    expect(sanitizeSpreadsheetText('\t=HYPERLINK("http://evil")')).toBe(
      '\'\t=HYPERLINK("http://evil")',
    );
    expect(sanitizeSpreadsheetText(" =1+1")).toBe("' =1+1");

    // Benign values preserved unchanged
    expect(sanitizeSpreadsheetText("Sardar Group")).toBe("Sardar Group");
    expect(sanitizeSpreadsheetText("-")).toBe("-");
    expect(sanitizeSpreadsheetText("-5000.00")).toBe("-5000.00");
    expect(sanitizeSpreadsheetValue(-5000)).toBe(-5000);
  });

  it("escapes formula payloads across CSV, Dashboard Excel, generic workbook, and Import error exports", async () => {
    const evilRef = '=HYPERLINK("https://attacker.test","Click")';
    const inventoryRow = {
      unitCode: "GF-S1",
      unitNumber: "S1",
      floorName: "Ground Floor",
      level: 0,
      blockName: "Block A",
      categoryName: "Shop",
      netAreaSqft: "300.00",
      grossAreaSqft: "320.00",
      ratePerSqftPkr: "25000.00",
      priceAdjustmentPkr: "0.00",
      totalPricePkr: "8000000.00",
      status: "AVAILABLE",
      isSellable: true,
      ownershipGroup: "+Sardar",
      subOwner: null,
      bookingRef: evilRef,
      soldPricePkr: null,
      soldAt: null,
      notes: null,
    };

    const csv = generateInventoryCsv([inventoryRow]);
    expect(csv).toContain("'+Sardar");
    expect(csv).toContain(`"'=HYPERLINK(""https://attacker.test"",""Click"")"`);

    const invBuf = await generateInventoryExcel([inventoryRow]);
    const invWb = new ExcelJS.Workbook();
    await invWb.xlsx.load(invBuf as never);
    const invSheet = invWb.getWorksheet("Inventory")!;
    expect(invSheet.getRow(2).getCell(13).value).toBe("'+Sardar");
    expect(invSheet.getRow(2).getCell(14).value).toBe(`'${evilRef}`);

    const genericBuf = await workbookToBuffer([
      { name: "Clients", rows: [{ name: "=1+1", balance: -250 }] },
    ]);
    const genericWb = new ExcelJS.Workbook();
    await genericWb.xlsx.load(genericBuf as never);
    const genericSheet = genericWb.getWorksheet("Clients")!;
    expect(genericSheet.getRow(2).getCell(1).value).toBe("'=1+1");
    expect(genericSheet.getRow(2).getCell(2).value).toBe(-250);

    const errBuf = await generateErrorRowsWorkbook(
      ["Unit Code", "Notes"],
      [
        {
          rowIndex: 2,
          raw: { "Unit Code": "GF-S1", Notes: "=CMD|' /C calc'!A0" },
          cleaned: {} as never,
          status: "ERROR",
          errors: ["=Bad error"],
          warnings: [],
        },
      ],
    );
    const errWb = new ExcelJS.Workbook();
    await errWb.xlsx.load(errBuf as never);
    const errSheet = errWb.getWorksheet("Import Errors")!;
    expect(errSheet.getRow(2).getCell(2).value).toBe("'=CMD|' /C calc'!A0");
    expect(errSheet.getRow(2).getCell(3).value).toBe("'=Bad error");
  });
});

describe("H4: buybackSale IDOR/audit, returnBooking audit, archiveUnit guard, rollbackLatestBatch safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("buybackSale rejects mismatched saleId (cross-unit IDOR)", async () => {
    mockRole("ADMIN");
    const selectQueue: unknown[][] = [
      [
        {
          id: UNIT_A,
          unitCode: "GF-S1",
          status: "SOLD",
          version: 2,
          soldPricePkr: "5000000.00",
        },
      ],
      [], // saleId does not match unit_id = UNIT_A + status = ACTIVE
    ];
    const tx = {
      select: () => tx,
      from: () => tx,
      where: () => tx,
      for: async () => selectQueue.shift() ?? [],
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(
      buybackSale({
        unitId: UNIT_A,
        saleId: SALE_ID,
        buybackAmountPkr: "4500000.00",
        method: "BANK_TRANSFER",
        reason: "Client requested buyback",
      }),
    ).rejects.toThrow("Selected sale record does not match an active sale for this unit");
  });

  it("buybackSale marks linked ACTIVE sale as BOUGHT_BACK when given bookingId and writes BUYBACK audit log", async () => {
    mockRole("ADMIN");
    const selectQueue: unknown[][] = [
      [
        {
          id: UNIT_A,
          unitCode: "GF-S1",
          status: "SOLD",
          version: 3,
          soldPricePkr: "5000000.00",
        },
      ],
      [
        {
          id: BOOKING_ID,
          unitId: UNIT_A,
          clientId: CLIENT_ID,
          netPrice: "5000000.00",
          status: "COMPLETED",
        },
      ],
      [{ id: SALE_ID }], // linked ACTIVE sale for bookingId
      [], // commissions lookup (none)
      // Inside changeUnitStatusInTx:
      [
        {
          id: UNIT_A,
          unitCode: "GF-S1",
          status: "SOLD",
          version: 3,
          isSellable: true,
          soldPricePkr: "5000000.00",
          soldAt: new Date(),
          soldBy: "admin-user-1",
          bookingRef: "SM-BK-1",
          ratePerSqftPkr: "25000.00",
          netAreaSqft: "200.00",
          grossAreaSqft: "200.00",
          priceAdjustmentPkr: "0.00",
        },
      ],
    ];

    const updatedSales: Array<Record<string, unknown>> = [];
    const auditEntries: Array<Record<string, unknown>> = [];

    const tx = {
      select: () => tx,
      from: () => tx,
      where: () => tx,
      for: async () => selectQueue.shift() ?? [],
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: () => {
            if (table === sales) {
              updatedSales.push(values);
              return Promise.resolve(undefined);
            }
            return Object.assign(Promise.resolve(undefined), {
              returning: async () => [{ id: UNIT_A, status: "AVAILABLE", version: 4 }],
            });
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: (values: Record<string, unknown>) => {
          if (table === auditLog) auditEntries.push(values);
          if (table === buybacks) {
            return { returning: async () => [{ id: BUYBACK_ID, ...values }] };
          }
          if (table === unitStatusHistory) {
            return Promise.resolve(undefined);
          }
          return Promise.resolve(undefined);
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const result = await buybackSale({
      unitId: UNIT_A,
      bookingId: BOOKING_ID,
      buybackAmountPkr: "4800000.00",
      method: "BANK_TRANSFER",
      reason: "Mutual settlement",
    });

    expect(result.id).toBe(BUYBACK_ID);
    expect(updatedSales).toContainEqual({ status: "BOUGHT_BACK" });
    expect(
      auditEntries.some((a) => a.entity === "buyback" && a.action === "BUYBACK"),
    ).toBe(true);
  });

  it("returnBooking records BOOKING_RETURN audit entry inside the transaction", async () => {
    mockRole("ADMIN");
    const selectQueue: unknown[][] = [
      [
        {
          id: BOOKING_ID,
          bookingNo: "SM-BK-2026-0001",
          unitId: UNIT_A,
          clientId: CLIENT_ID,
          paidTotal: "1000000.00",
          status: "ACTIVE",
        },
      ],
      [
        {
          id: UNIT_A,
          unitCode: "GF-S1",
          status: "BOOKED",
          version: 2,
          isSellable: true,
        },
      ],
      [], // commissions lookup (none)
      // Inside changeUnitStatusInTx:
      [
        {
          id: UNIT_A,
          unitCode: "GF-S1",
          status: "BOOKED",
          version: 2,
          isSellable: true,
          soldPricePkr: null,
          soldAt: null,
          soldBy: null,
          bookingRef: "SM-BK-2026-0001",
          ratePerSqftPkr: "25000.00",
          netAreaSqft: "200.00",
          grossAreaSqft: "200.00",
          priceAdjustmentPkr: "0.00",
        },
      ],
    ];
    const auditEntries: Array<Record<string, unknown>> = [];

    const tx = {
      select: () => tx,
      from: () => tx,
      where: () => tx,
      for: async () => selectQueue.shift() ?? [],
      update: (table: unknown) => ({
        set: () => ({
          where: () => {
            if (table === bookings || table === installments) {
              return Promise.resolve(undefined);
            }
            return Object.assign(Promise.resolve(undefined), {
              returning: async () => [{ id: UNIT_A, status: "AVAILABLE", version: 3 }],
            });
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: (values: Record<string, unknown>) => {
          if (table === auditLog) auditEntries.push(values);
          if (table === refunds) {
            return { returning: async () => [{ id: REFUND_ID, ...values }] };
          }
          return Promise.resolve(undefined);
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    const res = await returnBooking({
      bookingId: BOOKING_ID,
      deductionType: "AMOUNT",
      deductionValue: "50000.00",
      method: "BANK_TRANSFER",
      reason: "Buyer withdrew",
    });

    expect(res.id).toBe(REFUND_ID);
    expect(
      auditEntries.some((a) => a.entity === "booking" && a.action === "BOOKING_RETURN"),
    ).toBe(true);
  });

  it("archiveUnit rejects non-AVAILABLE units (RESERVED, BOOKED, SOLD) and allows AVAILABLE", async () => {
    mockRole("ADMIN");

    for (const status of ["RESERVED", "BOOKED", "SOLD"] as const) {
      const tx = {
        select: () => tx,
        from: () => tx,
        where: () => tx,
        for: async () => [{ id: UNIT_A, status, version: 1 }],
      };
      vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

      await expect(archiveUnit({ id: UNIT_A, version: 1 })).rejects.toThrow(
        ValidationError,
      );
    }

    const auditEntries: Array<Record<string, unknown>> = [];
    const txAvailable = {
      select: () => txAvailable,
      from: () => txAvailable,
      where: () => txAvailable,
      for: async () => [{ id: UNIT_A, status: "AVAILABLE", version: 1 }],
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [
              { id: UNIT_A, status: "AVAILABLE", version: 2, archivedAt: new Date() },
            ],
          }),
        }),
      }),
      insert: (table: unknown) => ({
        values: async (values: Record<string, unknown>) => {
          if (table === auditLog) auditEntries.push(values);
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(txAvailable as never));

    const archived = await archiveUnit({ id: UNIT_A, version: 1 });
    expect(archived.id).toBe(UNIT_A);
    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0]?.action).toBe("DELETE");
  });

  it("archiveUnitAction returns accurate status-specific error messages for non-AVAILABLE units", async () => {
    mockRole("ADMIN");

    const cases = [
      {
        status: "RESERVED" as const,
        expected: "Cannot archive a reserved unit. Cancel the active reservation first.",
      },
      {
        status: "BOOKED" as const,
        expected: "Cannot archive a booked unit. Return the active booking first.",
      },
      {
        status: "SOLD" as const,
        expected: "Cannot archive a sold unit. Process a buyback first.",
      },
    ];

    for (const { status, expected } of cases) {
      const tx = {
        select: () => tx,
        from: () => tx,
        where: () => tx,
        for: async () => [{ id: UNIT_A, status, version: 1 }],
      };
      vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

      const result = await archiveUnitAction({ id: UNIT_A, version: 1 });
      expect(result).toEqual({ ok: false, error: expected });
    }
  });

  it("rollbackLatestBatch blocks rollback when units have linked sales/bookings/reservations", async () => {
    mockRole("ADMIN");

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === importBatches) {
            return {
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    for: async () => [
                      {
                        id: BATCH_ID,
                        originalFilePath: "import.xlsx",
                        rawRows: [
                          {
                            unitId: UNIT_A,
                            unitCode: "GF-S1",
                            action: "CREATE",
                            before: null,
                            after: { id: UNIT_A, version: 1, status: "AVAILABLE" },
                          },
                        ],
                      },
                    ],
                  }),
                }),
              }),
            };
          }
          return {
            where: () => ({
              limit: async () => (table === bookings ? [{ unitId: UNIT_A }] : []),
            }),
          };
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(rollbackLatestBatch()).rejects.toThrow(ConflictError);
  });

  it("rollbackLatestBatch blocks rollback when a unit was modified post-import (version mismatch)", async () => {
    mockRole("ADMIN");

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === importBatches) {
            return {
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    for: async () => [
                      {
                        id: BATCH_ID,
                        originalFilePath: "import.xlsx",
                        rawRows: [
                          {
                            unitId: UNIT_A,
                            unitCode: "GF-S1",
                            action: "CREATE",
                            before: null,
                            after: { id: UNIT_A, version: 1, status: "AVAILABLE" },
                          },
                        ],
                      },
                    ],
                  }),
                }),
              }),
            };
          }
          if (table === bookings || table === sales || table === reservations) {
            return { where: () => ({ limit: async () => [] }) };
          }
          if (table === units) {
            return {
              where: () => ({
                for: async () => [
                  { id: UNIT_A, unitCode: "GF-S1", version: 2, status: "AVAILABLE" },
                ],
              }),
            };
          }
          return { where: () => ({ limit: async () => [] }) };
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(rollbackLatestBatch()).rejects.toThrow("modified after import");
  });

  it("rollbackLatestBatch blocks INVENTORY_MANAGER from rolling back a SOLD unit without units.reverse_sale", async () => {
    mockRole("INVENTORY_MANAGER");

    const tx = {
      select: () => ({
        from: (table: unknown) => {
          if (table === importBatches) {
            return {
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    for: async () => [
                      {
                        id: BATCH_ID,
                        originalFilePath: "import.xlsx",
                        rawRows: [
                          {
                            unitId: UNIT_A,
                            unitCode: "GF-S1",
                            action: "CREATE",
                            before: null,
                            after: { id: UNIT_A, version: 1, status: "SOLD" },
                          },
                        ],
                      },
                    ],
                  }),
                }),
              }),
            };
          }
          if (table === bookings || table === sales || table === reservations) {
            return { where: () => ({ limit: async () => [] }) };
          }
          if (table === units) {
            return {
              where: () => ({
                for: async () => [
                  { id: UNIT_A, unitCode: "GF-S1", version: 1, status: "SOLD" },
                ],
              }),
            };
          }
          return { where: () => ({ limit: async () => [] }) };
        },
      }),
    };
    vi.mocked(db.transaction).mockImplementation(async (fn) => fn(tx as never));

    await expect(rollbackLatestBatch()).rejects.toThrow(ForbiddenError);
  });
});
