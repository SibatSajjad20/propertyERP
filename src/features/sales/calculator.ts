import { formatDecimal, parseDecimal } from "@/lib/money";
import type { DiscountType, InstallmentType, PaymentPlan } from "@/db/schema/enums";

export const MAX_SALES_DISCOUNT_PERCENT = 10;
export const DEFAULT_DOWN_PAYMENT_PERCENT = "25";
export const DEFAULT_POSSESSION_PERCENT = "15";
export const DEFAULT_BALLOON_PERCENT = "10";
export const DEFAULT_POST_POSSESSION_PERCENT = "10";

export const balloonTypes = ["PERCENT", "REMAINING_PERCENT", "AMOUNT"] as const;
export type BalloonType = (typeof balloonTypes)[number];

export const optionalMilestoneModes = ["NONE", "BALLOON", "POST_POSSESSION"] as const;
export type OptionalMilestoneMode = (typeof optionalMilestoneModes)[number];

export const installmentRoundingModes = ["NEAREST_100", "EXACT"] as const;
export type InstallmentRoundingMode = (typeof installmentRoundingModes)[number];

const HUNDRED_RUPEES_PAISA = 10_000n; // Rs 100 in paisa
const ONE_RUPEE_PAISA = 100n; // Rs 1 in paisa

export interface CalculatedCommission {
  commissionAmountPkr: string;
  effectivePercent: number;
}

/**
 * Calculates middleman commission against the booking's net price.
 * Strictly internal to the ERP — never deducted from or exposed to the client.
 */
export function calculateCommission(
  netPricePkr: string,
  commissionType: DiscountType | null | undefined,
  commissionValue: string | null | undefined,
): CalculatedCommission {
  const resolved = resolveChargeAmount(netPricePkr, commissionType, commissionValue);
  return {
    commissionAmountPkr: resolved.amountPkr,
    effectivePercent: resolved.effectivePercent,
  };
}

export interface CalculatedDiscount {
  discountAmountPkr: string;
  effectivePercent: number;
  netPricePkr: string;
  requiresAdmin: boolean;
}

export function resolveChargeAmount(
  basePricePkr: string,
  type: DiscountType | null | undefined,
  value: string | null | undefined,
): { amountPkr: string; effectivePercent: number } {
  const basePaisa = parseDecimal(basePricePkr || "0");
  if (basePaisa <= 0n || !value || value.trim() === "") {
    return { amountPkr: "0.00", effectivePercent: 0 };
  }

  const valPaisa = parseDecimal(value);
  if (valPaisa <= 0n) {
    return { amountPkr: "0.00", effectivePercent: 0 };
  }

  if (type === "PERCENT") {
    const amountPaisa = (basePaisa * valPaisa + 5000n) / 10_000n;
    return {
      amountPkr: formatDecimal(amountPaisa),
      effectivePercent: Math.round((Number(valPaisa) / 100) * 100) / 100,
    };
  }

  const effectivePercent =
    basePaisa > 0n ? Number((valPaisa * 10_000n) / basePaisa) / 100 : 0;
  return {
    amountPkr: formatDecimal(valPaisa),
    effectivePercent: Math.round(effectivePercent * 100) / 100,
  };
}

export function calculateDiscount(
  listPricePkr: string,
  discountType: "AMOUNT" | "PERCENT" | null | undefined,
  discountValue: string | null | undefined,
): CalculatedDiscount {
  const listPaisa = parseDecimal(listPricePkr);
  if (listPaisa <= 0n || !discountType || !discountValue || discountValue.trim() === "") {
    return {
      discountAmountPkr: "0.00",
      effectivePercent: 0,
      netPricePkr: formatDecimal(listPaisa),
      requiresAdmin: false,
    };
  }

  const valPaisa = parseDecimal(discountValue);
  let discountPaisa = 0n;
  let effectivePercent = 0;

  if (discountType === "PERCENT") {
    discountPaisa = (listPaisa * valPaisa + 5000n) / 10_000n;
    if (discountPaisa > listPaisa) {
      discountPaisa = listPaisa;
    }
    effectivePercent = Number(valPaisa) / 100;
  } else {
    discountPaisa = valPaisa > listPaisa ? listPaisa : valPaisa;
    effectivePercent =
      listPaisa > 0n ? Number((discountPaisa * 10_000n) / listPaisa) / 100 : 0;
  }

  const netPaisa = listPaisa - discountPaisa;
  const requiresAdmin = effectivePercent > MAX_SALES_DISCOUNT_PERCENT;

  return {
    discountAmountPkr: formatDecimal(discountPaisa),
    effectivePercent: Math.round(effectivePercent * 100) / 100,
    netPricePkr: formatDecimal(netPaisa),
    requiresAdmin,
  };
}

