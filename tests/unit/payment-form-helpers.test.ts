import { describe, expect, it } from "vitest";
import { allocatePayment } from "@/features/sales/calculator";
import {
  computeCategoryDueInfo,
  computePrincipalForPreview,
  mapInstallmentTypeToPaymentCategory,
  shouldShowBankFields,
  type PaymentFormScheduleRow,
} from "@/features/installments/payment-form-helpers";

const sampleSchedule: PaymentFormScheduleRow[] = [
  {
    id: "inst-1",
    seq: 1,
    type: "REGULAR",
    label: "Installment #1",
    dueDate: new Date("2026-01-01T00:00:00Z"),
    amount: "1000000.00",
    paidAmount: "0.00",
    status: "OVERDUE",
  },
  {
    id: "inst-2",
    seq: 2,
    type: "BALLOON",
    label: "Balloon #1",
    dueDate: new Date("2026-08-01T00:00:00Z"),
    amount: "500000.00",
    paidAmount: "200000.00",
    status: "PARTIAL",
  },
  {
    id: "inst-3",
    seq: 3,
    type: "POSSESSION",
    label: "Possession",
    dueDate: new Date("2026-10-01T00:00:00Z"),
    amount: "750000.00",
    paidAmount: "0.00",
    status: "PENDING",
  },
  {
    id: "inst-4",
    seq: 4,
    type: "POST_POSSESSION",
    label: "Post-Possession #1",
    dueDate: new Date("2027-01-01T00:00:00Z"),
    amount: "400000.00",
    paidAmount: "100000.00",
    status: "PARTIAL",
  },
  {
    id: "inst-5",
    seq: 5,
    type: "POST_POSSESSION",
    label: "Post-Possession #2",
    dueDate: new Date("2027-02-01T00:00:00Z"),
    amount: "400000.00",
    paidAmount: "0.00",
    status: "PENDING",
  },
];

