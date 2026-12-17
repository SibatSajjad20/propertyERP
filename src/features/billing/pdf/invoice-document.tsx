/* eslint-disable jsx-a11y/alt-text */
import React from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { SARDARS_MALL_MARK_DATA_URL } from "@/features/documents/pdf/logo-base64";
import { COMPANY_LEGAL_NAME } from "@/features/documents/booking-form-content";
import { COMPANY_BANK_ACCOUNTS } from "@/lib/company-banks";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import { pkrToWords } from "@/lib/number-to-words";
import type { InvoiceLineItem } from "../invoice-breakdown";
import type { VoucherStamp } from "../stamp-status";
import type { VoucherCopyMode, VoucherPdfData } from "./voucher-document";

// Prevent awkward mid-word hyphenation (e.g. "sur-charge") on formal financial documents.
Font.registerHyphenationCallback((word) => [word]);

const PALETTE = {
  navy: "#0A3D62",
  brand: "#1D5A8A",
  iceBg: "#F1F6FA",
  iceRule: "#D3E2EE",
  ink: "#0F172A",
  body: "#334155",
  muted: "#64748B",
  faint: "#94A3B8",
  rule: "#CBD5E1",
  ruleSoft: "#E2E8F0",
  white: "#FFFFFF",
  success: "#166534",
  successBg: "#EFF8F2",
  successDot: "#15803D",
  warning: "#92400E",
  warningBg: "#FEF7EC",
  warningDot: "#D97706",
  danger: "#991B1B",
  dangerBg: "#FDF2F2",
  dangerDot: "#DC2626",
  info: "#0A3D62",
  infoBg: "#EEF5FA",
  infoDot: "#0B558B",
  neutralBg: "#F1F5F9",
  neutralDot: "#64748B",
};

function resolveToneColors(tone: VoucherStamp["tone"]) {
  switch (tone) {
    case "success":
      return {
        text: PALETTE.success,
        bg: PALETTE.successBg,
        dot: PALETTE.successDot,
        accent: PALETTE.successDot,
      };
    case "warning":
      return {
        text: PALETTE.warning,
        bg: PALETTE.warningBg,
        dot: PALETTE.warningDot,
        accent: PALETTE.warningDot,
      };
    case "danger":
      return {
        text: PALETTE.danger,
        bg: PALETTE.dangerBg,
        dot: PALETTE.dangerDot,
        accent: PALETTE.dangerDot,
      };
    case "info":
      return {
        text: PALETTE.info,
        bg: PALETTE.infoBg,
        dot: PALETTE.infoDot,
        accent: PALETTE.navy,
      };
    default:
      return {
        text: PALETTE.muted,
        bg: PALETTE.neutralBg,
        dot: PALETTE.neutralDot,
        accent: PALETTE.muted,
      };
  }
}

