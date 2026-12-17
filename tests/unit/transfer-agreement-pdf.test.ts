import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  TransferAgreementPdf,
  type TransferAgreementParty,
} from "@/features/transfers/pdf/transfer-agreement-document";

function party(overrides: Partial<TransferAgreementParty> = {}): TransferAgreementParty {
  return {
    title: "Mr",
    fullName: "Sibat Sajjad",
    relationPrefix: "S/O",
    relationName: "Sajjad Ahmed",
    cnic: "34603-6073850-3",
    address: "Phase 8 Bahria Town, RWP",
    hasAttorney: false,
    attorneyName: null,
    attorneyRelationPrefix: null,
    attorneyRelationName: null,
    attorneyCnic: null,
    attorneyAddress: null,
    ...overrides,
  };
}

function pageCount(buffer: Buffer) {
  const text = buffer.toString("latin1");
  return text.match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
}

describe("transfer agreement pdf", () => {
  it("keeps witness CNIC lines on the second page", async () => {
    const buffer = await renderToBuffer(
      TransferAgreementPdf({
        transferNo: "SM-TRF-2026-0001",
        agreementNo: "SM-TRFAGR-2026-0001",
        agreementDate: new Date(2026, 11, 17),
        unitCode: "GF-S10",
        floorName: "Ground",
        categoryName: "Shop",
        originalAgreementNo: null,
        originalAgreementDate: new Date(2026, 10, 26),
        listPricePkr: "68185000.00",
        netPricePkr: "68185000.00",
        paidTotalPkr: "68185000.00",
        balancePkr: "0.00",
        feeAmountPkr: "150000.00",
        assignors: [party()],
        assignee: party({
          fullName: "Sajjad Ahmed",
          cnic: "34603-6073850-2",
        }),
        witness1Name: null,
        witness2Name: null,
      }),
    );

    expect(pageCount(buffer)).toBe(2);
  });

  it("stays on two pages when parties sign through attorneys", async () => {
    const attorney = {
      hasAttorney: true,
      attorneyName: "Afnan Khan",
      attorneyRelationPrefix: "S/O",
      attorneyRelationName: "Khan",
      attorneyCnic: "37405-1234567-1",
      attorneyAddress: "Satellite Town, Rawalpindi",
    };
    const buffer = await renderToBuffer(
      TransferAgreementPdf({
        transferNo: "SM-TRF-2026-0002",
        agreementNo: "SM-TRFAGR-2026-0002",
        agreementDate: new Date(2026, 11, 17),
        unitCode: "GF-S10",
        floorName: "Ground",
        categoryName: "Shop",
        originalAgreementNo: "SM-AGR-2026-0010",
        originalAgreementDate: new Date(2026, 10, 26),
        listPricePkr: "68185000.00",
        netPricePkr: "68185000.00",
        paidTotalPkr: "20000000.00",
        balancePkr: "48185000.00",
        feeAmountPkr: "150000.00",
        assignors: [
          party(attorney),
          party({ ...attorney, fullName: "Second Assignor", cnic: "34603-6073850-9" }),
        ],
        assignee: party({
          fullName: "Sajjad Ahmed",
          cnic: "34603-6073850-2",
          ...attorney,
        }),
        witness1Name: "Witness One",
        witness2Name: "Witness Two",
      }),
    );

    expect(pageCount(buffer)).toBe(2);
  });
});