describe("Payment Form Helpers", () => {
  describe("mapInstallmentTypeToPaymentCategory", () => {
    it("maps each installment type to its matching payment category", () => {
      expect(mapInstallmentTypeToPaymentCategory("REGULAR")).toBe("INSTALLMENT");
      expect(mapInstallmentTypeToPaymentCategory("BALLOON")).toBe("BALLOON");
      expect(mapInstallmentTypeToPaymentCategory("POSSESSION")).toBe("POSSESSION");
      expect(mapInstallmentTypeToPaymentCategory("POST_POSSESSION")).toBe(
        "POST_POSSESSION",
      );
      expect(mapInstallmentTypeToPaymentCategory(null)).toBe("INSTALLMENT");
      expect(mapInstallmentTypeToPaymentCategory(undefined)).toBe("INSTALLMENT");
    });
  });

  describe("shouldShowBankFields", () => {
    it("hides cheque/ref and bank fields for CASH and shows them for non-cash methods", () => {
      expect(shouldShowBankFields("CASH")).toBe(false);
      expect(shouldShowBankFields("CHEQUE")).toBe(true);
      expect(shouldShowBankFields("BANK_TRANSFER")).toBe(true);
      expect(shouldShowBankFields("PAY_ORDER")).toBe(true);
    });
  });

  describe("computeCategoryDueInfo", () => {
    it("computes applicable surcharge due when overdue beyond 30-day grace", () => {
      // 2026-01-01 to 2026-02-10 = 40 days overdue -> 10 chargeable days
      // 1,000,000 * 0.05% * 10 = 5,000.00
      const info = computeCategoryDueInfo({
        category: "SURCHARGE",
        schedule: sampleSchedule,
        downPayment: "500000.00",
        paidTotal: "500000.00",
        surchargeExempt: false,
        asOfDate: new Date("2026-02-10T00:00:00Z"),
      });

      expect(info).not.toBeNull();
      expect(info?.duePkr).toBe("5000.00");
      expect(info?.canAutoFill).toBe(true);
      expect(info?.detail).toContain("1 overdue installment");
    });

    it("reports zero surcharge when within grace period or exempt", () => {
      const withinGrace = computeCategoryDueInfo({
        category: "SURCHARGE",
        schedule: sampleSchedule,
        downPayment: "500000.00",
        paidTotal: "500000.00",
        surchargeExempt: false,
        asOfDate: new Date("2026-01-20T00:00:00Z"),
      });
      expect(withinGrace?.duePkr).toBe("0.00");
      expect(withinGrace?.canAutoFill).toBe(false);

      const exempt = computeCategoryDueInfo({
        category: "SURCHARGE",
        schedule: sampleSchedule,
        downPayment: "500000.00",
        paidTotal: "500000.00",
        surchargeExempt: true,
        asOfDate: new Date("2026-03-01T00:00:00Z"),
      });
      expect(exempt?.duePkr).toBe("0.00");
      expect(exempt?.canAutoFill).toBe(false);
      expect(exempt?.emptyMessage).toContain("exempt");
    });

    it("computes remaining Post-Possession, Balloon, and Possession balances", () => {
      const postPossession = computeCategoryDueInfo({
        category: "POST_POSSESSION",
        schedule: sampleSchedule,
        downPayment: "500000.00",
        paidTotal: "500000.00",
      });
      expect(postPossession?.duePkr).toBe("700000.00"); // 300k + 400k
      expect(postPossession?.canAutoFill).toBe(true);

      const balloon = computeCategoryDueInfo({
        category: "BALLOON",
        schedule: sampleSchedule,
        downPayment: "500000.00",
        paidTotal: "500000.00",
      });
      expect(balloon?.duePkr).toBe("300000.00");
      expect(balloon?.canAutoFill).toBe(true);

      const possession = computeCategoryDueInfo({
        category: "POSSESSION",
        schedule: sampleSchedule,
        downPayment: "500000.00",
        paidTotal: "500000.00",
      });
      expect(possession?.duePkr).toBe("750000.00");
      expect(possession?.canAutoFill).toBe(true);
    });

    it("returns null for generic INSTALLMENT category", () => {
      const info = computeCategoryDueInfo({
        category: "INSTALLMENT",
        schedule: sampleSchedule,
        downPayment: "500000.00",
        paidTotal: "500000.00",
      });
      expect(info).toBeNull();
    });
  });

  describe("computePrincipalForPreview", () => {
    it("returns null for SURCHARGE-only payments so they never preview installment allocation", () => {
      expect(computePrincipalForPreview("SURCHARGE", "5000", "")).toBeNull();
      expect(computePrincipalForPreview("SURCHARGE", "50000", "0")).toBeNull();
    });

    it("subtracts included surcharge from principal for installment payments", () => {
      expect(computePrincipalForPreview("INSTALLMENT", "105000", "5000")).toBe(
        "100000.00",
      );
      expect(computePrincipalForPreview("POST_POSSESSION", "300000", "")).toBe(
        "300000.00",
      );
      expect(computePrincipalForPreview("INSTALLMENT", "5000", "5000")).toBeNull();
    });
  });

  describe("allocatePayment with pending Down Payment", () => {
    it("allocates payment to pending Down Payment first without touching installments", () => {
      const res = allocatePayment({
        paymentAmountPkr: "500000.00",
        currentPaidTotalPkr: "100000.00",
        netPricePkr: "3000000.00",
        downPaymentPkr: "600000.00",
        installments: [
          {
            id: "inst-1",
            seq: 1,
            dueDate: new Date("2027-01-01T00:00:00Z"),
            amount: "500000.00",
            paidAmount: "0.00",
            status: "PENDING",
          },
        ],
      });

      expect(res.downPaymentAllocatedPkr).toBe("500000.00");
      expect(res.downPaymentStatus).toBe("PAID");
      expect(res.allocations).toHaveLength(0);
    });

    it("spills only excess above remaining Down Payment into installments", () => {
      const res = allocatePayment({
        paymentAmountPkr: "700000.00",
        currentPaidTotalPkr: "100000.00",
        netPricePkr: "3000000.00",
        downPaymentPkr: "600000.00",
        installments: [
          {
            id: "inst-1",
            seq: 1,
            dueDate: new Date("2027-01-01T00:00:00Z"),
            amount: "500000.00",
            paidAmount: "0.00",
            status: "PENDING",
          },
        ],
      });

      expect(res.downPaymentAllocatedPkr).toBe("500000.00");
      expect(res.downPaymentStatus).toBe("PAID");
      expect(res.allocations).toHaveLength(1);
      expect(res.allocations[0]?.allocatedPkr).toBe("200000.00");
      expect(res.allocations[0]?.newStatus).toBe("PARTIAL");
    });
  });
});