function formatStatusLabel(stamp: VoucherStamp): string {
  switch (stamp.code) {
    case "UNPAID":
      return "Payment Due";
    case "OVERDUE":
      return "Overdue";
    case "PAID":
      return "Paid";
    case "PARTIALLY_PAID":
      return "Partially Paid";
    case "CANCELLED":
      return "Cancelled";
    case "VOIDED":
      return "Voided";
    case "TOKEN_RECEIVED":
      return "Token Received";
    default:
      return stamp.label;
  }
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 22,
    paddingBottom: 38,
    paddingHorizontal: 38,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: PALETTE.ink,
    backgroundColor: PALETTE.white,
  },

  /* 1. Header / Masthead */
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingBottom: 9,
    borderBottomWidth: 1.5,
    borderBottomColor: PALETTE.navy,
  },
  brandLeft: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: "58%",
  },
  brandLogo: {
    width: 36,
    height: 42,
    objectFit: "contain",
    marginRight: 11,
  },
  projectName: {
    fontSize: 15,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.4,
  },
  legalName: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.body,
    marginTop: 2,
  },
  addressLine: {
    fontSize: 7.6,
    color: PALETTE.muted,
    marginTop: 2,
    lineHeight: 1.3,
  },
  headerRight: {
    alignItems: "flex-end",
  },
  copyLabelText: {
    fontSize: 7.8,
    color: PALETTE.muted,
    marginBottom: 4,
  },
  docTitle: {
    fontSize: 21,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.3,
  },
  docSubtitle: {
    fontSize: 8,
    color: PALETTE.muted,
    marginTop: 2,
  },

  /* 2. Invoice Details (Borderless Metadata Band) */
  metaBand: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 8.5,
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.rule,
    marginBottom: 12,
  },
  metaCell: {
    flex: 1,
    paddingRight: 10,
  },
  metaCellStatus: {
    width: 96,
    alignItems: "flex-end",
  },
  metaLabel: {
    fontSize: 7.8,
    color: PALETTE.muted,
    marginBottom: 3,
  },
  metaValue: {
    fontSize: 9.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  metaSub: {
    fontSize: 7.5,
    color: PALETTE.muted,
    marginTop: 1.5,
  },
  statusTag: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 2.5,
    paddingHorizontal: 7,
    borderRadius: 2,
  },
  statusDot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 2.5,
    marginRight: 5,
  },
  statusText: {
    fontSize: 8.2,
    fontFamily: "Helvetica-Bold",
  },

  /* Shared Section Heading */
  sectionHeadingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    paddingBottom: 4.5,
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.rule,
    marginBottom: 8,
  },
  sectionHeadingRowPlain: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginBottom: 5,
  },
  sectionHeading: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  sectionHeadingMeta: {
    fontSize: 8,
    color: PALETTE.muted,
  },

  /* 3. Allottee Details + Total Payable Split */
  topSplit: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "stretch",
    gap: 22,
    paddingBottom: 12,
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.rule,
    marginBottom: 12,
  },
  allotteeCol: {
    flex: 1.15,
  },
  subSectionHeading: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 5.5,
  },
  clientName: {
    fontSize: 12,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
    lineHeight: 1.25,
  },
  clientRelation: {
    fontSize: 9,
    color: PALETTE.body,
    marginTop: 1.5,
    marginBottom: 6,
  },
  kvRow: {
    flexDirection: "row",
    marginBottom: 2.8,
    alignItems: "flex-start",
  },
  kvLabel: {
    width: 72,
    fontSize: 8.5,
    color: PALETTE.muted,
  },
  kvValue: {
    flex: 1,
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
    lineHeight: 1.32,
  },
  kvValueRegular: {
    flex: 1,
    fontSize: 8.8,
    color: PALETTE.body,
    lineHeight: 1.32,
  },
  billingForRow: {
    flexDirection: "row",
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 0.6,
    borderTopColor: PALETTE.ruleSoft,
    alignItems: "baseline",
  },
  billingForValue: {
    flex: 1,
    fontSize: 9.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },

  /* Total Payable Highlight Panel (Borderless flat tint + crisp top accent rule) */
  payablePanel: {
    width: 228,
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderTopWidth: 2,
    justifyContent: "space-between",
  },
  payableLabel: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.muted,
    marginBottom: 4,
  },
  payableFigure: {
    fontFamily: "Helvetica-Bold",
    letterSpacing: -0.2,
    lineHeight: 1.12,
  },
  payableDueLine: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    marginTop: 4.5,
  },
  payableDivider: {
    borderBottomWidth: 0.6,
    borderBottomColor: PALETTE.iceRule,
    marginVertical: 7,
  },
  wordsLabel: {
    fontSize: 7.8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.muted,
    marginBottom: 2,
  },
  wordsValue: {
    fontSize: 8.6,
    fontFamily: "Helvetica",
    color: PALETTE.ink,
    lineHeight: 1.35,
    textAlign: "left",
  },

  /* 4. Property & Account Summary (Borderless 4-Column Grid) */
  propertySection: {
    marginBottom: 13,
  },
  summaryGridRow: {
    flexDirection: "row",
    paddingVertical: 1.5,
  },
  summaryGridDivider: {
    borderBottomWidth: 0.6,
    borderBottomColor: PALETTE.ruleSoft,
    marginVertical: 7,
  },
  summaryCell: {
    flex: 1,
    paddingRight: 10,
  },
  summaryCellLast: {
    flex: 1,
  },
  summaryLabel: {
    fontSize: 7.8,
    color: PALETTE.muted,
    marginBottom: 3,
  },
  summaryValue: {
    fontSize: 9.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  summaryValueUnit: {
    fontSize: 10.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },

  /* 5. Payment Statement Table */
  statementSection: {
    marginBottom: 10,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: PALETTE.iceBg,
    borderTopWidth: 1,
    borderTopColor: PALETTE.navy,
    borderBottomWidth: 0.85,
    borderBottomColor: PALETTE.navy,
    paddingVertical: 5.5,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  th: {
    fontSize: 8.4,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 6.5,
    paddingHorizontal: 8,
    borderBottomWidth: 0.6,
    borderBottomColor: PALETTE.ruleSoft,
    alignItems: "flex-start",
  },
  tableBottomRule: {
    borderBottomWidth: 0.85,
    borderBottomColor: PALETTE.rule,
  },
  colDesc: { width: "41%", paddingRight: 8 },
  colDue: { width: "15%", textAlign: "left" },
  colPrincipal: { width: "15%", textAlign: "right", paddingRight: 4 },
  colSurcharge: { width: "13%", textAlign: "right", paddingRight: 4 },
  colPayable: { width: "16%", textAlign: "right" },
  cellDescTitle: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  cellDescSub: {
    fontSize: 7.8,
    color: PALETTE.muted,
    marginTop: 2,
    lineHeight: 1.3,
  },
  cellDescNote: {
    fontSize: 7.6,
    marginTop: 2,
    lineHeight: 1.3,
  },
  cellDue: {
    fontSize: 8.8,
    color: PALETTE.body,
  },
  cellNum: {
    fontSize: 8.8,
    color: PALETTE.body,
  },
  cellNumBold: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },

  /* Statement Footer: Surcharge Policy (Left) + Totals (Right) */
  statementFooterSplit: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 24,
    marginTop: 10,
  },
  surchargeCol: {
    flex: 1.15,
  },
  surchargeHeading: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    marginBottom: 4.5,
  },
  policyRow: {
    flexDirection: "row",
    marginBottom: 2.5,
    alignItems: "flex-start",
  },
  policyLabel: {
    width: 112,
    fontSize: 8,
    color: PALETTE.muted,
  },
  policyValue: {
    flex: 1,
    fontSize: 8,
    color: PALETTE.ink,
    lineHeight: 1.3,
  },
  policyValueBold: {
    flex: 1,
    fontSize: 8.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
    lineHeight: 1.3,
  },
  totalsCol: {
    width: 228,
  },
  totalsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: PALETTE.ruleSoft,
  },
  totalsLabel: {
    fontSize: 8.5,
    color: PALETTE.body,
  },
  totalsVal: {
    fontSize: 8.8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  totalsGrandRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6.5,
    paddingHorizontal: 8,
    backgroundColor: PALETTE.iceBg,
    borderTopWidth: 1.2,
    borderTopColor: PALETTE.navy,
    borderBottomWidth: 0.85,
    borderBottomColor: PALETTE.navy,
    marginTop: 2,
  },
  totalsGrandLabel: {
    fontSize: 9.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },
  totalsGrandVal: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },

  /* 6. Payment Instructions & Reminder (Full-Width 2-Column Bank Cards + Accent Reminder) */
  closingSection: {
    paddingTop: 9,
    borderTopWidth: 0.75,
    borderTopColor: PALETTE.rule,
  },
  closingHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginBottom: 6,
  },
  closingHeading: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.45,
    textTransform: "uppercase",
  },
  accountTitleMeta: {
    fontSize: 7.8,
    color: PALETTE.muted,
  },
  accountTitleMetaBold: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  bankGrid: {
    flexDirection: "row",
    gap: 10,
  },
  bankCard: {
    flex: 1,
    backgroundColor: PALETTE.iceBg,
    borderWidth: 0.6,
    borderColor: PALETTE.iceRule,
    borderRadius: 3,
    paddingVertical: 6.5,
    paddingHorizontal: 9,
  },
  bankCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  bankCardName: {
    fontSize: 8.4,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },
  bankCardBranch: {
    fontSize: 7.2,
    color: PALETTE.muted,
    marginTop: 1.5,
  },
  bankCardDivider: {
    borderBottomWidth: 0.5,
    borderBottomColor: PALETTE.iceRule,
    marginVertical: 4.5,
  },
  bankCardMetaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginBottom: 2,
  },
  bankCardField: {
    fontSize: 7.6,
    color: PALETTE.muted,
  },
  bankCardFieldVal: {
    fontSize: 7.8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  reminderBand: {
    marginTop: 7,
    backgroundColor: PALETTE.neutralBg,
    borderLeftWidth: 2.5,
    borderLeftColor: PALETTE.navy,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  reminderBandTitle: {
    fontSize: 7.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.45,
    textTransform: "uppercase",
    marginBottom: 2.5,
  },
  reminderBody: {
    fontSize: 8,
    color: PALETTE.body,
    lineHeight: 1.38,
  },
  reminderNote: {
    fontSize: 7.9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
    marginTop: 3.5,
    lineHeight: 1.35,
  },
  voidNoticeText: {
    fontSize: 7.9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.danger,
    marginTop: 3.5,
  },
  invoiceNotice: {
    marginTop: 7,
    paddingTop: 5.5,
    borderTopWidth: 0.6,
    borderTopColor: PALETTE.ruleSoft,
  },
  invoiceNoticeText: {
    fontSize: 7.4,
    color: PALETTE.muted,
    lineHeight: 1.35,
  },

  /* Pinned Footer */
  footer: {
    position: "absolute",
    bottom: 14,
    left: 38,
    right: 38,
    borderTopWidth: 0.75,
    borderTopColor: PALETTE.ruleSoft,
    paddingTop: 6,
  },
  footerTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  footerBrand: {
    fontSize: 7.6,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },
  footerRef: {
    fontSize: 7.5,
    color: PALETTE.muted,
  },
});

