import type { PaymentCategory, PaymentMethod } from "@/db/schema/enums";
import { formatDecimal, parseDecimal } from "@/lib/money";
import { summarizeBookingSurcharges, type SurchargeInput } from "./surcharge";

export interface InitialPaymentPreset {
  installmentId?: string;
  installmentLabel?: string;
  amountPkr?: string;
  category?: PaymentCategory;
}

export interface PaymentFormScheduleRow extends SurchargeInput {
  id: string;
  seq: number;
  type?: string | null;
  label?: string | null;
}

export interface CategoryDueInfo {
  label: string;
  duePkr: string;
  duePaisa: bigint;
  canAutoFill: boolean;
  detail: string | null;
  emptyMessage: string;
}

export function mapInstallmentTypeToPaymentCategory(
  type?: string | null,
): PaymentCategory {
  switch (type) {
    case "BALLOON":
      return "BALLOON";
    case "POSSESSION":
      return "POSSESSION";
    case "POST_POSSESSION":
      return "POST_POSSESSION";
    default:
      return "INSTALLMENT";
  }
}

export function shouldShowBankFields(method: PaymentMethod): boolean {
  return method !== "CASH";
}

function sumRemainingByType(
  schedule: PaymentFormScheduleRow[],
  targetType: "BALLOON" | "POSSESSION" | "POST_POSSESSION",
): { remainingPaisa: bigint; openCount: number } {
  let remainingPaisa = 0n;
  let openCount = 0;

  for (const row of schedule) {
    if (row.status === "CANCELLED" || row.type !== targetType) continue;
    const amt = parseDecimal(row.amount || "0");
    const paid = parseDecimal(row.paidAmount || "0");
    const rem = amt > paid ? amt - paid : 0n;
    if (rem > 0n) {
      remainingPaisa += rem;
      openCount++;
    }
  }

  return { remainingPaisa, openCount };
}

export function computeCategoryDueInfo(params: {
  category: PaymentCategory;
  schedule: PaymentFormScheduleRow[];
  downPayment: string;
  paidTotal: string;
  surchargeExempt?: boolean;
  asOfDate?: Date;
}): CategoryDueInfo | null {
  const {
    category,
    schedule,
    downPayment,
    paidTotal,
    surchargeExempt = false,
    asOfDate = new Date(),
  } = params;

  if (category === "SURCHARGE") {
    const summary = summarizeBookingSurcharges(schedule, surchargeExempt, asOfDate);
    const duePaisa = parseDecimal(summary.totalNetDuePkr);
    return {
      label: "Applicable Surcharge Due",
      duePkr: summary.totalNetDuePkr,
      duePaisa,
      canAutoFill: duePaisa > 0n,
      detail:
        duePaisa > 0n
          ? `Across ${summary.overdueWithSurchargeCount} overdue installment${summary.overdueWithSurchargeCount === 1 ? "" : "s"}`
          : null,
      emptyMessage: surchargeExempt
        ? "This booking is exempt from late payment surcharge (Rs 0 due)."
        : "No late payment surcharge is currently applicable on this unit (Rs 0 due).",
    };
  }

  if (category === "POST_POSSESSION") {
    const { remainingPaisa, openCount } = sumRemainingByType(schedule, "POST_POSSESSION");
    return {
      label: "Post-Possession Due",
      duePkr: formatDecimal(remainingPaisa),
      duePaisa: remainingPaisa,
      canAutoFill: remainingPaisa > 0n,
      detail:
        openCount > 0
          ? `${openCount} open post-possession installment${openCount === 1 ? "" : "s"}`
          : null,
      emptyMessage: "No post-possession balance is currently remaining on this booking.",
    };
  }

  if (category === "BALLOON") {
    const { remainingPaisa, openCount } = sumRemainingByType(schedule, "BALLOON");
    return {
      label: "Balloon Payment Due",
      duePkr: formatDecimal(remainingPaisa),
      duePaisa: remainingPaisa,
      canAutoFill: remainingPaisa > 0n,
      detail:
        openCount > 0
          ? `${openCount} open balloon payment${openCount === 1 ? "" : "s"}`
          : null,
      emptyMessage: "No balloon payment balance is currently remaining on this booking.",
    };
  }

  if (category === "POSSESSION") {
    const { remainingPaisa, openCount } = sumRemainingByType(schedule, "POSSESSION");
    return {
      label: "Possession Payment Due",
      duePkr: formatDecimal(remainingPaisa),
      duePaisa: remainingPaisa,
      canAutoFill: remainingPaisa > 0n,
      detail:
        openCount > 0
          ? `${openCount} open possession installment${openCount === 1 ? "" : "s"}`
          : null,
      emptyMessage:
        "No possession payment balance is currently remaining on this booking.",
    };
  }

  if (category === "DOWN_PAYMENT") {
    const dpPaisa = parseDecimal(downPayment || "0");
    const paidPaisa = parseDecimal(paidTotal || "0");
    const remainingPaisa = dpPaisa > paidPaisa ? dpPaisa - paidPaisa : 0n;
    return {
      label: "Down Payment Remaining",
      duePkr: formatDecimal(remainingPaisa),
      duePaisa: remainingPaisa,
      canAutoFill: remainingPaisa > 0n,
      detail: null,
      emptyMessage: "Down payment is already settled.",
    };
  }

  // Regular INSTALLMENT stays clean/empty unless opened via a specific row's Pay button
  return null;
}

/**
 * Returns the principal amount (PKR decimal string) to pass into the waterfall
 * allocation preview, or null if no installment principal will be allocated
 * (e.g., SURCHARGE-only payments or invalid/zero amounts).
 */
export function computePrincipalForPreview(
  category: PaymentCategory,
  amountPkr: string,
  surchargeAmountPkr: string,
): string | null {
  if (category === "SURCHARGE" || category === "TRANSFER_FEE") {
    return null;
  }

  const trimmed = amountPkr.replace(/,/g, "").trim();
  if (!trimmed || isNaN(Number(trimmed)) || Number(trimmed) <= 0) {
    return null;
  }

  const totalPaisa = parseDecimal(trimmed);
  if (totalPaisa <= 0n) return null;

  const trimmedSurcharge = surchargeAmountPkr.replace(/,/g, "").trim();
  const surchargePaisa =
    trimmedSurcharge && !isNaN(Number(trimmedSurcharge)) && Number(trimmedSurcharge) > 0
      ? parseDecimal(trimmedSurcharge)
      : 0n;

  const effectiveSurcharge = surchargePaisa > totalPaisa ? totalPaisa : surchargePaisa;
  const principalPaisa = totalPaisa - effectiveSurcharge;

  if (principalPaisa <= 0n) {
    return null;
  }

  return formatDecimal(principalPaisa);
}