export interface InstallmentDraft {
  seq: number;
  type: InstallmentType;
  label: string;
  dueDate: Date;
  amountPkr: string;
}

export interface PaymentSchedule {
  listPricePkr: string;
  discountAmountPkr: string;
  netPricePkr: string;
  downPaymentPkr: string;
  downPaymentPercent: number;
  tokenAdjustedPkr: string;
  payableDownPaymentNowPkr: string;
  possessionAmountPkr: string;
  possessionPercent: number;
  possessionDueDate: Date;
  postPossessionAmountPkr: string;
  postPossessionPercent: number;
  postPossessionDueDate: Date | null;
  balloonAmountPerYearPkr: string;
  balloonPercentPerYear: number;
  balloonPercent: number;
  balloonRemainingPercent: number;
  balloonCount: number;
  balloonTotalAmountPkr: string;
  totalInstallmentsPkr: string;
  installmentCount: number;
  installmentRounding: InstallmentRoundingMode;
  paidPercent: number;
  remainingBalancePkr: string;
  isValid: boolean;
  validationError: string | null;
  installments: InstallmentDraft[];
}

function addMonths(baseDate: Date, monthsToAdd: number): Date {
  const d = new Date(baseDate.getTime());
  const targetMonth = d.getMonth() + monthsToAdd;
  d.setMonth(targetMonth);
  return d;
}

export function planIntervalMonths(plan: PaymentPlan): number {
  switch (plan) {
    case "MONTHLY":
      return 1;
    case "QUARTERLY":
      return 3;
    case "SEMI_ANNUAL":
      return 6;
    default:
      return 1;
  }
}

/**
 * Generates an installment payment schedule with:
 * - Down Payment (% of net price or fixed PKR) with optional Token adjustment
 * - Possession Payment (% of net price or fixed PKR, added as possession milestone)
 * - Optional 3rd milestone (mutually exclusive in UI):
 *   - Annual Balloon Payments (% of net price [default], % of remaining balance after down payment & possession, or fixed PKR total — divided across full 12-month years)
 *   - Post-Possession Payment (% of net price or fixed PKR, scheduled as a single milestone on a custom due date after possession)
 * - Regular Installments (rounded to nearest Rs 100 by default, or exact whole rupee when `installmentRounding: "EXACT"`, with exact paisa remainder on last regular installment)
 *
 * Guarantees exact paisa invariant:
 *   downPayment + sum(REGULAR) + sum(BALLOON) + POSSESSION + POST_POSSESSION === netPrice
 */
