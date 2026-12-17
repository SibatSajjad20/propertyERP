import { describe, expect, it } from "vitest";
import { recalculateInstallmentAllocations } from "@/features/installments/calculator";
import { computePrincipalForPreview } from "@/features/installments/payment-form-helpers";
import { createTransferRequestSchema } from "@/features/transfers/schema";
import { OPEN_TRANSFER_STATUSES } from "@/features/transfers/constants";
import { can } from "@/lib/permissions";

describe("unit transfer fee allocation", () => {
  it("does not apply TRANSFER_FEE payments to installments or paid total", () => {
    const result = recalculateInstallmentAllocations({
      booking: {
        id: "bkg-1",
        netPrice: "500000.00",
        downPayment: "100000.00",
      },
      installments: [
        {
          id: "inst-1",
          seq: 1,
          dueDate: new Date("2026-05-01"),
          amount: "400000.00",
        },
      ],
      payments: [
        {
          id: "p-0",
          receiptNo: "REC-001",
          amount: "100000.00",
          category: "DOWN_PAYMENT",
          isVoided: false,
          paidAt: new Date("2026-04-01"),
        },
        {
          id: "p-fee",
          receiptNo: "REC-FEE",
          amount: "150000.00",
          category: "TRANSFER_FEE",
          isVoided: false,
          paidAt: new Date("2026-04-02"),
        },
      ],
      asOfDate: new Date("2026-05-15"),
    });

    expect(result.paidTotalPkr).toBe("100000.00");
    expect(result.installments[0]?.paidAmount).toBe("0.00");
    expect(computePrincipalForPreview("TRANSFER_FEE", "150000", "")).toBeNull();
  });
});

describe("createTransferRequestSchema", () => {
  const fromId = "11111111-1111-4111-8111-111111111111";
  const unitId = "22222222-2222-4222-8222-222222222222";
  const toId = "33333333-3333-4333-8333-333333333333";
  const baseAssignor = {
    clientId: fromId,
    hasAttorney: false,
    attorney: null,
  };

  it("requires payment proof when the fee is above zero", () => {
    const parsed = createTransferRequestSchema.safeParse({
      fromClientId: fromId,
      unitId,
      assignors: [baseAssignor],
      existingToClientId: toId,
      feeAmountPkr: "150000",
      feeMethod: "CASH",
    });
    expect(parsed.success).toBe(false);
  });

  it("requires a waiver reason when the fee is zero", () => {
    const parsed = createTransferRequestSchema.safeParse({
      fromClientId: fromId,
      unitId,
      assignors: [baseAssignor],
      existingToClientId: toId,
      feeAmountPkr: "0",
      feeMethod: "CASH",
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts a proof-backed default fee and an existing buyer", () => {
    const parsed = createTransferRequestSchema.safeParse({
      fromClientId: fromId,
      unitId,
      assignors: [baseAssignor],
      existingToClientId: toId,
      feeAmountPkr: "150000",
      feeMethod: "CASH",
      feeProofPath: "payment-proofs/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf",
      feeProofMimeType: "application/pdf",
    });
    if (!parsed.success) {
      throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
    }
    expect(parsed.data.feeAmountPkr).toBe("150000");
  });
});

describe("transfer permissions", () => {
  it("lets staff start a transfer and keeps approval on admin", () => {
    expect(can("SALES", "transfers.create")).toBe(true);
    expect(can("INVENTORY_MANAGER", "transfers.create")).toBe(true);
    expect(can("SALES", "transfers.approve")).toBe(false);
    expect(can("ADMIN", "transfers.approve")).toBe(true);
    expect(OPEN_TRANSFER_STATUSES).toContain("PENDING_APPROVAL");
    expect(OPEN_TRANSFER_STATUSES).toContain("SIGNED_UPLOADED");
  });
});
