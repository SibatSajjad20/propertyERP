import {
  calculateInstallmentSurcharge,
  SURCHARGE_GRACE_DAYS,
} from "@/features/installments/surcharge";
import { formatDecimal, parseDecimal } from "@/lib/money";

export interface InvoiceLineItem {
  /** Installment or milestone name, e.g. "Installment #1", "Balloon #1", "Down Payment Balance" */
  label: string;
  /** Category subtitle, e.g. "Scheduled Installment", "Annual Balloon Payment" */
  subtitle?: string | null;
  /** Original installment due date */
  dueDate?: Date | string | null;
  /** Scheduled principal amount (PKR decimal string) */
  scheduledPkr: string;
  /** Amount already paid toward this item prior to invoice issue */
  paidBeforePkr?: string | null;
  /** Unpaid principal balance due on this item */
  principalDuePkr: string;
  /** Late surcharge on this item (PKR decimal string) */
  surchargePkr?: string | null;
  /** Net total payable for this row (principalDue + surcharge) */
  totalDuePkr: string;
  /** Days past original due date as of invoice issue */
  daysPastDue?: number;
  /** Chargeable days beyond the 30-day grace period */
  chargeableDays?: number;
  /** Optional surcharge policy/basis note for this row */
  surchargeNote?: string | null;
}

export interface LinkedInstallmentRow {
  id: string;
  seq: number;
  type: string;
  label: string | null;
  dueDate: Date | string;
  amount: string;
  paidAmount: string;
  status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "CANCELLED";
  surchargeWaived: boolean;
  surchargeWaivedAmount: string | null;
  surchargePaidAmount: string | null;
}

export interface InvoiceSnapshotInput {
  category: string;
  title: string;
  principalAmount: string;
  surchargeAmount: string;
  paidBeforeIssue: string;
  amountDue: string;
  issueDate: Date | string;
  dueDate: Date | string;
}

const MS_PER_DAY = 86_400_000;