export function generateSchedule(params: {
  listPricePkr: string;
  discountType?: "AMOUNT" | "PERCENT" | null;
  discountValue?: string | null;
  downPaymentType?: DiscountType | null;
  downPaymentValue?: string | null;
  downPaymentPkr?: string;
  possessionType?: DiscountType | null;
  possessionValue?: string | null;
  possessionAmountPkr?: string | null;
  postPossessionType?: DiscountType | null;
  postPossessionValue?: string | null;
  postPossessionDueDate?: Date | string | null;
  balloonType?: BalloonType | null;
  balloonValue?: string | null;
  tokenAdjustedPkr?: string | null;
  plan: PaymentPlan;
  installmentCount: number;
  installmentRounding?: InstallmentRoundingMode;
  startDate: Date;
}): PaymentSchedule {
  const { netPricePkr, discountAmountPkr } = calculateDiscount(
    params.listPricePkr,
    params.discountType,
    params.discountValue,
  );

  const netPaisa = parseDecimal(netPricePkr);

  // Down payment (% or fixed PKR)
  const downResolved =
    params.downPaymentType && params.downPaymentValue !== undefined
      ? resolveChargeAmount(netPricePkr, params.downPaymentType, params.downPaymentValue)
      : resolveChargeAmount(netPricePkr, "AMOUNT", params.downPaymentPkr || "0");
  const downPaisa = parseDecimal(downResolved.amountPkr);

  // Token adjustment deducted from down payment payable now
  const rawTokenPaisa = parseDecimal(params.tokenAdjustedPkr || "0");
  const tokenAdjustedPaisa =
    rawTokenPaisa > 0n ? (rawTokenPaisa > netPaisa ? netPaisa : rawTokenPaisa) : 0n;
  const payableDownPaymentNowPaisa =
    downPaisa > tokenAdjustedPaisa ? downPaisa - tokenAdjustedPaisa : 0n;

  // Possession payment (% or fixed PKR)
  const possessionResolved =
    params.possessionType && params.possessionValue !== undefined
      ? resolveChargeAmount(netPricePkr, params.possessionType, params.possessionValue)
      : resolveChargeAmount(netPricePkr, "AMOUNT", params.possessionAmountPkr || "0");
  const possessionPaisa = parseDecimal(possessionResolved.amountPkr);

  const count = Math.max(1, params.installmentCount);
  const intervalMonths = planIntervalMonths(params.plan);
  const totalPlanMonths = count * intervalMonths;
  const possessionDueDate = addMonths(params.startDate, totalPlanMonths);

  // Post-possession payment (% of net price or fixed PKR, scheduled on custom due date)
  const postPossessionResolved =
    params.postPossessionType && params.postPossessionValue !== undefined
      ? resolveChargeAmount(
          netPricePkr,
          params.postPossessionType,
          params.postPossessionValue,
        )
      : { amountPkr: "0.00", effectivePercent: 0 };
  const postPossessionPaisa = parseDecimal(postPossessionResolved.amountPkr);

  let resolvedPostPossessionDueDate: Date | null = null;
  if (postPossessionPaisa > 0n) {
    if (
      params.postPossessionDueDate instanceof Date &&
      !isNaN(params.postPossessionDueDate.getTime())
    ) {
      resolvedPostPossessionDueDate = params.postPossessionDueDate;
    } else if (
      typeof params.postPossessionDueDate === "string" &&
      params.postPossessionDueDate.trim() !== ""
    ) {
      const parsedDate = new Date(params.postPossessionDueDate);
      resolvedPostPossessionDueDate = !isNaN(parsedDate.getTime())
        ? parsedDate
        : addMonths(possessionDueDate, 1);
    } else {
      resolvedPostPossessionDueDate = addMonths(possessionDueDate, 1);
    }
  }

  // Balance remaining after down payment and possession payment
  const initialDeductionsPaisa = downPaisa + possessionPaisa;
  const financedBalancePaisa =
    netPaisa > initialDeductionsPaisa ? netPaisa - initialDeductionsPaisa : 0n;

  // Total balloon allocation:
  // - PERCENT (default): percentage of total net price (consistent with down payment & possession)
  // - REMAINING_PERCENT: percentage of remaining balance after down payment & possession
  // - AMOUNT: fixed total PKR amount
  // Divided equally across full 12-month years in the plan.
  let balloonResolved: { amountPkr: string; effectivePercent: number } = {
    amountPkr: "0.00",
    effectivePercent: 0,
  };
  if (params.balloonType && params.balloonValue !== undefined) {
    if (params.balloonType === "REMAINING_PERCENT") {
      balloonResolved = resolveChargeAmount(
        formatDecimal(financedBalancePaisa),
        "PERCENT",
        params.balloonValue,
      );
    } else {
      balloonResolved = resolveChargeAmount(
        netPricePkr,
        params.balloonType,
        params.balloonValue,
      );
    }
  }
  const rawBalloonTotalPaisa = parseDecimal(balloonResolved.amountPkr);
  const rawBalloonCount = Math.floor(totalPlanMonths / 12);
  const balloonCount = rawBalloonTotalPaisa > 0n ? rawBalloonCount : 0;
  const balloonTotalPaisa = balloonCount > 0 ? rawBalloonTotalPaisa : 0n;
  const balloonPerYearPaisa =
    balloonCount > 0 ? balloonTotalPaisa / BigInt(balloonCount) : 0n;

  const computeEffectivePercent = (partPaisa: bigint, basePaisa: bigint): number => {
    if (partPaisa <= 0n || basePaisa <= 0n) return 0;
    const basisPoints = (partPaisa * 10_000n + basePaisa / 2n) / basePaisa;
    return Math.round(Number(basisPoints)) / 100;
  };

  const balloonPercent =
    balloonCount === 0
      ? 0
      : params.balloonType === "REMAINING_PERCENT"
        ? computeEffectivePercent(balloonTotalPaisa, netPaisa)
        : balloonResolved.effectivePercent;

  const balloonRemainingPercent =
    balloonCount === 0
      ? 0
      : params.balloonType === "REMAINING_PERCENT"
        ? balloonResolved.effectivePercent
        : computeEffectivePercent(balloonTotalPaisa, financedBalancePaisa);

  const fixedComponentsPaisa =
    downPaisa + possessionPaisa + balloonTotalPaisa + postPossessionPaisa;
  let isValid = true;
  let validationError: string | null = null;

  if (fixedComponentsPaisa > netPaisa) {
    isValid = false;
    validationError =
      "Down payment, possession, and optional milestone amounts exceed the net price.";
  }
  if (rawBalloonTotalPaisa > 0n && balloonCount === 0) {
    isValid = false;
    validationError = "Balloon payments require a plan of at least 12 months.";
  }

  const regularBalancePaisa = netPaisa - fixedComponentsPaisa;
  const rawEntries: Array<{
    type: InstallmentType;
    label: string;
    dueDate: Date;
    amountPaisa: bigint;
    sortOrder: number;
  }> = [];

  const installmentRounding: InstallmentRoundingMode =
    params.installmentRounding === "EXACT" ? "EXACT" : "NEAREST_100";
  const roundingStepPaisa =
    installmentRounding === "EXACT" ? ONE_RUPEE_PAISA : HUNDRED_RUPEES_PAISA;
  const roundingHalfStepPaisa = roundingStepPaisa / 2n;

  if (regularBalancePaisa > 0n) {
    const rawInst = regularBalancePaisa / BigInt(count);
    let roundedInst =
      ((rawInst + roundingHalfStepPaisa) / roundingStepPaisa) * roundingStepPaisa;
    if (roundedInst === 0n && regularBalancePaisa > 0n) {
      roundedInst =
        regularBalancePaisa < roundingStepPaisa ? regularBalancePaisa : roundingStepPaisa;
    }

    let allocatedTotal = 0n;
    for (let i = 1; i <= count; i++) {
      const dueDate = addMonths(params.startDate, (i - 1) * intervalMonths);
      let instAmount = roundedInst;

      if (i === count) {
        instAmount = regularBalancePaisa - allocatedTotal;
      } else {
        if (allocatedTotal + instAmount > regularBalancePaisa) {
          instAmount = regularBalancePaisa - allocatedTotal;
        }
        allocatedTotal += instAmount;
      }

      rawEntries.push({
        type: "REGULAR",
        label: `Installment #${i}`,
        dueDate,
        amountPaisa: instAmount,
        sortOrder: 0,
      });
    }
  } else if (balloonCount === 0 && possessionPaisa === 0n && postPossessionPaisa === 0n) {
    // Fully paid by down payment — preserve single 0.00 entry for backwards compatibility
    rawEntries.push({
      type: "REGULAR",
      label: "Installment #1",
      dueDate: new Date(params.startDate.getTime()),
      amountPaisa: 0n,
      sortOrder: 0,
    });
  }

  // Annual balloon schedule rows (Year 1 at month 12, Year 2 at month 24, ...)
  let allocatedBalloonPaisa = 0n;
  for (let year = 1; year <= balloonCount; year++) {
    const dueDate = addMonths(params.startDate, year * 12 - 1);
    const amountPaisa =
      year === balloonCount
        ? balloonTotalPaisa - allocatedBalloonPaisa
        : balloonPerYearPaisa;
    allocatedBalloonPaisa += amountPaisa;
    rawEntries.push({
      type: "BALLOON",
      label: `Year ${year} Balloon Payment`,
      dueDate,
      amountPaisa,
      sortOrder: 1,
    });
  }

  // Possession milestone row (if > 0 and caller is using full schedule mode)
  if (possessionPaisa > 0n && params.possessionType !== undefined) {
    rawEntries.push({
      type: "POSSESSION",
      label: "Possession Payment",
      dueDate: possessionDueDate,
      amountPaisa: possessionPaisa,
      sortOrder: 2,
    });
  }

  // Post-possession milestone row (single lump-sum milestone after possession)
  if (postPossessionPaisa > 0n && resolvedPostPossessionDueDate) {
    rawEntries.push({
      type: "POST_POSSESSION",
      label: "Post-Possession Payment",
      dueDate: resolvedPostPossessionDueDate,
      amountPaisa: postPossessionPaisa,
      sortOrder: 3,
    });
  }

  // Chronological sort (regular before balloon on same date, possession after, post-possession last)
  const milestoneGroup = (type: InstallmentType) => {
    if (type === "POST_POSSESSION") return 2;
    if (type === "POSSESSION") return 1;
    return 0;
  };
  rawEntries.sort((a, b) => {
    const groupDiff = milestoneGroup(a.type) - milestoneGroup(b.type);
    if (groupDiff !== 0) return groupDiff;
    const dt = a.dueDate.getTime() - b.dueDate.getTime();
    if (dt !== 0) return dt;
    return a.sortOrder - b.sortOrder;
  });

  const installments: InstallmentDraft[] = rawEntries.map((entry, idx) => ({
    seq: idx + 1,
    type: entry.type,
    label: entry.label,
    dueDate: entry.dueDate,
    amountPkr: formatDecimal(entry.amountPaisa),
  }));

  const paidPercent =
    netPaisa > 0n
      ? Math.min(100, Math.round(Number((downPaisa * 10_000n) / netPaisa) / 100))
      : 0;

  const remainingBalancePaisa = netPaisa - downPaisa;

  return {
    listPricePkr: params.listPricePkr,
    discountAmountPkr,
    netPricePkr,
    downPaymentPkr: formatDecimal(downPaisa),
    downPaymentPercent: downResolved.effectivePercent,
    tokenAdjustedPkr: formatDecimal(tokenAdjustedPaisa),
    payableDownPaymentNowPkr: formatDecimal(payableDownPaymentNowPaisa),
    possessionAmountPkr: formatDecimal(possessionPaisa),
    possessionPercent: possessionResolved.effectivePercent,
    possessionDueDate,
    postPossessionAmountPkr: formatDecimal(postPossessionPaisa),
    postPossessionPercent:
      postPossessionPaisa > 0n ? postPossessionResolved.effectivePercent : 0,
    postPossessionDueDate: resolvedPostPossessionDueDate,
    balloonAmountPerYearPkr: formatDecimal(balloonPerYearPaisa),
    balloonPercentPerYear:
      balloonCount > 0 ? Math.round((balloonPercent / balloonCount) * 100) / 100 : 0,
    balloonPercent,
    balloonRemainingPercent,
    balloonCount,
    balloonTotalAmountPkr: formatDecimal(balloonTotalPaisa),
    totalInstallmentsPkr: formatDecimal(
      regularBalancePaisa > 0n ? regularBalancePaisa : 0n,
    ),
    installmentCount: count,
    installmentRounding,
    paidPercent,
    remainingBalancePkr: formatDecimal(
      remainingBalancePaisa > 0n ? remainingBalancePaisa : 0n,
    ),
    isValid,
    validationError,
    installments,
  };
}

