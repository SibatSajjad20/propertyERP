import { parseDecimal } from "@/lib/money";

export type VoucherStampCode =
  | "PAID"
  | "PARTIALLY_PAID"
  | "TOKEN_RECEIVED"
  | "VOIDED"
  | "UNPAID"
  | "OVERDUE"
  | "CANCELLED";

export type VoucherStampTone = "success" | "warning" | "info" | "danger" | "muted";

export interface VoucherStamp {
  code: VoucherStampCode;
  label: string;
  tone: VoucherStampTone;
}

export const VOUCHER_STAMPS: Record<VoucherStampCode, VoucherStamp> = {
  PAID: { code: "PAID", label: "PAID", tone: "success" },
  PARTIALLY_PAID: {
    code: "PARTIALLY_PAID",
    label: "PARTIALLY PAID",
    tone: "warning",
  },
  TOKEN_RECEIVED: {
    code: "TOKEN_RECEIVED",
    label: "TOKEN RECEIVED",
    tone: "info",
  },
  VOIDED: { code: "VOIDED", label: "VOIDED", tone: "danger" },
  UNPAID: { code: "UNPAID", label: "PAYMENT DUE", tone: "info" },
  OVERDUE: { code: "OVERDUE", label: "OVERDUE", tone: "danger" },
  CANCELLED: { code: "CANCELLED", label: "CANCELLED", tone: "muted" },
};

function safePaisa(val: string | null | undefined): bigint {
  if (!val || !val.trim()) return 0n;
  try {
    return parseDecimal(val);
  } catch {
    return 0n;
  }
}

export function resolveReceiptStamp(params: {
  source: "token" | "down-payment" | "payment" | "sale";
  isVoided?: boolean;
  isCancelledOrReversed?: boolean;
  /** For down-payment or milestone checks: target required amount */
  requiredAmount?: string | null;
  /** Total paid toward that obligation (e.g. down payment received so far, or installment paidAmount) */
  settledAmount?: string | null;
  /** For installment payments: statuses of all installments touched by this receipt */
  allocatedInstallmentStatuses?: Array<string | null | undefined>;
}): VoucherStamp {
  if (params.isVoided) {
    return VOUCHER_STAMPS.VOIDED;
  }

  if (params.isCancelledOrReversed) {
    return VOUCHER_STAMPS.CANCELLED;
  }

  if (params.source === "token") {
    return VOUCHER_STAMPS.TOKEN_RECEIVED;
  }

  if (params.source === "sale") {
    return VOUCHER_STAMPS.PAID;
  }

  if (params.source === "down-payment") {
    const req = safePaisa(params.requiredAmount);
    const settled = safePaisa(params.settledAmount);
    if (req > 0n && settled < req) {
      return VOUCHER_STAMPS.PARTIALLY_PAID;
    }
    return VOUCHER_STAMPS.PAID;
  }

  // source === "payment" (installment, balloon, possession, down payment row, surcharge)
  const statuses = (params.allocatedInstallmentStatuses ?? [])
    .filter(Boolean)
    .map((s) => String(s).toUpperCase());

  if (statuses.length > 0) {
    const hasPartialOrUnpaid = statuses.some(
      (s) => s === "PARTIAL" || s === "PENDING" || s === "OVERDUE",
    );
    return hasPartialOrUnpaid ? VOUCHER_STAMPS.PARTIALLY_PAID : VOUCHER_STAMPS.PAID;
  }

  if (params.requiredAmount != null && params.settledAmount != null) {
    const req = safePaisa(params.requiredAmount);
    const settled = safePaisa(params.settledAmount);
    if (req > 0n && settled < req) {
      return VOUCHER_STAMPS.PARTIALLY_PAID;
    }
  }

  return VOUCHER_STAMPS.PAID;
}

export function resolveInvoiceStamp(params: {
  status: string;
  dueDate: Date | string;
  amountDue?: string | null;
  paidAmount?: string | null;
  now?: Date;
}): VoucherStamp {
  const normalized = params.status.toUpperCase();
  if (normalized === "CANCELLED") {
    return VOUCHER_STAMPS.CANCELLED;
  }
  if (normalized === "PAID") {
    return VOUCHER_STAMPS.PAID;
  }

  const due = params.dueDate instanceof Date ? params.dueDate : new Date(params.dueDate);
  const now = params.now ?? new Date();
  const isPastDue = !Number.isNaN(due.getTime()) && due.getTime() < now.getTime();

  if (normalized === "OVERDUE" || isPastDue) {
    return VOUCHER_STAMPS.OVERDUE;
  }

  const paid = safePaisa(params.paidAmount);
  if (normalized === "PARTIAL" || paid > 0n) {
    return VOUCHER_STAMPS.PARTIALLY_PAID;
  }

  return VOUCHER_STAMPS.UNPAID;
}