function safePaisa(val: string | null | undefined): bigint {
  if (!val || !val.trim()) return 0n;
  try {
    return parseDecimal(val);
  } catch {
    return 0n;
  }
}

function formatInvoiceDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatFullDueDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function formatArea(area?: string | null): string {
  if (!area) return "—";
  const n = Number(area);
  if (!Number.isFinite(n) || n <= 0) return area;
  return `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} Sq-Ft`;
}

function formatPlanLabel(plan?: string | null): string {
  if (!plan) return "—";
  return plan
    .toLowerCase()
    .split("_")
    .map((w) => (w ? `${w[0]!.toUpperCase()}${w.slice(1)}` : ""))
    .join(" ");
}

function formatClientName(data: VoucherPdfData): string {
  if (data.jointBuyers && data.jointBuyers.length > 1) {
    return data.jointBuyers.map((b) => b.name).join(" & ");
  }
  const title = data.clientTitle?.trim();
  const titlePart = title ? (title.endsWith(".") ? title : `${title}.`) : null;
  return [titlePart, data.clientName].filter(Boolean).join(" ");
}

function resolveLineItems(data: VoucherPdfData): InvoiceLineItem[] {
  if (data.lineItems && data.lineItems.length > 0) {
    return data.lineItems;
  }

  const principalPaisa = safePaisa(data.principalPkr);
  const paidBeforePaisa = safePaisa(data.paidBeforePkr);
  const surchargePaisa = safePaisa(data.surchargePkr);
  const amountDuePaisa = safePaisa(data.amountPkr);

  const scheduled =
    principalPaisa > 0n
      ? principalPaisa
      : amountDuePaisa > surchargePaisa
        ? amountDuePaisa - surchargePaisa + paidBeforePaisa
        : amountDuePaisa;
  const principalDue =
    scheduled > paidBeforePaisa
      ? scheduled - paidBeforePaisa
      : amountDuePaisa > surchargePaisa
        ? amountDuePaisa - surchargePaisa
        : amountDuePaisa;

  return [
    {
      label: data.paymentTypeLabel || "Installment Payment",
      subtitle:
        data.invoiceCategory === "DOWN_PAYMENT"
          ? "Booking Down Payment"
          : "Milestone / Principal",
      dueDate: data.dueDate ?? data.issueDate,
      scheduledPkr: formatDecimal(scheduled),
      paidBeforePkr: formatDecimal(paidBeforePaisa),
      principalDuePkr: formatDecimal(principalDue),
      surchargePkr: formatDecimal(surchargePaisa),
      totalDuePkr: formatDecimal(amountDuePaisa),
      surchargeNote:
        surchargePaisa > 0n
          ? "Accrued late surcharge (0.05%/day beyond 30-day grace)"
          : data.surchargeExempt
            ? "Booking surcharge exempt"
            : null,
    },
  ];
}