export interface InstallmentAllocation {
  installmentId: string;
  seq: number;
  type?: InstallmentType;
  dueDate: Date;
  amountPkr: string;
  previousPaidPkr: string;
  allocatedPkr: string;
  newPaidPkr: string;
  newStatus: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "CANCELLED";
}

export interface PaymentAllocationResult {
  downPaymentAllocatedPkr: string;
  downPaymentStatus: "PAID" | "PARTIAL" | null;
  allocations: InstallmentAllocation[];
  unallocatedPkr: string;
  newPaidTotalPkr: string;
  isCompleted: boolean;
}

/**
 * Allocates a payment amount to remaining down payment first (when downPaymentPkr
 * is supplied), then waterfall to the oldest unpaid installments.
 */
export function allocatePayment(params: {
  paymentAmountPkr: string;
  currentPaidTotalPkr: string;
  netPricePkr: string;
  downPaymentPkr?: string;
  installments: Array<{
    id: string;
    seq: number;
    type?: InstallmentType;
    dueDate: Date;
    amount: string;
    paidAmount: string;
    status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "CANCELLED";
  }>;
}): PaymentAllocationResult {
  let remainingPaisa = parseDecimal(params.paymentAmountPkr);
  const prevPaidTotalPaisa = parseDecimal(params.currentPaidTotalPkr);
  const now = new Date();

  // Cover any remaining down payment before allocating to scheduled installments
  const downPaymentPaisa = params.downPaymentPkr
    ? parseDecimal(params.downPaymentPkr)
    : 0n;
  const downPaymentRemainingPaisa =
    downPaymentPaisa > prevPaidTotalPaisa ? downPaymentPaisa - prevPaidTotalPaisa : 0n;
  const downPaymentAllocatedPaisa =
    remainingPaisa < downPaymentRemainingPaisa
      ? remainingPaisa
      : downPaymentRemainingPaisa;
  remainingPaisa -= downPaymentAllocatedPaisa;
  const downPaymentStatus: "PAID" | "PARTIAL" | null =
    downPaymentAllocatedPaisa > 0n
      ? downPaymentAllocatedPaisa >= downPaymentRemainingPaisa
        ? "PAID"
        : "PARTIAL"
      : null;

  const sorted = [...params.installments]
    .filter((inst) => inst.status !== "CANCELLED")
    .sort((a, b) => a.seq - b.seq);

  const allocations: InstallmentAllocation[] = [];

  for (const inst of sorted) {
    const instAmountPaisa = parseDecimal(inst.amount);
    const prevPaidPaisa = parseDecimal(inst.paidAmount);
    const neededPaisa = instAmountPaisa - prevPaidPaisa;

    if (neededPaisa <= 0n) {
      continue;
    }

    if (remainingPaisa <= 0n) {
      break;
    }

    const allocatedPaisa = remainingPaisa < neededPaisa ? remainingPaisa : neededPaisa;
    const newPaidPaisa = prevPaidPaisa + allocatedPaisa;
    remainingPaisa -= allocatedPaisa;

    let newStatus: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "CANCELLED";
    if (newPaidPaisa >= instAmountPaisa) {
      newStatus = "PAID";
    } else if (newPaidPaisa > 0n) {
      newStatus = "PARTIAL";
    } else {
      newStatus = inst.dueDate < now ? "OVERDUE" : "PENDING";
    }

    allocations.push({
      installmentId: inst.id,
      seq: inst.seq,
      type: inst.type,
      dueDate: inst.dueDate,
      amountPkr: inst.amount,
      previousPaidPkr: inst.paidAmount,
      allocatedPkr: formatDecimal(allocatedPaisa),
      newPaidPkr: formatDecimal(newPaidPaisa),
      newStatus,
    });
  }

  const paymentPaisa = parseDecimal(params.paymentAmountPkr);
  const netPricePaisa = parseDecimal(params.netPricePkr);
  const newPaidTotalPaisa = prevPaidTotalPaisa + paymentPaisa;

  return {
    downPaymentAllocatedPkr: formatDecimal(downPaymentAllocatedPaisa),
    downPaymentStatus,
    allocations,
    unallocatedPkr: formatDecimal(remainingPaisa),
    newPaidTotalPkr: formatDecimal(newPaidTotalPaisa),
    isCompleted: newPaidTotalPaisa >= netPricePaisa,
  };
}

