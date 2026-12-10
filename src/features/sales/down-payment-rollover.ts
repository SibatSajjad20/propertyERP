import { formatDecimal, parseDecimal } from "@/lib/money";

export const rolloverStrategies = [
  "SPREAD_EVENLY",
  "DEDICATED_INSTALLMENT",
  "ADD_TO_POSSESSION",
] as const;

export type RolloverStrategy = (typeof rolloverStrategies)[number];

export interface RolloverInstallmentInput {
  id: string;
  seq: number;
  type: "REGULAR" | "BALLOON" | "POSSESSION" | "POST_POSSESSION";
  label?: string | null;
  dueDate: Date | string;
  amount: string;
  paidAmount: string;
  status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "CANCELLED";
}

export interface RolloverUpdatedInstallment {
  id: string;
  previousAmountPkr: string;
  newAmountPkr: string;
  deltaPkr: string;
}

export interface RolloverNewInstallment {
  seq: number;
  type: "REGULAR" | "POSSESSION";
  label: string;
  dueDate: Date;
  amountPkr: string;
}

export interface RolloverPlanResult {
  originalDownPaymentPkr: string;
  newDownPaymentPkr: string;
  rolledShortfallPkr: string;
  strategy: RolloverStrategy;
  updatedInstallments: RolloverUpdatedInstallment[];
  newInstallment: RolloverNewInstallment | null;
  totalActiveScheduleAfterPkr: string;
  invariantValid: boolean;
}

const ROUND_100_PAISA = 10_000n; // Rs 100 in paisa

function roundNearest100Paisa(paisa: bigint): bigint {
  const quotient = paisa / ROUND_100_PAISA;
  const remainder = paisa % ROUND_100_PAISA;
  const rounded = remainder * 2n >= ROUND_100_PAISA ? quotient + 1n : quotient;
  return rounded * ROUND_100_PAISA;
}

/**
 * Pure bigint calculator that rolls an unpaid Down Payment shortfall
 * (e.g. Rs 10 Lac remaining out of Rs 2 Cr DP) into the booking's installment plan.
 *
 * Guarantees exact paisa invariant:
 *   newDownPayment + sum(active installments after) === netPrice
 */