function InvoicePage({
  data,
  copyLabel,
}: {
  data: VoucherPdfData;
  copyLabel: "Client Copy" | "Developer Copy";
}) {
  const tone = resolveToneColors(data.stamp.tone);
  const projectName = data.company?.projectName || "Sardar's Mall";
  const legalName = data.company?.legalName || COMPANY_LEGAL_NAME;
  const address =
    data.company?.address ||
    "Sardar's Mall, Plot No. 54-C, Iran Road, Near Chandni Chowk, Rawalpindi";

  const clientHeading = formatClientName(data);
  const relationLine = data.clientRelationName
    ? `${data.clientRelationPrefix || "S/O"} ${data.clientRelationName}`
    : null;

  const lineItems = resolveLineItems(data);

  const principalTotalPaisa =
    safePaisa(data.principalPkr) > 0n
      ? safePaisa(data.principalPkr)
      : lineItems.reduce((s, r) => s + safePaisa(r.scheduledPkr), 0n);

  const paidBeforeTotalPaisa =
    data.paidBeforePkr != null
      ? safePaisa(data.paidBeforePkr)
      : lineItems.reduce((s, r) => s + safePaisa(r.paidBeforePkr), 0n);

  const surchargeTotalPaisa =
    data.surchargePkr != null
      ? safePaisa(data.surchargePkr)
      : lineItems.reduce((s, r) => s + safePaisa(r.surchargePkr), 0n);

  const netPrincipalPaisa =
    principalTotalPaisa > paidBeforeTotalPaisa
      ? principalTotalPaisa - paidBeforeTotalPaisa
      : 0n;

  const waivedPaisa = safePaisa(data.surchargeWaivedPkr);
  const hasSurcharge = surchargeTotalPaisa > 0n;
  const hasPriorPaid = paidBeforeTotalPaisa > 0n;
  const isOverdue = data.stamp.code === "OVERDUE";
  const isCancelled = data.stamp.code === "CANCELLED" || data.stamp.code === "VOIDED";
  const isPaid = data.stamp.code === "PAID";

  const hasBankDeposit = true;

  // Contract standing metrics (shown when booking financials are resolved)
  const contractTotalPaisa = safePaisa(data.contractTotalPkr);
  const contractPaidPaisa = safePaisa(data.contractPaidPkr);
  const hasContractSummary = contractTotalPaisa > 0n;
  const progressPct = hasContractSummary
    ? Math.min(100, Number((contractPaidPaisa * 100n) / contractTotalPaisa))
    : 0;

  const isCompact = lineItems.length > 1;
  const formattedPayable = formatPkr(data.amountPkr);
  const payableFontSize =
    formattedPayable.length > 15 ? 19 : formattedPayable.length > 12 ? 22 : 24;

  const payablePanelBg = isOverdue
    ? PALETTE.dangerBg
    : isPaid
      ? PALETTE.successBg
      : PALETTE.iceBg;

  const payableHeadingText = isPaid
    ? "Invoice settled (PKR)"
    : isCancelled
      ? "Cancelled invoice (PKR)"
      : "Total payable (PKR)";

  const totalsGrandLabelText = isPaid
    ? "Total Settled"
    : isCancelled
      ? "Cancelled Amount"
      : "Total Payable";

  const payableDueText = isPaid
    ? "Paid in full"
    : isCancelled
      ? "Void / cancelled"
      : isOverdue && data.dueDate
        ? `Overdue — due ${formatFullDueDate(data.dueDate)}`
        : data.dueDate
          ? `Due by ${formatFullDueDate(data.dueDate)}`
          : "Payable on receipt";

  const maxChargeableDays = lineItems.reduce(
    (max, r) => Math.max(max, r.chargeableDays ?? 0),
    0,
  );

  const currentSurchargeDisplay = hasSurcharge
    ? formatPkr(formatDecimal(surchargeTotalPaisa))
    : data.surchargeExempt
      ? "Rs 0 (Exempt)"
      : waivedPaisa > 0n
        ? `Rs 0 (Waived: ${formatPkr(formatDecimal(waivedPaisa))})`
        : "Rs 0";

  const propertyMetaLine = [
    data.paymentPlan ? `Plan: ${formatPlanLabel(data.paymentPlan)}` : null,
    data.applicationFormNo ? `Form #${data.applicationFormNo}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");

  return (
    <Page size="A4" style={styles.page}>
      {/* 1. Header */}
      <View style={styles.headerRow}>
        <View style={styles.brandLeft}>
          <Image src={SARDARS_MALL_MARK_DATA_URL} style={styles.brandLogo} />
          <View>
            <Text style={styles.projectName}>{projectName.toUpperCase()}</Text>
            <Text style={styles.legalName}>{legalName}</Text>
            <Text style={styles.addressLine}>{address}</Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          <Text style={styles.copyLabelText}>
            {copyLabel === "Client Copy" ? "Client Copy" : "Developer / Office Copy"}
          </Text>
          <Text style={styles.docTitle}>PAYMENT INVOICE</Text>
          <Text style={styles.docSubtitle}>Official Installment Billing Statement</Text>
        </View>
      </View>

      {/* 2. Invoice Details */}
      <View
        style={[
          styles.metaBand,
          isCompact ? { paddingVertical: 6.5, marginBottom: 9 } : {},
        ]}
      >
        <View style={[styles.metaCell, { flex: 1.25 }]}>
          <Text style={styles.metaLabel}>Invoice number</Text>
          <Text style={[styles.metaValue, { color: PALETTE.navy }]}>
            {data.voucherNo}
          </Text>
        </View>

        <View style={[styles.metaCell, { flex: 1.25 }]}>
          <Text style={styles.metaLabel}>Booking reference</Text>
          <Text style={styles.metaValue}>{data.bookingRef || "—"}</Text>
          {data.registrationNo ? (
            <Text style={styles.metaSub}>Reg: {data.registrationNo}</Text>
          ) : null}
        </View>

        <View style={[styles.metaCell, { flex: 0.9 }]}>
          <Text style={styles.metaLabel}>Issue date</Text>
          <Text style={styles.metaValue}>{formatInvoiceDate(data.issueDate)}</Text>
        </View>

        <View style={[styles.metaCell, { flex: 0.9 }]}>
          <Text style={styles.metaLabel}>Due date</Text>
          <Text
            style={[
              styles.metaValue,
              { color: isOverdue ? PALETTE.danger : PALETTE.navy },
            ]}
          >
            {formatInvoiceDate(data.dueDate)}
          </Text>
        </View>

        <View style={styles.metaCellStatus}>
          <Text style={styles.metaLabel}>Status</Text>
          <View style={[styles.statusTag, { backgroundColor: tone.bg }]}>
            <View style={[styles.statusDot, { backgroundColor: tone.dot }]} />
            <Text style={[styles.statusText, { color: tone.text }]}>
              {formatStatusLabel(data.stamp)}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Allottee Details & Total Payable */}
      <View
        style={[styles.topSplit, isCompact ? { paddingBottom: 9, marginBottom: 9 } : {}]}
      >
        <View style={styles.allotteeCol}>
          <Text style={styles.subSectionHeading}>Allottee Details</Text>
          <Text style={styles.clientName}>{clientHeading}</Text>
          {relationLine ? (
            <Text style={styles.clientRelation}>{relationLine}</Text>
          ) : (
            <View style={{ height: 6 }} />
          )}

          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>CNIC / ID</Text>
            <Text style={styles.kvValue}>{data.clientCnic || "—"}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Contact</Text>
            <Text style={styles.kvValue}>{data.clientPhone || "—"}</Text>
          </View>
          {data.clientEmail ? (
            <View style={styles.kvRow}>
              <Text style={styles.kvLabel}>Email</Text>
              <Text style={styles.kvValueRegular}>{data.clientEmail}</Text>
            </View>
          ) : null}
          {data.clientAddress ? (
            <View style={styles.kvRow}>
              <Text style={styles.kvLabel}>Address</Text>
              <Text style={styles.kvValueRegular}>{data.clientAddress}</Text>
            </View>
          ) : null}

          <View style={styles.billingForRow}>
            <Text style={styles.kvLabel}>Billing for</Text>
            <Text style={styles.billingForValue}>{data.paymentTypeLabel}</Text>
          </View>
        </View>

        <View
          style={[
            styles.payablePanel,
            {
              backgroundColor: payablePanelBg,
              borderTopColor: tone.accent,
            },
          ]}
        >
          <View>
            <Text style={styles.payableLabel}>{payableHeadingText}</Text>
            <Text
              style={[
                styles.payableFigure,
                {
                  fontSize: payableFontSize,
                  color:
                    isOverdue || isCancelled
                      ? PALETTE.danger
                      : isPaid
                        ? PALETTE.success
                        : PALETTE.navy,
                  textDecoration: isCancelled ? "line-through" : "none",
                },
              ]}
            >
              {formattedPayable}
            </Text>
            <Text
              style={[
                styles.payableDueLine,
                { color: isOverdue || isCancelled ? PALETTE.danger : tone.text },
              ]}
            >
              {payableDueText}
            </Text>
          </View>

          <View>
            <View
              style={[
                styles.payableDivider,
                isOverdue ? { borderBottomColor: "#F3D1D1" } : {},
              ]}
            />
            <Text style={styles.wordsLabel}>Amount in words</Text>
            <Text style={styles.wordsValue}>{pkrToWords(data.amountPkr)}</Text>
          </View>
        </View>
      </View>

      {/* 4. Property & Account Summary */}
      <View
        style={[styles.propertySection, isCompact ? { marginBottom: 10 } : {}]}
        wrap={false}
      >
        <View style={styles.sectionHeadingRow}>
          <Text style={styles.sectionHeading}>Property &amp; Account Summary</Text>
          {propertyMetaLine ? (
            <Text style={styles.sectionHeadingMeta}>{propertyMetaLine}</Text>
          ) : null}
        </View>

        <View style={styles.summaryGridRow}>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Unit number</Text>
            <Text style={styles.summaryValueUnit}>{data.unitCode}</Text>
          </View>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Floor</Text>
            <Text style={styles.summaryValue}>{data.floorName}</Text>
          </View>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Unit category</Text>
            <Text style={styles.summaryValue}>{data.unitType}</Text>
          </View>
          <View style={styles.summaryCellLast}>
            <Text style={styles.summaryLabel}>Pricing area</Text>
            <Text style={styles.summaryValue}>{formatArea(data.areaSqft)}</Text>
          </View>
        </View>

        {hasContractSummary ? (
          <>
            <View style={styles.summaryGridDivider} />
            <View style={styles.summaryGridRow}>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLabel}>Contract net price</Text>
                <Text style={styles.summaryValue}>
                  {formatPkr(data.contractTotalPkr!)}
                </Text>
              </View>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLabel}>Total paid to date</Text>
                <Text style={[styles.summaryValue, { color: PALETTE.success }]}>
                  {formatPkr(data.contractPaidPkr || "0")}
                </Text>
              </View>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLabel}>Outstanding contract balance</Text>
                <Text style={[styles.summaryValue, { color: PALETTE.navy }]}>
                  {formatPkr(data.remainingBalancePkr || "0")}
                </Text>
              </View>
              <View style={styles.summaryCellLast}>
                <Text style={styles.summaryLabel}>Settlement progress</Text>
                <Text style={styles.summaryValue}>{progressPct}% paid</Text>
              </View>
            </View>
          </>
        ) : null}
      </View>

      {/* 5. Payment Statement */}
      <View style={[styles.statementSection, isCompact ? { marginBottom: 9 } : {}]}>
        <View style={styles.sectionHeadingRowPlain}>
          <Text style={styles.sectionHeading}>Payment Statement</Text>
          <Text style={styles.sectionHeadingMeta}>Amounts in Pakistani Rupees (PKR)</Text>
        </View>

        <View style={styles.tableHeader} fixed>
          <Text style={[styles.th, styles.colDesc]}>Description</Text>
          <Text style={[styles.th, styles.colDue]}>Due date</Text>
          <Text style={[styles.th, styles.colPrincipal]}>Principal</Text>
          <Text style={[styles.th, styles.colSurcharge]}>Surcharge</Text>
          <Text style={[styles.th, styles.colPayable]}>Payable</Text>
        </View>

        {lineItems.map((item, idx) => {
          const itemPaid = safePaisa(item.paidBeforePkr);
          const itemSurcharge = safePaisa(item.surchargePkr);
          const isLastRow = idx === lineItems.length - 1;

          return (
            <View
              key={`${item.label}-${idx}`}
              style={[
                styles.tableRow,
                isCompact ? { paddingVertical: 5 } : {},
                isLastRow ? styles.tableBottomRule : {},
              ]}
              wrap={false}
            >
              <View style={styles.colDesc}>
                <Text style={styles.cellDescTitle}>{item.label}</Text>
                {item.subtitle ? (
                  <Text style={styles.cellDescSub}>{item.subtitle}</Text>
                ) : null}
                {itemPaid > 0n ? (
                  <Text style={styles.cellDescSub}>
                    Scheduled {formatPkr(item.scheduledPkr)} · Prior paid{" "}
                    {formatPkr(item.paidBeforePkr!)}
                  </Text>
                ) : null}
                {item.surchargeNote ? (
                  <Text
                    style={[
                      styles.cellDescNote,
                      { color: itemSurcharge > 0n ? PALETTE.danger : PALETTE.muted },
                    ]}
                  >
                    {item.surchargeNote}
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.cellDue, styles.colDue]}>
                {formatInvoiceDate(item.dueDate)}
              </Text>
              <Text style={[styles.cellNum, styles.colPrincipal]}>
                {formatPkr(item.principalDuePkr)}
              </Text>
              <Text
                style={[
                  styles.cellNum,
                  styles.colSurcharge,
                  itemSurcharge > 0n
                    ? { color: PALETTE.danger, fontFamily: "Helvetica-Bold" }
                    : { color: PALETTE.muted },
                ]}
              >
                {itemSurcharge > 0n ? formatPkr(item.surchargePkr!) : "Rs 0"}
              </Text>
              <Text style={[styles.cellNumBold, styles.colPayable]}>
                {formatPkr(item.totalDuePkr)}
              </Text>
            </View>
          );
        })}

        {/* Structured Surcharge Policy + Totals Waterfall */}
        <View
          style={[styles.statementFooterSplit, isCompact ? { marginTop: 8 } : {}]}
          wrap={false}
        >
          <View style={styles.surchargeCol}>
            <Text
              style={[
                styles.surchargeHeading,
                hasSurcharge ? { color: PALETTE.danger } : {},
              ]}
            >
              Late surcharge policy
            </Text>
            <View style={styles.policyRow}>
              <Text style={styles.policyLabel}>Current late surcharge</Text>
              <Text
                style={[
                  styles.policyValueBold,
                  hasSurcharge ? { color: PALETTE.danger } : {},
                ]}
              >
                {currentSurchargeDisplay}
              </Text>
            </View>
            <View style={styles.policyRow}>
              <Text style={styles.policyLabel}>Applicable rate</Text>
              <Text style={styles.policyValue}>
                {data.surchargeExempt ? "Exempt (0%)" : "0.05% per day"}
              </Text>
            </View>
            <View style={styles.policyRow}>
              <Text style={styles.policyLabel}>Grace period</Text>
              <Text style={styles.policyValue}>30 days after installment due date</Text>
            </View>
            <View style={styles.policyRow}>
              <Text style={styles.policyLabel}>Calculation basis</Text>
              <Text style={styles.policyValue}>Outstanding unpaid principal</Text>
            </View>
            {hasSurcharge && lineItems.length === 1 && maxChargeableDays > 0 ? (
              <View style={styles.policyRow}>
                <Text style={styles.policyLabel}>Chargeable period</Text>
                <Text style={[styles.policyValueBold, { color: PALETTE.danger }]}>
                  {maxChargeableDays} overdue {maxChargeableDays === 1 ? "day" : "days"}{" "}
                  as of issue date
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.totalsCol}>
            {hasPriorPaid ? (
              <>
                <View style={styles.totalsRow}>
                  <Text style={styles.totalsLabel}>Scheduled principal</Text>
                  <Text style={styles.totalsVal}>
                    {formatPkr(formatDecimal(principalTotalPaisa))}
                  </Text>
                </View>
                <View style={styles.totalsRow}>
                  <Text style={styles.totalsLabel}>Less: Previously paid</Text>
                  <Text style={[styles.totalsVal, { color: PALETTE.success }]}>
                    - {formatPkr(formatDecimal(paidBeforeTotalPaisa))}
                  </Text>
                </View>
                <View style={styles.totalsRow}>
                  <Text style={styles.totalsLabel}>Net principal payable</Text>
                  <Text style={styles.totalsVal}>
                    {formatPkr(formatDecimal(netPrincipalPaisa))}
                  </Text>
                </View>
              </>
            ) : (
              <View style={styles.totalsRow}>
                <Text style={styles.totalsLabel}>Principal payable</Text>
                <Text style={styles.totalsVal}>
                  {formatPkr(formatDecimal(netPrincipalPaisa))}
                </Text>
              </View>
            )}

            <View style={styles.totalsRow}>
              <Text style={styles.totalsLabel}>Late payment surcharge</Text>
              <Text
                style={[
                  styles.totalsVal,
                  { color: hasSurcharge ? PALETTE.danger : PALETTE.muted },
                ]}
              >
                {formatPkr(formatDecimal(surchargeTotalPaisa))}
              </Text>
            </View>

            <View
              style={[
                styles.totalsGrandRow,
                isOverdue
                  ? {
                      backgroundColor: PALETTE.dangerBg,
                      borderTopColor: PALETTE.danger,
                      borderBottomColor: PALETTE.danger,
                    }
                  : isPaid
                    ? {
                        backgroundColor: PALETTE.successBg,
                        borderTopColor: PALETTE.success,
                        borderBottomColor: PALETTE.success,
                      }
                    : {},
              ]}
            >
              <Text
                style={[
                  styles.totalsGrandLabel,
                  isOverdue
                    ? { color: PALETTE.danger }
                    : isPaid
                      ? { color: PALETTE.success }
                      : {},
                ]}
              >
                {totalsGrandLabelText}
              </Text>
              <Text
                style={[
                  styles.totalsGrandVal,
                  isOverdue
                    ? { color: PALETTE.danger }
                    : isPaid
                      ? { color: PALETTE.success }
                      : {},
                ]}
              >
                {formattedPayable}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* 6. Payment Instructions & Payment Reminder */}
      <View
        style={[styles.closingSection, isCompact ? { paddingTop: 7 } : {}]}
        wrap={false}
      >
        {hasBankDeposit ? (
          <>
            <View style={styles.closingHeaderRow}>
              <Text style={styles.closingHeading}>Payment Instructions</Text>
              <Text style={styles.accountTitleMeta}>
                Account Title:{" "}
                <Text style={styles.accountTitleMetaBold}>
                  {COMPANY_BANK_ACCOUNTS[0].accountTitle}
                </Text>
              </Text>
            </View>

            <View style={styles.bankGrid}>
              {COMPANY_BANK_ACCOUNTS.map((bank) => (
                <View key={bank.id} style={styles.bankCard}>
                  <View style={styles.bankCardHeader}>
                    <Text style={styles.bankCardName}>{bank.bankName}</Text>
                  </View>
                  <Text style={styles.bankCardBranch}>
                    Branch {bank.branchCode} · {bank.branch}
                  </Text>
                  <View style={styles.bankCardDivider} />
                  <View style={styles.bankCardMetaRow}>
                    <Text style={styles.bankCardField}>
                      Acc #: <Text style={styles.bankCardFieldVal}>{bank.accountNo}</Text>
                    </Text>
                    {bank.swiftCode ? (
                      <Text style={styles.bankCardField}>
                        SWIFT:{" "}
                        <Text style={styles.bankCardFieldVal}>{bank.swiftCode}</Text>
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.bankCardField}>
                    IBAN:{" "}
                    <Text style={styles.bankCardFieldVal}>{bank.ibanFormatted}</Text>
                  </Text>
                </View>
              ))}
            </View>
          </>
        ) : null}

        <View
          style={[
            styles.reminderBand,
            !hasBankDeposit ? { marginTop: 0 } : {},
            isOverdue || isCancelled ? { borderLeftColor: PALETTE.dangerDot } : {},
          ]}
        >
          <Text
            style={[
              styles.reminderBandTitle,
              isOverdue || isCancelled ? { color: PALETTE.danger } : {},
            ]}
          >
            Payment Reminder
          </Text>
          <Text style={styles.reminderBody}>
            {data.narration}
            {hasBankDeposit
              ? ` Please quote Invoice ${data.voucherNo} and Unit ${data.unitCode} as payment reference and share the deposit slip with the Accounts Office.`
              : ""}
          </Text>
          {data.notes ? (
            <Text style={styles.reminderNote}>Note: {data.notes}</Text>
          ) : null}
          {data.voidReason ? (
            <Text style={styles.voidNoticeText}>Cancelled: {data.voidReason}</Text>
          ) : null}
        </View>
      </View>

      {/* Computer-Generated Notice */}
      <View style={styles.invoiceNotice} wrap={false}>
        <Text style={styles.invoiceNoticeText}>
          Note: This is a computer-generated invoice and does not require a signature.
          Please disregard if payment has already been settled. For any queries or
          assistance, please contact the {projectName} Accounts &amp; Billing Office.
        </Text>
      </View>

      {/* Footer */}
      <View style={styles.footer} fixed>
        <View style={styles.footerTopRow}>
          <Text style={styles.footerBrand}>
            {projectName} | {legalName}
          </Text>
          <Text
            style={styles.footerRef}
            render={({ pageNumber, totalPages }) =>
              totalPages > 1
                ? `${data.voucherNo}  ·  ${copyLabel}  ·  Page ${pageNumber} of ${totalPages}`
                : `${data.voucherNo}  ·  ${copyLabel}`
            }
          />
        </View>
      </View>
    </Page>
  );
}

export function InvoicePdfDocument({
  data,
  copyMode = "client",
}: {
  data: VoucherPdfData;
  copyMode?: VoucherCopyMode;
}) {
  return (
    <Document title={`Payment Invoice ${data.voucherNo}`} author={COMPANY_LEGAL_NAME}>
      <InvoicePage data={data} copyLabel="Client Copy" />
      {copyMode === "dual" ? (
        <InvoicePage data={data} copyLabel="Developer Copy" />
      ) : null}
    </Document>
  );
}