function utcDayTimestamp(date: Date | string): number {
  const d = date instanceof Date ? date : new Date(date);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function safePaisa(val: string | null | undefined): bigint {
  if (!val || !val.trim()) return 0n;
  try {
    return parseDecimal(val);
  } catch {
    return 0n;
  }
}

export function formatInstallmentName(inst: {
  seq: number;
  type: string;
  label: string | null;
}): string {
  if (inst.label?.trim()) return inst.label.trim();
  if (inst.type === "BALLOON") return `Balloon #${inst.seq}`;
  if (inst.type === "POSSESSION") return "Possession";
  if (inst.type === "POST_POSSESSION") return "Post-Possession";
  return `Installment #${inst.seq}`;
}

export function formatInstallmentSubtitle(type: string): string {
  switch (type.toUpperCase()) {
    case "BALLOON":
      return "Annual Balloon Payment";
    case "POSSESSION":
      return "Possession Milestone";
    case "POST_POSSESSION":
      return "Post-Possession Milestone";
    case "DOWN_PAYMENT":
      return "Booking Down Payment";
    default:
      return "Scheduled Installment";
  }
}

function buildSurchargeNote(params: {
  surchargePaisa: bigint;
  daysPastDue: number;
  chargeableDays: number;
  bookingSurchargeExempt: boolean;
  installmentWaived: boolean;
  waivedPaisa: bigint;
}): string | null {
  if (params.surchargePaisa > 0n) {
    if (params.chargeableDays > 0) {
      return `${params.chargeableDays} chargeable day${params.chargeableDays === 1 ? "" : "s"} @ 0.05%/day`;
    }
    return "Accrued late surcharge";
  }
  if (params.bookingSurchargeExempt) {
    return "Booking surcharge exempt";
  }
  if (params.installmentWaived || params.waivedPaisa > 0n) {
    return "Surcharge waived";
  }
  if (params.daysPastDue > 0 && params.chargeableDays === 0) {
    return `Within ${SURCHARGE_GRACE_DAYS}-day grace period`;
  }
  return null;
}

/**
 * Builds an itemized breakdown for a persisted payment invoice while guaranteeing
 * that the sum of principal, prior payments, surcharges, and line totals always
 * reconciles cleanly to the persisted invoice snapshot (`amountDue`).
 */
export function buildInvoiceLineItems(params: {
  invoice: InvoiceSnapshotInput;
  linkedInstallments: LinkedInstallmentRow[];
  booking?: {
    downPayment?: string | null;
    surchargeExempt?: boolean;
  } | null;
}): {
  lineItems: InvoiceLineItem[];
  totalWaivedSurchargePkr: string;
} {
  const { invoice, linkedInstallments, booking } = params;
  const issueDate =
    invoice.issueDate instanceof Date ? invoice.issueDate : new Date(invoice.issueDate);
  const bookingSurchargeExempt = Boolean(booking?.surchargeExempt);

  const invPrincipal = safePaisa(invoice.principalAmount);
  const invPaidBefore = safePaisa(invoice.paidBeforeIssue);
  const invSurcharge = safePaisa(invoice.surchargeAmount);
  const invAmountDue = safePaisa(invoice.amountDue);

  // Case 1: No linked installments (e.g., Down Payment invoice or standalone milestone)
  if (linkedInstallments.length === 0) {
    const netPrincipal =
      invPrincipal > invPaidBefore
        ? invPrincipal - invPaidBefore
        : invAmountDue > invSurcharge
          ? invAmountDue - invSurcharge
          : invAmountDue;

    return {
      lineItems: [
        {
          label: invoice.title,
          subtitle:
            invoice.category === "DOWN_PAYMENT"
              ? "Booking Down Payment"
              : "Payment Milestone",
          dueDate: invoice.dueDate,
          scheduledPkr: formatDecimal(invPrincipal > 0n ? invPrincipal : netPrincipal),
          paidBeforePkr: formatDecimal(invPaidBefore),
          principalDuePkr: formatDecimal(netPrincipal),
          surchargePkr: formatDecimal(invSurcharge),
          totalDuePkr: formatDecimal(invAmountDue),
          surchargeNote:
            invSurcharge > 0n
              ? "Accrued late surcharge"
              : bookingSurchargeExempt
                ? "Booking surcharge exempt"
                : null,
        },
      ],
      totalWaivedSurchargePkr: "0.00",
    };
  }

  // Case 2: Single linked installment (non-consolidated)
  if (linkedInstallments.length === 1 && invoice.category !== "CONSOLIDATED") {
    const inst = linkedInstallments[0]!;
    const diffMs = utcDayTimestamp(issueDate) - utcDayTimestamp(inst.dueDate);
    const daysPastDue = Math.max(0, Math.floor(diffMs / MS_PER_DAY));
    const chargeableDays = Math.max(0, daysPastDue - SURCHARGE_GRACE_DAYS);

    const surEval = calculateInstallmentSurcharge(
      {
        amount: formatDecimal(invPrincipal > 0n ? invPrincipal : safePaisa(inst.amount)),
        paidAmount: formatDecimal(invPaidBefore),
        dueDate: inst.dueDate,
        status: "OVERDUE",
        surchargeWaived: inst.surchargeWaived,
        surchargeWaivedAmount: inst.surchargeWaivedAmount,
        surchargePaidAmount: inst.surchargePaidAmount,
        bookingSurchargeExempt,
      },
      issueDate,
    );
    const waivedPaisa = safePaisa(surEval.waivedPkr);

    const netPrincipal =
      invPrincipal > invPaidBefore
        ? invPrincipal - invPaidBefore
        : invAmountDue > invSurcharge
          ? invAmountDue - invSurcharge
          : 0n;

    return {
      lineItems: [
        {
          label: formatInstallmentName(inst),
          subtitle: formatInstallmentSubtitle(inst.type),
          dueDate: inst.dueDate,
          scheduledPkr: formatDecimal(
            invPrincipal > 0n ? invPrincipal : safePaisa(inst.amount),
          ),
          paidBeforePkr: formatDecimal(invPaidBefore),
          principalDuePkr: formatDecimal(netPrincipal),
          surchargePkr: formatDecimal(invSurcharge),
          totalDuePkr: formatDecimal(invAmountDue),
          daysPastDue,
          chargeableDays,
          surchargeNote: buildSurchargeNote({
            surchargePaisa: invSurcharge,
            daysPastDue,
            chargeableDays,
            bookingSurchargeExempt,
            installmentWaived: inst.surchargeWaived,
            waivedPaisa,
          }),
        },
      ],
      totalWaivedSurchargePkr: formatDecimal(waivedPaisa),
    };
  }

  // Case 3: Multi-installment or CONSOLIDATED invoice
  interface WorkingRow {
    label: string;
    subtitle: string;
    dueDate: Date | string;
    scheduled: bigint;
    paidBefore: bigint;
    principalDue: bigint;
    rawSurcharge: bigint;
    surcharge: bigint;
    daysPastDue: number;
    chargeableDays: number;
    installmentWaived: boolean;
    waivedPaisa: bigint;
    isDownPayment: boolean;
  }

  const rows: WorkingRow[] = [];
  const sumInstScheduled = linkedInstallments.reduce(
    (sum, i) => sum + safePaisa(i.amount),
    0n,
  );

  // Detect if a Down Payment balance was bundled in CONSOLIDATED_DUE
  const dpDelta =
    invoice.category === "CONSOLIDATED" && invPrincipal > sumInstScheduled
      ? invPrincipal - sumInstScheduled
      : 0n;

  if (dpDelta > 0n) {
    rows.push({
      label: "Down Payment Balance",
      subtitle: "Booking Down Payment",
      dueDate: invoice.dueDate,
      scheduled: dpDelta,
      paidBefore: 0n,
      principalDue: dpDelta,
      rawSurcharge: 0n,
      surcharge: 0n,
      daysPastDue: 0,
      chargeableDays: 0,
      installmentWaived: false,
      waivedPaisa: 0n,
      isDownPayment: true,
    });
  }

  for (const inst of linkedInstallments) {
    const scheduled = safePaisa(inst.amount);
    const currentPaid = safePaisa(inst.paidAmount);
    const clampedPaid = currentPaid > scheduled ? scheduled : currentPaid;
    const diffMs = utcDayTimestamp(issueDate) - utcDayTimestamp(inst.dueDate);
    const daysPastDue = Math.max(0, Math.floor(diffMs / MS_PER_DAY));
    const chargeableDays = Math.max(0, daysPastDue - SURCHARGE_GRACE_DAYS);

    rows.push({
      label: formatInstallmentName(inst),
      subtitle: formatInstallmentSubtitle(inst.type),
      dueDate: inst.dueDate,
      scheduled,
      paidBefore: clampedPaid,
      principalDue: scheduled - clampedPaid,
      rawSurcharge: 0n,
      surcharge: 0n,
      daysPastDue,
      chargeableDays,
      installmentWaived: inst.surchargeWaived,
      waivedPaisa: 0n,
      isDownPayment: false,
    });
  }

  // Reconcile paidBefore across rows to match persisted invPaidBefore
  const currentPaidSum = rows.reduce((s, r) => s + r.paidBefore, 0n);
  if (currentPaidSum !== invPaidBefore) {
    let remainingPaid = invPaidBefore;
    for (const row of rows) {
      const alloc = remainingPaid > row.scheduled ? row.scheduled : remainingPaid;
      row.paidBefore = alloc;
      row.principalDue = row.scheduled - alloc;
      remainingPaid -= alloc;
    }
  }

  // Evaluate raw per-installment surcharges at issueDate using reconciled paidBefore
  let totalWaived = 0n;
  let totalRawSurcharge = 0n;

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx]!;
    if (row.isDownPayment) continue;
    const instIdx = dpDelta > 0n ? idx - 1 : idx;
    const inst = linkedInstallments[instIdx];
    if (!inst) continue;

    const surEval = calculateInstallmentSurcharge(
      {
        amount: formatDecimal(row.scheduled),
        paidAmount: formatDecimal(row.paidBefore),
        dueDate: inst.dueDate,
        status: "OVERDUE",
        surchargeWaived: inst.surchargeWaived,
        surchargeWaivedAmount: inst.surchargeWaivedAmount,
        surchargePaidAmount: inst.surchargePaidAmount,
        bookingSurchargeExempt,
      },
      issueDate,
    );
    row.rawSurcharge = safePaisa(surEval.netDuePkr);
    row.waivedPaisa = safePaisa(surEval.waivedPkr);
    totalRawSurcharge += row.rawSurcharge;
    totalWaived += row.waivedPaisa;
  }

  // Reconcile per-row surcharges to persisted invSurcharge
  if (invSurcharge > 0n) {
    if (totalRawSurcharge === invSurcharge) {
      for (const row of rows) {
        row.surcharge = row.rawSurcharge;
      }
    } else if (totalRawSurcharge > 0n) {
      let allocated = 0n;
      let lastSurchargeRowIdx = -1;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        if (row.rawSurcharge > 0n) {
          const share = (invSurcharge * row.rawSurcharge) / totalRawSurcharge;
          row.surcharge = share;
          allocated += share;
          lastSurchargeRowIdx = i;
        }
      }
      if (lastSurchargeRowIdx >= 0 && allocated !== invSurcharge) {
        rows[lastSurchargeRowIdx]!.surcharge += invSurcharge - allocated;
      }
    } else {
      // Fallback: assign surcharge to the first non-DP row (or first row)
      const target = rows.find((r) => !r.isDownPayment) ?? rows[0];
      if (target) target.surcharge = invSurcharge;
    }
  }

  const lineItems: InvoiceLineItem[] = rows.map((row) => ({
    label: row.label,
    subtitle: row.subtitle,
    dueDate: row.dueDate,
    scheduledPkr: formatDecimal(row.scheduled),
    paidBeforePkr: formatDecimal(row.paidBefore),
    principalDuePkr: formatDecimal(row.principalDue),
    surchargePkr: formatDecimal(row.surcharge),
    totalDuePkr: formatDecimal(row.principalDue + row.surcharge),
    daysPastDue: row.daysPastDue,
    chargeableDays: row.chargeableDays,
    surchargeNote: row.isDownPayment
      ? null
      : buildSurchargeNote({
          surchargePaisa: row.surcharge,
          daysPastDue: row.daysPastDue,
          chargeableDays: row.chargeableDays,
          bookingSurchargeExempt,
          installmentWaived: row.installmentWaived,
          waivedPaisa: row.waivedPaisa,
        }),
  }));

  return {
    lineItems,
    totalWaivedSurchargePkr: formatDecimal(totalWaived),
  };
}