export function calculateRefund(params: {
  paidTotalPkr: string;
  deductionType: "AMOUNT" | "PERCENT";
  deductionValue: string;
  commissionDeductedPkr?: string;
}): {
  penaltyDeductionPkr: string;
  commissionDeductedPkr: string;
  deductionPkr: string;
  refundAmountPkr: string;
} {
  const paidPaisa = parseDecimal(params.paidTotalPkr);
  const valPaisa = parseDecimal(params.deductionValue || "0");
  const rawCommPaisa = parseDecimal(params.commissionDeductedPkr || "0");

  let penaltyPaisa = 0n;
  if (params.deductionType === "PERCENT") {
    penaltyPaisa = (paidPaisa * valPaisa + 5000n) / 10_000n;
  } else {
    penaltyPaisa = valPaisa;
  }

  if (penaltyPaisa > paidPaisa) {
    penaltyPaisa = paidPaisa;
  }

  const remainingForCommission = paidPaisa - penaltyPaisa;
  const appliedCommPaisa =
    rawCommPaisa > remainingForCommission ? remainingForCommission : rawCommPaisa;
  const totalDeductionPaisa = penaltyPaisa + appliedCommPaisa;
  const refundPaisa = paidPaisa - totalDeductionPaisa;

  return {
    penaltyDeductionPkr: formatDecimal(penaltyPaisa),
    commissionDeductedPkr: formatDecimal(appliedCommPaisa),
    deductionPkr: formatDecimal(totalDeductionPaisa),
    refundAmountPkr: formatDecimal(refundPaisa),
  };
}