export function computeDownPaymentRollover(params: {
  netPricePkr: string;
  currentDownPaymentPkr: string;
  /** Amount already paid toward the booking (tokenAdjusted + payments). Shortfall is max(0, downPayment - paidTowardDp). */
  paidTotalPkr: string;
  /** Optional partial rollover amount (defaults to entire remaining DP shortfall). */
  rolloverAmountPkr?: string | null;
  strategy: RolloverStrategy;
  dedicatedDueDate?: Date | string | null;
  installments: RolloverInstallmentInput[];
}): RolloverPlanResult {
  const netPaisa = parseDecimal(params.netPricePkr);
  const currentDpPaisa = parseDecimal(params.currentDownPaymentPkr);
  const paidPaisa = parseDecimal(params.paidTotalPkr || "0");
  const paidTowardDpPaisa = paidPaisa > currentDpPaisa ? currentDpPaisa : paidPaisa;
  const maxShortfallPaisa =
    currentDpPaisa > paidTowardDpPaisa ? currentDpPaisa - paidTowardDpPaisa : 0n;

  if (maxShortfallPaisa <= 0n) {
    throw new Error("Down payment is already fully covered — no shortfall to adjust.");
  }

  const requestedRolloverPaisa =
    params.rolloverAmountPkr && params.rolloverAmountPkr.trim() !== ""
      ? parseDecimal(params.rolloverAmountPkr)
      : maxShortfallPaisa;

  if (requestedRolloverPaisa <= 0n) {
    throw new Error("Adjustment amount must be greater than zero.");
  }
  if (requestedRolloverPaisa > maxShortfallPaisa) {
    throw new Error(
      `Adjustment amount (${formatDecimal(requestedRolloverPaisa)}) exceeds unpaid down payment shortfall (${formatDecimal(maxShortfallPaisa)}).`,
    );
  }

  const newDpPaisa = currentDpPaisa - requestedRolloverPaisa;
  const sorted = [...params.installments].sort((a, b) => a.seq - b.seq);
  const active = sorted.filter((i) => i.status !== "CANCELLED");
  const unpaid = active.filter((i) => i.status !== "PAID");

  const updatedInstallments: RolloverUpdatedInstallment[] = [];
  let newInstallment: RolloverNewInstallment | null = null;

  if (params.strategy === "SPREAD_EVENLY") {
    const regularUnpaid = unpaid.filter((i) => i.type === "REGULAR");
    const targets = regularUnpaid.length > 0 ? regularUnpaid : unpaid;
    if (targets.length === 0) {
      throw new Error(
        "No unpaid installments available to spread the shortfall into. Use a Dedicated Adjustment Installment instead.",
      );
    }

    const n = BigInt(targets.length);
    const rawPer = requestedRolloverPaisa / n;
    const roundedPer =
      targets.length > 1 && rawPer >= ROUND_100_PAISA
        ? roundNearest100Paisa(rawPer)
        : rawPer;

    let allocated = 0n;
    for (let idx = 0; idx < targets.length; idx++) {
      const inst = targets[idx]!;
      const isLast = idx === targets.length - 1;
      let delta = isLast ? requestedRolloverPaisa - allocated : roundedPer;
      // Guard against negative last delta if rounding overshot
      if (delta < 0n) {
        delta = 0n;
      }
      allocated += delta;
      const prev = parseDecimal(inst.amount);
      const next = prev + delta;
      updatedInstallments.push({
        id: inst.id,
        previousAmountPkr: formatDecimal(prev),
        newAmountPkr: formatDecimal(next),
        deltaPkr: formatDecimal(delta),
      });
    }

    // If rounding caused any residual difference on the last element, enforce exact sum
    const totalDelta = updatedInstallments.reduce(
      (sum, u) => sum + parseDecimal(u.deltaPkr),
      0n,
    );
    if (totalDelta !== requestedRolloverPaisa) {
      // Fall back to exact integer floor + remainder on last
      updatedInstallments.length = 0;
      const exactBase = requestedRolloverPaisa / n;
      let exactAlloc = 0n;
      for (let idx = 0; idx < targets.length; idx++) {
        const inst = targets[idx]!;
        const isLast = idx === targets.length - 1;
        const delta = isLast ? requestedRolloverPaisa - exactAlloc : exactBase;
        exactAlloc += delta;
        const prev = parseDecimal(inst.amount);
        updatedInstallments.push({
          id: inst.id,
          previousAmountPkr: formatDecimal(prev),
          newAmountPkr: formatDecimal(prev + delta),
          deltaPkr: formatDecimal(delta),
        });
      }
    }
  } else if (params.strategy === "DEDICATED_INSTALLMENT") {
    const due = params.dedicatedDueDate
      ? new Date(params.dedicatedDueDate)
      : (() => {
          const d = new Date();
          d.setDate(d.getDate() + 30);
          return d;
        })();

    if (Number.isNaN(due.getTime())) {
      throw new Error("Please select a valid due date for the adjustment installment.");
    }

    const maxSeq = sorted.reduce((m, i) => Math.max(m, i.seq), 0);
    newInstallment = {
      seq: maxSeq + 1,
      type: "REGULAR",
      label: "Down Payment Balance Adjustment",
      dueDate: due,
      amountPkr: formatDecimal(requestedRolloverPaisa),
    };
  } else if (params.strategy === "ADD_TO_POSSESSION") {
    const target =
      unpaid.find((i) => i.type === "POSSESSION") ??
      unpaid.find((i) => i.type === "BALLOON") ??
      unpaid[unpaid.length - 1];

    if (target) {
      const prev = parseDecimal(target.amount);
      updatedInstallments.push({
        id: target.id,
        previousAmountPkr: formatDecimal(prev),
        newAmountPkr: formatDecimal(prev + requestedRolloverPaisa),
        deltaPkr: formatDecimal(requestedRolloverPaisa),
      });
    } else {
      const maxSeq = sorted.reduce((m, i) => Math.max(m, i.seq), 0);
      const due = params.dedicatedDueDate
        ? new Date(params.dedicatedDueDate)
        : (() => {
            const d = new Date();
            d.setMonth(d.getMonth() + 1);
            return d;
          })();
      newInstallment = {
        seq: maxSeq + 1,
        type: "POSSESSION",
        label: "Possession (Down Payment Adjustment)",
        dueDate: due,
        amountPkr: formatDecimal(requestedRolloverPaisa),
      };
    }
  }

  // Recompute total active schedule after rollover and verify exact paisa invariant
  const updatedMap = new Map(updatedInstallments.map((u) => [u.id, u.newAmountPkr]));
  let totalScheduleAfter = 0n;
  for (const inst of active) {
    const amt = updatedMap.get(inst.id) ?? inst.amount;
    totalScheduleAfter += parseDecimal(amt);
  }
  if (newInstallment) {
    totalScheduleAfter += parseDecimal(newInstallment.amountPkr);
  }

  const invariantValid = newDpPaisa + totalScheduleAfter === netPaisa;

  return {
    originalDownPaymentPkr: formatDecimal(currentDpPaisa),
    newDownPaymentPkr: formatDecimal(newDpPaisa),
    rolledShortfallPkr: formatDecimal(requestedRolloverPaisa),
    strategy: params.strategy,
    updatedInstallments,
    newInstallment,
    totalActiveScheduleAfterPkr: formatDecimal(totalScheduleAfter),
    invariantValid,
  };
}
