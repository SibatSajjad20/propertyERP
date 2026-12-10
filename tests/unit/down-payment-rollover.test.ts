import { describe, expect, it } from "vitest";
import {
  computeDownPaymentRollover,
  type RolloverInstallmentInput,
} from "@/features/sales/down-payment-rollover";
import { parseDecimal } from "@/lib/money";

// 8 Cr unit: 2 Cr DP + 10 regular installments of 50 Lac (5 Cr) + 1 Cr Possession = 8 Cr
const sampleInstallments: RolloverInstallmentInput[] = [
  ...Array.from({ length: 10 }, (_, idx) => ({
    id: `inst-${idx + 1}`,
    seq: idx + 1,
    type: "REGULAR" as const,
    label: `Installment #${idx + 1}`,
    dueDate: new Date(2027, idx, 1),
    amount: "5000000.00",
    paidAmount: "0.00",
    status: "PENDING" as const,
  })),
  {
    id: "poss-1",
    seq: 11,
    type: "POSSESSION",
    label: "Possession",
    dueDate: new Date(2027, 11, 1),
    amount: "10000000.00",
    paidAmount: "0.00",
    status: "PENDING",
  },
];

describe("computeDownPaymentRollover", () => {
  it("spreads 10 Lac shortfall evenly across 10 regular installments (Rs 1 Lac each) with exact invariant", () => {
    const res = computeDownPaymentRollover({
      netPricePkr: "80000000.00",
      currentDownPaymentPkr: "20000000.00",
      paidTotalPkr: "19000000.00",
      strategy: "SPREAD_EVENLY",
      installments: sampleInstallments,
    });

    expect(res.invariantValid).toBe(true);
    expect(res.newDownPaymentPkr).toBe("19000000.00");
    expect(res.rolledShortfallPkr).toBe("1000000.00");
    expect(res.updatedInstallments).toHaveLength(10);
    expect(res.updatedInstallments[0]!.newAmountPkr).toBe("5100000.00");
    expect(res.updatedInstallments[9]!.newAmountPkr).toBe("5100000.00");
    expect(res.newInstallment).toBeNull();
  });

  it("handles non-divisible shortfalls with Rs 100 rounding and exact paisa remainder on last installment", () => {
    const threeInsts: RolloverInstallmentInput[] = [
      {
        id: "i1",
        seq: 1,
        type: "REGULAR",
        dueDate: new Date(2027, 0, 1),
        amount: "20000000.00",
        paidAmount: "0.00",
        status: "PENDING",
      },
      {
        id: "i2",
        seq: 2,
        type: "REGULAR",
        dueDate: new Date(2027, 1, 1),
        amount: "20000000.00",
        paidAmount: "0.00",
        status: "PENDING",
      },
      {
        id: "i3",
        seq: 3,
        type: "REGULAR",
        dueDate: new Date(2027, 2, 1),
        amount: "20000000.00",
        paidAmount: "0.00",
        status: "PENDING",
      },
    ];

    const res = computeDownPaymentRollover({
      netPricePkr: "80000000.00",
      currentDownPaymentPkr: "20000000.00",
      paidTotalPkr: "19000000.00",
      strategy: "SPREAD_EVENLY",
      installments: threeInsts,
    });

    expect(res.invariantValid).toBe(true);
    const totalDelta = res.updatedInstallments.reduce(
      (acc, u) => acc + parseDecimal(u.deltaPkr),
      0n,
    );
    expect(totalDelta).toBe(parseDecimal("1000000.00"));
    expect(res.updatedInstallments[0]!.deltaPkr).toBe("333300.00");
    expect(res.updatedInstallments[1]!.deltaPkr).toBe("333300.00");
    expect(res.updatedInstallments[2]!.deltaPkr).toBe("333400.00");
  });

  it("creates a dedicated adjustment installment preserving invariant", () => {
    const res = computeDownPaymentRollover({
      netPricePkr: "80000000.00",
      currentDownPaymentPkr: "20000000.00",
      paidTotalPkr: "19000000.00",
      strategy: "DEDICATED_INSTALLMENT",
      dedicatedDueDate: "2027-01-31",
      installments: sampleInstallments,
    });

    expect(res.invariantValid).toBe(true);
    expect(res.updatedInstallments).toHaveLength(0);
    expect(res.newInstallment).not.toBeNull();
    expect(res.newInstallment!.amountPkr).toBe("1000000.00");
    expect(res.newInstallment!.label).toBe("Down Payment Balance Adjustment");
  });

  it("adds shortfall to Possession milestone preserving invariant", () => {
    const res = computeDownPaymentRollover({
      netPricePkr: "80000000.00",
      currentDownPaymentPkr: "20000000.00",
      paidTotalPkr: "19000000.00",
      strategy: "ADD_TO_POSSESSION",
      installments: sampleInstallments,
    });

    expect(res.invariantValid).toBe(true);
    expect(res.updatedInstallments).toHaveLength(1);
    expect(res.updatedInstallments[0]!.id).toBe("poss-1");
    expect(res.updatedInstallments[0]!.newAmountPkr).toBe("11000000.00");
  });

  it("rejects when down payment is already fully paid", () => {
    expect(() =>
      computeDownPaymentRollover({
        netPricePkr: "80000000.00",
        currentDownPaymentPkr: "20000000.00",
        paidTotalPkr: "20000000.00",
        strategy: "SPREAD_EVENLY",
        installments: sampleInstallments,
      }),
    ).toThrow(/no shortfall/i);
  });
});