export function calculateBuyback(params: {
  originalPricePkr: string;
  buybackAmountPkr: string;
}): {
  originalPricePkr: string;
  buybackAmountPkr: string;
  differencePkr: string;
  isGain: boolean;
} {
  const origPaisa = parseDecimal(params.originalPricePkr);
  const buybackPaisa = parseDecimal(params.buybackAmountPkr);
  const diffPaisa = origPaisa - buybackPaisa;

  return {
    originalPricePkr: formatDecimal(origPaisa),
    buybackAmountPkr: formatDecimal(buybackPaisa),
    differencePkr: formatDecimal(diffPaisa < 0n ? -diffPaisa : diffPaisa),
    isGain: diffPaisa >= 0n,
  };
}

export function calculateBuybackWithCommission(params: {
  originalPricePkr: string;
  grossBuybackAmountPkr: string;
  commissionDeductedPkr?: string;
}): {
  originalPricePkr: string;
  grossBuybackAmountPkr: string;
  commissionDeductedPkr: string;
  netBuybackAmountPkr: string;
  differencePkr: string;
  isGain: boolean;
} {
  const origPaisa = parseDecimal(params.originalPricePkr);
  const grossPaisa = parseDecimal(params.grossBuybackAmountPkr);
  const rawCommPaisa = parseDecimal(params.commissionDeductedPkr || "0");
  const commDeductedPaisa = rawCommPaisa > grossPaisa ? grossPaisa : rawCommPaisa;
  const netPaisa = grossPaisa - commDeductedPaisa;
  const diffPaisa = origPaisa - netPaisa;

  return {
    originalPricePkr: formatDecimal(origPaisa),
    grossBuybackAmountPkr: formatDecimal(grossPaisa),
    commissionDeductedPkr: formatDecimal(commDeductedPaisa),
    netBuybackAmountPkr: formatDecimal(netPaisa),
    differencePkr: formatDecimal(diffPaisa < 0n ? -diffPaisa : diffPaisa),
    isGain: diffPaisa >= 0n,
  };
}
