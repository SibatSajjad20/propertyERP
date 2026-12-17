/* eslint-disable jsx-a11y/alt-text */
import React from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { SARDARS_MALL_MARK_DATA_URL } from "@/features/documents/pdf/logo-base64";
import { COMPANY_LEGAL_NAME } from "@/features/documents/booking-form-content";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import { pkrToWords } from "@/lib/number-to-words";
import type { InvoiceLineItem } from "../invoice-breakdown";
import type { VoucherStamp } from "../stamp-status";
import { InvoicePdfDocument } from "./invoice-document";

// Prevent awkward mid-word hyphenation on formal financial documents.
Font.registerHyphenationCallback((word) => [word]);

export type { InvoiceLineItem };
export type VoucherKind = "RECEIPT" | "INVOICE";
export type VoucherCopyMode = "dual" | "client";

export interface VoucherPdfData {
  kind: VoucherKind;
  voucherNo: string;
  issueDate: Date | string;
  dueDate?: Date | string | null;
  paymentTypeLabel: string;
  invoiceCategory?: string | null;
  amountPkr: string;
  /** Optional itemized line items for detailed payment invoices */
  lineItems?: InvoiceLineItem[];
  /** Optional breakdown shown on invoices or receipts */
  principalPkr?: string | null;
  surchargePkr?: string | null;
  surchargeWaivedPkr?: string | null;
  surchargeExempt?: boolean;
  paidBeforePkr?: string | null;
  remainingBalancePkr?: string | null;
  contractTotalPkr?: string | null;
  contractPaidPkr?: string | null;
  /** Receipt payment instrument details */
  paymentMethod?: string | null;
  bankName?: string | null;
  instrumentNo?: string | null;
  bookingRef?: string | null;
  applicationFormNo?: string | null;
  registrationNo?: string | null;
  paymentPlan?: string | null;
  /** Client */
  clientName: string;
  jointBuyers?: Array<{ name: string; cnic: string }>;
  clientTitle?: string | null;
  clientRelationPrefix?: string | null;
  clientRelationName?: string | null;
  clientCnic: string;
  clientPhone?: string | null;
  clientEmail?: string | null;
  clientAddress?: string | null;
  /** Unit */
  unitCode: string;
  floorName: string;
  unitType: string;
  areaSqft: string;
  /** Stamp */
  stamp: VoucherStamp;
  /** Narration / notes */
  narration: string;
  notes?: string | null;
  voidReason?: string | null;
  /** Signatories & company bank details (for invoices) */
  preparedBy?: string | null;
  signatoryName?: string | null;
  signatoryDesignation?: string | null;
  company?: {
    projectName?: string;
    legalName?: string;
    address?: string;
    bankName?: string | null;
    accountTitle?: string | null;
    iban?: string | null;
  };
}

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
  successRule: "#CBE7D5",
  successDot: "#15803D",
  warning: "#92400E",
  warningBg: "#FEF7EC",
  warningRule: "#F5DEB3",
  warningDot: "#D97706",
  danger: "#991B1B",
  dangerBg: "#FDF2F2",
  dangerRule: "#F3D1D1",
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
        rule: PALETTE.successRule,
        dot: PALETTE.successDot,
        accent: PALETTE.successDot,
      };
    case "warning":
      return {
        text: PALETTE.warning,
        bg: PALETTE.warningBg,
        rule: PALETTE.warningRule,
        dot: PALETTE.warningDot,
        accent: PALETTE.warningDot,
      };
    case "danger":
      return {
        text: PALETTE.danger,
        bg: PALETTE.dangerBg,
        rule: PALETTE.dangerRule,
        dot: PALETTE.dangerDot,
        accent: PALETTE.dangerDot,
      };
    case "info":
      return {
        text: PALETTE.info,
        bg: PALETTE.infoBg,
        rule: PALETTE.iceRule,
        dot: PALETTE.infoDot,
        accent: PALETTE.navy,
      };
    default:
      return {
        text: PALETTE.muted,
        bg: PALETTE.neutralBg,
        rule: PALETTE.ruleSoft,
        dot: PALETTE.neutralDot,
        accent: PALETTE.muted,
      };
  }
}

function formatStatusLabel(stamp: VoucherStamp): string {
  switch (stamp.code) {
    case "PAID":
      return "Paid";
    case "PARTIALLY_PAID":
      return "Partially Paid";
    case "TOKEN_RECEIVED":
      return "Token Received";
    case "VOIDED":
      return "Voided";
    case "CANCELLED":
      return "Cancelled";
    case "UNPAID":
      return "Payment Due";
    case "OVERDUE":
      return "Overdue";
    default:
      return stamp.label;
  }
}

function safePaisa(val: string | null | undefined): bigint {
  if (!val || !val.trim()) return 0n;
  try {
    return parseDecimal(val);
  } catch {
    return 0n;
  }
}

function formatVoucherDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatPaymentMethodLabel(method?: string | null): string {
  if (!method) return "—";
  switch (method.toUpperCase()) {
    case "CASH":
      return "Cash";
    case "CHEQUE":
      return "Cheque";
    case "BANK_TRANSFER":
      return "Online / Bank Transfer";
    case "PAY_ORDER":
      return "Pay Order";
    default:
      return method.replaceAll("_", " ");
  }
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

/* ============================================================================
 * 1. FULL-PAGE CLIENT COPY RECEIPT (Exact sibling of InvoicePdfDocument)
 * ========================================================================== */
const fullStyles = StyleSheet.create({
  page: {
    paddingTop: 24,
    paddingBottom: 46,
    paddingHorizontal: 38,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: PALETTE.ink,
    backgroundColor: PALETTE.white,
  },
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

  /* Metadata Band */
  metaBand: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 9,
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.rule,
    marginBottom: 14,
  },
  metaCell: {
    flex: 1,
    paddingRight: 10,
  },
  metaCellStatus: {
    width: 102,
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

  /* Section Headings */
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

  /* Allottee + Amount Received Split */
  topSplit: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "stretch",
    gap: 22,
    paddingBottom: 14,
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.rule,
    marginBottom: 14,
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
    marginBottom: 6,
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
    marginBottom: 7,
  },
  kvRow: {
    flexDirection: "row",
    marginBottom: 3,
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
  receivedForRow: {
    flexDirection: "row",
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 0.6,
    borderTopColor: PALETTE.ruleSoft,
    alignItems: "baseline",
  },
  receivedForValue: {
    flex: 1,
    fontSize: 9.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },

  /* Highlight Amount Panel */
  amountPanel: {
    width: 228,
    paddingVertical: 11,
    paddingHorizontal: 13,
    borderTopWidth: 2,
    justifyContent: "space-between",
  },
  amountLabel: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.muted,
    marginBottom: 4,
  },
  amountFigure: {
    fontFamily: "Helvetica-Bold",
    letterSpacing: -0.2,
    lineHeight: 1.12,
  },
  amountSubLine: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    marginTop: 5,
  },
  amountDivider: {
    borderBottomWidth: 0.6,
    marginVertical: 8,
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
    lineHeight: 1.36,
    textAlign: "left",
  },

  /* Property & Account Summary */
  propertySection: {
    marginBottom: 15,
  },
  summaryGridRow: {
    flexDirection: "row",
    paddingVertical: 1.5,
  },
  summaryGridDivider: {
    borderBottomWidth: 0.6,
    borderBottomColor: PALETTE.ruleSoft,
    marginVertical: 7.5,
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

  /* Payment Details Table */
  statementSection: {
    marginBottom: 14,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: PALETTE.iceBg,
    borderTopWidth: 1,
    borderTopColor: PALETTE.navy,
    borderBottomWidth: 0.85,
    borderBottomColor: PALETTE.navy,
    paddingVertical: 6,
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
    paddingVertical: 7.5,
    paddingHorizontal: 8,
    borderBottomWidth: 0.85,
    borderBottomColor: PALETTE.rule,
    alignItems: "flex-start",
  },
  colDesc: { width: "29%", paddingRight: 8 },
  colMode: { width: "15%", paddingRight: 8 },
  colBank: { width: "21%", paddingRight: 8 },
  colInstrument: { width: "19%", paddingRight: 6 },
  colAmount: { width: "16%", textAlign: "right" },
  cellTitle: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  cellSub: {
    fontSize: 7.8,
    color: PALETTE.muted,
    marginTop: 2,
    lineHeight: 1.3,
  },
  cellBody: {
    fontSize: 8.6,
    color: PALETTE.body,
    lineHeight: 1.32,
  },
  cellAmount: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },

  /* Verification + Totals Split */
  statementFooterSplit: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 24,
    marginTop: 11,
  },
  verifyCol: {
    flex: 1.15,
  },
  verifyHeading: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    marginBottom: 5,
  },
  policyRow: {
    flexDirection: "row",
    marginBottom: 2.8,
    alignItems: "flex-start",
  },
  policyLabel: {
    width: 108,
    fontSize: 8,
    color: PALETTE.muted,
  },
  policyValue: {
    flex: 1,
    fontSize: 8,
    color: PALETTE.ink,
    lineHeight: 1.32,
  },
  policyValueBold: {
    flex: 1,
    fontSize: 8.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
    lineHeight: 1.32,
  },
  totalsCol: {
    width: 228,
  },
  totalsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 4.5,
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
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderTopWidth: 1.2,
    borderBottomWidth: 0.85,
    marginTop: 2,
  },
  totalsGrandLabel: {
    fontSize: 9.2,
    fontFamily: "Helvetica-Bold",
  },
  totalsGrandVal: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
  },

  /* Closing Acknowledgment & Remarks */
  closingSection: {
    paddingTop: 12,
    borderTopWidth: 0.75,
    borderTopColor: PALETTE.rule,
  },
  closingHeading: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.45,
    textTransform: "uppercase",
    marginBottom: 5,
  },
  narrationBody: {
    fontSize: 8.6,
    color: PALETTE.body,
    lineHeight: 1.45,
  },
  remarksNote: {
    fontSize: 8.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
    marginTop: 5,
    lineHeight: 1.38,
  },
  voidNotice: {
    marginTop: 6,
    paddingLeft: 8,
    borderLeftWidth: 2,
    borderLeftColor: PALETTE.dangerDot,
    paddingVertical: 2,
  },
  voidNoticeText: {
    fontSize: 8.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.danger,
  },

  /* Signatures */
  sigRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 22,
  },
  sigBlock: {
    width: 190,
  },
  sigBlockRight: {
    width: 190,
    alignItems: "flex-end",
  },
  sigLine: {
    width: "100%",
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.body,
    height: 26,
    marginBottom: 4.5,
  },
  sigName: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  sigRole: {
    fontSize: 7.8,
    color: PALETTE.muted,
    marginTop: 1.5,
  },

  /* Footer */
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
    marginBottom: 3,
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
  footerDisclaimer: {
    fontSize: 7.5,
    color: PALETTE.muted,
    lineHeight: 1.3,
  },
});

/* ============================================================================
 * 2. COMPACT DUAL-COPY RECEIPT (Client Copy + Developer Copy on 1 A4 Sheet)
 *    Same borderless corporate visual system — zero outer boxes or web pills.
 * ========================================================================== */
const dualStyles = StyleSheet.create({
  page: {
    paddingTop: 18,
    paddingBottom: 16,
    paddingHorizontal: 32,
    fontFamily: "Helvetica",
    fontSize: 8,
    color: PALETTE.ink,
    backgroundColor: PALETTE.white,
  },
  halfWrap: {
    paddingVertical: 2,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingBottom: 6,
    borderBottomWidth: 1.25,
    borderBottomColor: PALETTE.navy,
  },
  brandLeft: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: "60%",
  },
  brandLogo: {
    width: 26,
    height: 30,
    objectFit: "contain",
    marginRight: 8,
  },
  projectName: {
    fontSize: 12,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.35,
  },
  legalName: {
    fontSize: 7.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.body,
    marginTop: 1,
  },
  addressLine: {
    fontSize: 6.5,
    color: PALETTE.muted,
    marginTop: 1,
  },
  headerRight: {
    alignItems: "flex-end",
  },
  copyLabelText: {
    fontSize: 6.8,
    color: PALETTE.muted,
    marginBottom: 2,
  },
  docTitle: {
    fontSize: 15,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.25,
  },

  /* Metadata Band */
  metaBand: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 5.5,
    borderBottomWidth: 0.65,
    borderBottomColor: PALETTE.rule,
    marginBottom: 7,
  },
  metaCell: {
    flex: 1,
    paddingRight: 8,
  },
  metaCellStatus: {
    width: 92,
    alignItems: "flex-end",
  },
  metaLabel: {
    fontSize: 6.7,
    color: PALETTE.muted,
    marginBottom: 1.5,
  },
  metaValue: {
    fontSize: 8.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  statusTag: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 2,
  },
  statusDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginRight: 4,
  },
  statusText: {
    fontSize: 7.2,
    fontFamily: "Helvetica-Bold",
  },

  /* Allottee + Amount Received Split */
  topSplit: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "stretch",
    gap: 16,
    paddingBottom: 7,
    borderBottomWidth: 0.65,
    borderBottomColor: PALETTE.rule,
    marginBottom: 7,
  },
  allotteeCol: {
    flex: 1.2,
  },
  subHeading: {
    fontSize: 7.4,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
    letterSpacing: 0.45,
    textTransform: "uppercase",
    marginBottom: 3.5,
  },
  clientName: {
    fontSize: 9.8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  clientRelation: {
    fontSize: 7.6,
    color: PALETTE.body,
    marginTop: 1,
    marginBottom: 4,
  },
  kvRow: {
    flexDirection: "row",
    marginBottom: 2,
  },
  kvLabel: {
    width: 62,
    fontSize: 7.3,
    color: PALETTE.muted,
  },
  kvValue: {
    flex: 1,
    fontSize: 7.6,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  amountPanel: {
    width: 210,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderTopWidth: 1.75,
    justifyContent: "space-between",
  },
  amountLabel: {
    fontSize: 7.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.muted,
    marginBottom: 2.5,
  },
  amountFigure: {
    fontFamily: "Helvetica-Bold",
    letterSpacing: -0.2,
    lineHeight: 1.1,
  },
  amountDivider: {
    borderBottomWidth: 0.5,
    marginVertical: 4.5,
  },
  wordsLabel: {
    fontSize: 6.6,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.muted,
    marginBottom: 1.5,
  },
  wordsValue: {
    fontSize: 7.3,
    fontFamily: "Helvetica",
    color: PALETTE.ink,
    lineHeight: 1.3,
    textAlign: "left",
  },

  /* Property & Account Summary */
  summarySection: {
    marginBottom: 7,
  },
  summaryGridRow: {
    flexDirection: "row",
    paddingVertical: 1,
  },
  summaryGridDivider: {
    borderBottomWidth: 0.5,
    borderBottomColor: PALETTE.ruleSoft,
    marginVertical: 4.5,
  },
  summaryCell: {
    flex: 1,
    paddingRight: 8,
  },
  summaryCellLast: {
    flex: 1,
  },
  summaryLabel: {
    fontSize: 6.7,
    color: PALETTE.muted,
    marginBottom: 1.5,
  },
  summaryValue: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  summaryValueUnit: {
    fontSize: 8.6,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },

  /* Compact Payment Details Table */
  tableWrap: {
    marginBottom: 7,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: PALETTE.iceBg,
    borderTopWidth: 0.85,
    borderTopColor: PALETTE.navy,
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.navy,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  th: {
    fontSize: 7.2,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.navy,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 5,
    paddingHorizontal: 6,
    borderBottomWidth: 0.75,
    borderBottomColor: PALETTE.rule,
    alignItems: "flex-start",
  },
  colDesc: { width: "29%", paddingRight: 6 },
  colMode: { width: "16%", paddingRight: 6 },
  colBank: { width: "22%", paddingRight: 6 },
  colInstrument: { width: "17%", paddingRight: 6 },
  colAmount: { width: "16%", textAlign: "right" },
  cellTitle: {
    fontSize: 7.8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  cellBody: {
    fontSize: 7.5,
    color: PALETTE.body,
  },
  cellAmount: {
    fontSize: 7.9,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },

  /* Acknowledgment + Signatures */
  narrationLine: {
    fontSize: 7.4,
    color: PALETTE.body,
    lineHeight: 1.35,
    marginBottom: 4,
  },
  voidInline: {
    fontSize: 7.4,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.danger,
    marginBottom: 3,
  },
  sigRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 8,
    marginBottom: 5,
  },
  sigBlock: {
    width: 165,
  },
  sigBlockRight: {
    width: 165,
    alignItems: "flex-end",
  },
  sigLine: {
    width: "100%",
    borderBottomWidth: 0.7,
    borderBottomColor: PALETTE.body,
    height: 16,
    marginBottom: 3,
  },
  sigName: {
    fontSize: 7.8,
    fontFamily: "Helvetica-Bold",
    color: PALETTE.ink,
  },
  sigRole: {
    fontSize: 6.7,
    color: PALETTE.muted,
    marginTop: 1,
  },
  disclaimer: {
    fontSize: 6.5,
    color: PALETTE.muted,
    borderTopWidth: 0.5,
    borderTopColor: PALETTE.ruleSoft,
    paddingTop: 4,
  },

  /* Dashed Cut Line between Copies */
  cutDividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 10,
  },
  cutLine: {
    flex: 1,
    borderBottomWidth: 0.85,
    borderBottomColor: PALETTE.faint,
    borderStyle: "dashed",
  },
  cutLabel: {
    fontSize: 6.6,
    color: PALETTE.muted,
    paddingHorizontal: 8,
    letterSpacing: 0.45,
    textTransform: "uppercase",
  },
});

function computeReceiptMetrics(data: VoucherPdfData) {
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

  const isVoided = data.stamp.code === "VOIDED" || data.stamp.code === "CANCELLED";
  const isCash = (data.paymentMethod || "").toUpperCase() === "CASH";
  const methodLabel = formatPaymentMethodLabel(data.paymentMethod);
  const channelLabel = data.bankName?.trim() || (isCash ? "Cash Counter" : "—");
  const instrumentLabel = data.instrumentNo?.trim() || "—";

  const amountPaisa = safePaisa(data.amountPkr);
  const surchargePaisa = safePaisa(data.surchargePkr);
  const hasSurcharge = surchargePaisa > 0n && surchargePaisa < amountPaisa;
  const principalPaisa = hasSurcharge ? amountPaisa - surchargePaisa : amountPaisa;

  const contractTotalPaisa = safePaisa(data.contractTotalPkr);
  const contractPaidPaisa = safePaisa(data.contractPaidPkr);
  const hasContractSummary = contractTotalPaisa > 0n;
  const hasRemainingOnly =
    !hasContractSummary &&
    Boolean(data.remainingBalancePkr && data.remainingBalancePkr.trim());
  const progressPct = hasContractSummary
    ? Math.min(100, Number((contractPaidPaisa * 100n) / contractTotalPaisa))
    : 0;

  const formattedAmount = formatPkr(data.amountPkr);
  const fullAmountFontSize =
    formattedAmount.length > 15 ? 19 : formattedAmount.length > 12 ? 22 : 24;
  const dualAmountFontSize =
    formattedAmount.length > 15 ? 14 : formattedAmount.length > 12 ? 16 : 18;

  const amountHeadingText = isVoided
    ? data.stamp.code === "VOIDED"
      ? "Voided receipt (PKR)"
      : "Cancelled receipt (PKR)"
    : "Amount received (PKR)";

  const amountSubText = isVoided
    ? data.stamp.code === "VOIDED"
      ? "Receipt voided — not valid"
      : "Receipt cancelled"
    : data.paymentMethod
      ? `Received via ${methodLabel}`
      : "Payment acknowledged";

  const propertyMetaLine = [
    data.paymentPlan ? `Plan: ${formatPlanLabel(data.paymentPlan)}` : null,
    data.applicationFormNo ? `Form #${data.applicationFormNo}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");

  return {
    tone,
    projectName,
    legalName,
    address,
    clientHeading,
    relationLine,
    isVoided,
    isCash,
    methodLabel,
    channelLabel,
    instrumentLabel,
    surchargePaisa,
    hasSurcharge,
    principalPaisa,
    hasContractSummary,
    hasRemainingOnly,
    progressPct,
    formattedAmount,
    fullAmountFontSize,
    dualAmountFontSize,
    amountHeadingText,
    amountSubText,
    propertyMetaLine,
  };
}

function ReceiptFullPage({
  data,
  copyLabel,
}: {
  data: VoucherPdfData;
  copyLabel: "Client Copy" | "Developer Copy";
}) {
  const m = computeReceiptMetrics(data);

  return (
    <Page size="A4" style={fullStyles.page}>
      {/* 1. Header */}
      <View style={fullStyles.headerRow}>
        <View style={fullStyles.brandLeft}>
          <Image src={SARDARS_MALL_MARK_DATA_URL} style={fullStyles.brandLogo} />
          <View>
            <Text style={fullStyles.projectName}>{m.projectName.toUpperCase()}</Text>
            <Text style={fullStyles.legalName}>{m.legalName}</Text>
            <Text style={fullStyles.addressLine}>{m.address}</Text>
          </View>
        </View>
        <View style={fullStyles.headerRight}>
          <Text style={fullStyles.copyLabelText}>
            {copyLabel === "Client Copy" ? "Client Copy" : "Developer / Office Copy"}
          </Text>
          <Text style={fullStyles.docTitle}>PAYMENT RECEIPT</Text>
          <Text style={fullStyles.docSubtitle}>Official Payment Acknowledgment</Text>
        </View>
      </View>

      {/* 2. Receipt Details */}
      <View style={fullStyles.metaBand}>
        <View style={[fullStyles.metaCell, { flex: 1.25 }]}>
          <Text style={fullStyles.metaLabel}>Receipt number</Text>
          <Text style={[fullStyles.metaValue, { color: PALETTE.navy }]}>
            {data.voucherNo}
          </Text>
        </View>

        <View style={[fullStyles.metaCell, { flex: 1.2 }]}>
          <Text style={fullStyles.metaLabel}>Booking reference</Text>
          <Text style={fullStyles.metaValue}>{data.bookingRef || "—"}</Text>
          {data.registrationNo ? (
            <Text style={fullStyles.metaSub}>Reg: {data.registrationNo}</Text>
          ) : null}
        </View>

        <View style={[fullStyles.metaCell, { flex: 0.9 }]}>
          <Text style={fullStyles.metaLabel}>Payment date</Text>
          <Text style={fullStyles.metaValue}>{formatVoucherDate(data.issueDate)}</Text>
        </View>

        <View style={[fullStyles.metaCell, { flex: 1 }]}>
          <Text style={fullStyles.metaLabel}>Payment mode</Text>
          <Text style={fullStyles.metaValue}>{m.methodLabel}</Text>
        </View>

        <View style={fullStyles.metaCellStatus}>
          <Text style={fullStyles.metaLabel}>Status</Text>
          <View style={[fullStyles.statusTag, { backgroundColor: m.tone.bg }]}>
            <View style={[fullStyles.statusDot, { backgroundColor: m.tone.dot }]} />
            <Text style={[fullStyles.statusText, { color: m.tone.text }]}>
              {formatStatusLabel(data.stamp)}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Received From & Amount Received */}
      <View style={fullStyles.topSplit}>
        <View style={fullStyles.allotteeCol}>
          <Text style={fullStyles.subSectionHeading}>Received From</Text>
          <Text style={fullStyles.clientName}>{m.clientHeading}</Text>
          {m.relationLine ? (
            <Text style={fullStyles.clientRelation}>{m.relationLine}</Text>
          ) : (
            <View style={{ height: 6 }} />
          )}

          <View style={fullStyles.kvRow}>
            <Text style={fullStyles.kvLabel}>CNIC / ID</Text>
            <Text style={fullStyles.kvValue}>{data.clientCnic || "—"}</Text>
          </View>
          <View style={fullStyles.kvRow}>
            <Text style={fullStyles.kvLabel}>Contact</Text>
            <Text style={fullStyles.kvValue}>{data.clientPhone || "—"}</Text>
          </View>
          {data.clientEmail ? (
            <View style={fullStyles.kvRow}>
              <Text style={fullStyles.kvLabel}>Email</Text>
              <Text style={fullStyles.kvValueRegular}>{data.clientEmail}</Text>
            </View>
          ) : null}
          {data.clientAddress ? (
            <View style={fullStyles.kvRow}>
              <Text style={fullStyles.kvLabel}>Address</Text>
              <Text style={fullStyles.kvValueRegular}>{data.clientAddress}</Text>
            </View>
          ) : null}

          <View style={fullStyles.receivedForRow}>
            <Text style={fullStyles.kvLabel}>Received for</Text>
            <Text style={fullStyles.receivedForValue}>{data.paymentTypeLabel}</Text>
          </View>
        </View>

        <View
          style={[
            fullStyles.amountPanel,
            {
              backgroundColor: m.tone.bg,
              borderTopColor: m.tone.accent,
            },
          ]}
        >
          <View>
            <Text style={fullStyles.amountLabel}>{m.amountHeadingText}</Text>
            <Text
              style={[
                fullStyles.amountFigure,
                {
                  fontSize: m.fullAmountFontSize,
                  color: m.isVoided ? PALETTE.danger : m.tone.text,
                  textDecoration: m.isVoided ? "line-through" : "none",
                },
              ]}
            >
              {m.formattedAmount}
            </Text>
            <Text style={[fullStyles.amountSubLine, { color: m.tone.text }]}>
              {m.amountSubText}
            </Text>
          </View>

          <View>
            <View
              style={[fullStyles.amountDivider, { borderBottomColor: m.tone.rule }]}
            />
            <Text style={fullStyles.wordsLabel}>Amount in words</Text>
            <Text style={fullStyles.wordsValue}>{pkrToWords(data.amountPkr)}</Text>
          </View>
        </View>
      </View>

      {/* 4. Property & Account Summary */}
      <View style={fullStyles.propertySection} wrap={false}>
        <View style={fullStyles.sectionHeadingRow}>
          <Text style={fullStyles.sectionHeading}>Property &amp; Account Summary</Text>
          {m.propertyMetaLine ? (
            <Text style={fullStyles.sectionHeadingMeta}>{m.propertyMetaLine}</Text>
          ) : null}
        </View>

        <View style={fullStyles.summaryGridRow}>
          <View style={fullStyles.summaryCell}>
            <Text style={fullStyles.summaryLabel}>Unit number</Text>
            <Text style={fullStyles.summaryValueUnit}>{data.unitCode}</Text>
          </View>
          <View style={fullStyles.summaryCell}>
            <Text style={fullStyles.summaryLabel}>Floor</Text>
            <Text style={fullStyles.summaryValue}>{data.floorName}</Text>
          </View>
          <View style={fullStyles.summaryCell}>
            <Text style={fullStyles.summaryLabel}>Unit category</Text>
            <Text style={fullStyles.summaryValue}>{data.unitType}</Text>
          </View>
          <View style={fullStyles.summaryCellLast}>
            <Text style={fullStyles.summaryLabel}>Pricing area</Text>
            <Text style={fullStyles.summaryValue}>{formatArea(data.areaSqft)}</Text>
          </View>
        </View>

        {m.hasContractSummary ? (
          <>
            <View style={fullStyles.summaryGridDivider} />
            <View style={fullStyles.summaryGridRow}>
              <View style={fullStyles.summaryCell}>
                <Text style={fullStyles.summaryLabel}>Contract net price</Text>
                <Text style={fullStyles.summaryValue}>
                  {formatPkr(data.contractTotalPkr!)}
                </Text>
              </View>
              <View style={fullStyles.summaryCell}>
                <Text style={fullStyles.summaryLabel}>Total paid to date</Text>
                <Text style={[fullStyles.summaryValue, { color: PALETTE.success }]}>
                  {formatPkr(data.contractPaidPkr || "0")}
                </Text>
              </View>
              <View style={fullStyles.summaryCell}>
                <Text style={fullStyles.summaryLabel}>Outstanding contract balance</Text>
                <Text style={[fullStyles.summaryValue, { color: PALETTE.navy }]}>
                  {formatPkr(data.remainingBalancePkr || "0")}
                </Text>
              </View>
              <View style={fullStyles.summaryCellLast}>
                <Text style={fullStyles.summaryLabel}>Settlement progress</Text>
                <Text style={fullStyles.summaryValue}>{m.progressPct}% paid</Text>
              </View>
            </View>
          </>
        ) : m.hasRemainingOnly ? (
          <>
            <View style={fullStyles.summaryGridDivider} />
            <View style={fullStyles.summaryGridRow}>
              <View style={fullStyles.summaryCellLast}>
                <Text style={fullStyles.summaryLabel}>Outstanding contract balance</Text>
                <Text style={[fullStyles.summaryValue, { color: PALETTE.navy }]}>
                  {formatPkr(data.remainingBalancePkr!)}
                </Text>
              </View>
            </View>
          </>
        ) : null}
      </View>

      {/* 5. Payment Details */}
      <View style={fullStyles.statementSection} wrap={false}>
        <View style={fullStyles.sectionHeadingRowPlain}>
          <Text style={fullStyles.sectionHeading}>Payment Details</Text>
          <Text style={fullStyles.sectionHeadingMeta}>
            Amounts in Pakistani Rupees (PKR)
          </Text>
        </View>

        <View style={fullStyles.tableHeader}>
          <Text style={[fullStyles.th, fullStyles.colDesc]}>Description</Text>
          <Text style={[fullStyles.th, fullStyles.colMode]}>Payment mode</Text>
          <Text style={[fullStyles.th, fullStyles.colBank]}>Bank / Channel</Text>
          <Text style={[fullStyles.th, fullStyles.colInstrument]}>Instrument / Ref</Text>
          <Text style={[fullStyles.th, fullStyles.colAmount]}>Amount</Text>
        </View>

        <View style={fullStyles.tableRow}>
          <View style={fullStyles.colDesc}>
            <Text style={fullStyles.cellTitle}>{data.paymentTypeLabel}</Text>
            {m.hasSurcharge ? (
              <Text style={fullStyles.cellSub}>
                Principal{" "}
                {formatPkr(formatDecimal(m.principalPaisa)).replace("Rs ", "Rs\u00A0")} ·
                Surcharge{" "}
                {formatPkr(formatDecimal(m.surchargePaisa)).replace("Rs ", "Rs\u00A0")}
              </Text>
            ) : null}
          </View>
          <Text style={[fullStyles.cellBody, fullStyles.colMode]}>{m.methodLabel}</Text>
          <Text style={[fullStyles.cellBody, fullStyles.colBank]}>{m.channelLabel}</Text>
          <Text style={[fullStyles.cellBody, fullStyles.colInstrument]}>
            {m.instrumentLabel}
          </Text>
          <Text style={[fullStyles.cellAmount, fullStyles.colAmount]}>
            {m.formattedAmount}
          </Text>
        </View>

        {/* Verification Summary + Totals Waterfall */}
        <View style={fullStyles.statementFooterSplit}>
          <View style={fullStyles.verifyCol}>
            <Text style={fullStyles.verifyHeading}>Payment verification</Text>
            <View style={fullStyles.policyRow}>
              <Text style={fullStyles.policyLabel}>Receipt status</Text>
              <Text style={[fullStyles.policyValueBold, { color: m.tone.text }]}>
                {formatStatusLabel(data.stamp)}
              </Text>
            </View>
            <View style={fullStyles.policyRow}>
              <Text style={fullStyles.policyLabel}>Payment channel</Text>
              <Text style={fullStyles.policyValue}>{m.channelLabel}</Text>
            </View>
            <View style={fullStyles.policyRow}>
              <Text style={fullStyles.policyLabel}>Instrument reference</Text>
              <Text style={fullStyles.policyValue}>{m.instrumentLabel}</Text>
            </View>
            <View style={fullStyles.policyRow}>
              <Text style={fullStyles.policyLabel}>Clearance terms</Text>
              <Text style={fullStyles.policyValue}>
                {m.isCash
                  ? "Cash received at Accounts Office."
                  : "Subject to bank clearance and realization."}
              </Text>
            </View>
          </View>

          <View style={fullStyles.totalsCol}>
            <View style={fullStyles.totalsRow}>
              <Text style={fullStyles.totalsLabel}>Principal received</Text>
              <Text style={fullStyles.totalsVal}>
                {formatPkr(formatDecimal(m.principalPaisa))}
              </Text>
            </View>
            {m.hasSurcharge ? (
              <View style={fullStyles.totalsRow}>
                <Text style={fullStyles.totalsLabel}>Late surcharge received</Text>
                <Text style={[fullStyles.totalsVal, { color: PALETTE.danger }]}>
                  {formatPkr(formatDecimal(m.surchargePaisa))}
                </Text>
              </View>
            ) : null}
            <View
              style={[
                fullStyles.totalsGrandRow,
                {
                  backgroundColor: m.tone.bg,
                  borderTopColor: m.tone.accent,
                  borderBottomColor: m.tone.accent,
                },
              ]}
            >
              <Text style={[fullStyles.totalsGrandLabel, { color: m.tone.text }]}>
                {m.isVoided ? "Voided Amount" : "Total Received"}
              </Text>
              <Text
                style={[
                  fullStyles.totalsGrandVal,
                  {
                    color: m.tone.text,
                    textDecoration: m.isVoided ? "line-through" : "none",
                  },
                ]}
              >
                {m.formattedAmount}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* 6. Acknowledgment & Remarks */}
      <View style={fullStyles.closingSection} wrap={false}>
        <Text style={fullStyles.closingHeading}>Acknowledgment &amp; Remarks</Text>
        <Text style={fullStyles.narrationBody}>{data.narration}</Text>
        {data.notes ? (
          <Text style={fullStyles.remarksNote}>Note: {data.notes}</Text>
        ) : null}
        {data.voidReason ? (
          <View style={fullStyles.voidNotice}>
            <Text style={fullStyles.voidNoticeText}>Voided: {data.voidReason}</Text>
          </View>
        ) : null}
      </View>

      {/* Authorized Signatures */}
      <View style={fullStyles.sigRow} wrap={false}>
        <View style={fullStyles.sigBlock}>
          <View style={fullStyles.sigLine} />
          <Text style={fullStyles.sigName}>
            {data.preparedBy || "Accounts Department"}
          </Text>
          <Text style={fullStyles.sigRole}>Received / Prepared by</Text>
        </View>

        <View style={fullStyles.sigBlockRight}>
          <View style={fullStyles.sigLine} />
          <Text style={fullStyles.sigName}>
            {data.signatoryName || "Authorized Signatory"}
          </Text>
          <Text style={fullStyles.sigRole}>
            {data.signatoryDesignation || m.legalName}
          </Text>
        </View>
      </View>

      {/* Pinned Footer */}
      <View style={fullStyles.footer} fixed>
        <View style={fullStyles.footerTopRow}>
          <Text style={fullStyles.footerBrand}>
            {m.projectName} | {m.legalName}
          </Text>
          <Text style={fullStyles.footerRef}>
            {data.voucherNo} · {copyLabel}
          </Text>
        </View>
        <Text style={fullStyles.footerDisclaimer}>
          Computer-generated official payment receipt issued by Sardar&apos;s Mall ERP.
          Cheque, pay order, and transfer payments are subject to bank realization.
        </Text>
      </View>
    </Page>
  );
}

function ReceiptDualHalf({
  data,
  copyLabel,
}: {
  data: VoucherPdfData;
  copyLabel: "Client Copy" | "Developer Copy";
}) {
  const m = computeReceiptMetrics(data);

  return (
    <View style={dualStyles.halfWrap} wrap={false}>
      {/* 1. Header */}
      <View style={dualStyles.headerRow}>
        <View style={dualStyles.brandLeft}>
          <Image src={SARDARS_MALL_MARK_DATA_URL} style={dualStyles.brandLogo} />
          <View>
            <Text style={dualStyles.projectName}>{m.projectName.toUpperCase()}</Text>
            <Text style={dualStyles.legalName}>{m.legalName}</Text>
            <Text style={dualStyles.addressLine}>{m.address}</Text>
          </View>
        </View>
        <View style={dualStyles.headerRight}>
          <Text style={dualStyles.copyLabelText}>
            {copyLabel === "Client Copy" ? "Client Copy" : "Developer / Office Copy"}
          </Text>
          <Text style={dualStyles.docTitle}>PAYMENT RECEIPT</Text>
        </View>
      </View>

      {/* 2. Metadata Band */}
      <View style={dualStyles.metaBand}>
        <View style={[dualStyles.metaCell, { flex: 1.25 }]}>
          <Text style={dualStyles.metaLabel}>Receipt number</Text>
          <Text style={[dualStyles.metaValue, { color: PALETTE.navy }]}>
            {data.voucherNo}
          </Text>
        </View>
        <View style={[dualStyles.metaCell, { flex: 1.15 }]}>
          <Text style={dualStyles.metaLabel}>Booking reference</Text>
          <Text style={dualStyles.metaValue}>{data.bookingRef || "—"}</Text>
        </View>
        <View style={[dualStyles.metaCell, { flex: 0.9 }]}>
          <Text style={dualStyles.metaLabel}>Payment date</Text>
          <Text style={dualStyles.metaValue}>{formatVoucherDate(data.issueDate)}</Text>
        </View>
        <View style={[dualStyles.metaCell, { flex: 0.95 }]}>
          <Text style={dualStyles.metaLabel}>Payment mode</Text>
          <Text style={dualStyles.metaValue}>{m.methodLabel}</Text>
        </View>
        <View style={dualStyles.metaCellStatus}>
          <Text style={dualStyles.metaLabel}>Status</Text>
          <View style={[dualStyles.statusTag, { backgroundColor: m.tone.bg }]}>
            <View style={[dualStyles.statusDot, { backgroundColor: m.tone.dot }]} />
            <Text style={[dualStyles.statusText, { color: m.tone.text }]}>
              {formatStatusLabel(data.stamp)}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Received From & Amount Received */}
      <View style={dualStyles.topSplit}>
        <View style={dualStyles.allotteeCol}>
          <Text style={dualStyles.subHeading}>Received From</Text>
          <Text style={dualStyles.clientName}>{m.clientHeading}</Text>
          {m.relationLine ? (
            <Text style={dualStyles.clientRelation}>{m.relationLine}</Text>
          ) : (
            <View style={{ height: 3 }} />
          )}
          <View style={dualStyles.kvRow}>
            <Text style={dualStyles.kvLabel}>CNIC / ID</Text>
            <Text style={dualStyles.kvValue}>{data.clientCnic || "—"}</Text>
          </View>
          <View style={dualStyles.kvRow}>
            <Text style={dualStyles.kvLabel}>Contact</Text>
            <Text style={dualStyles.kvValue}>{data.clientPhone || "—"}</Text>
          </View>
          <View style={dualStyles.kvRow}>
            <Text style={dualStyles.kvLabel}>Received for</Text>
            <Text style={[dualStyles.kvValue, { color: PALETTE.navy }]}>
              {data.paymentTypeLabel}
            </Text>
          </View>
        </View>

        <View
          style={[
            dualStyles.amountPanel,
            {
              backgroundColor: m.tone.bg,
              borderTopColor: m.tone.accent,
            },
          ]}
        >
          <View>
            <Text style={dualStyles.amountLabel}>{m.amountHeadingText}</Text>
            <Text
              style={[
                dualStyles.amountFigure,
                {
                  fontSize: m.dualAmountFontSize,
                  color: m.isVoided ? PALETTE.danger : m.tone.text,
                  textDecoration: m.isVoided ? "line-through" : "none",
                },
              ]}
            >
              {m.formattedAmount}
            </Text>
          </View>
          <View>
            <View
              style={[dualStyles.amountDivider, { borderBottomColor: m.tone.rule }]}
            />
            <Text style={dualStyles.wordsLabel}>Amount in words</Text>
            <Text style={dualStyles.wordsValue}>{pkrToWords(data.amountPkr)}</Text>
          </View>
        </View>
      </View>

      {/* 4. Property & Account Summary */}
      <View style={dualStyles.summarySection}>
        <View style={dualStyles.summaryGridRow}>
          <View style={dualStyles.summaryCell}>
            <Text style={dualStyles.summaryLabel}>Unit number</Text>
            <Text style={dualStyles.summaryValueUnit}>{data.unitCode}</Text>
          </View>
          <View style={dualStyles.summaryCell}>
            <Text style={dualStyles.summaryLabel}>Floor</Text>
            <Text style={dualStyles.summaryValue}>{data.floorName}</Text>
          </View>
          <View style={dualStyles.summaryCell}>
            <Text style={dualStyles.summaryLabel}>Unit category</Text>
            <Text style={dualStyles.summaryValue}>{data.unitType}</Text>
          </View>
          <View style={dualStyles.summaryCellLast}>
            <Text style={dualStyles.summaryLabel}>Pricing area</Text>
            <Text style={dualStyles.summaryValue}>{formatArea(data.areaSqft)}</Text>
          </View>
        </View>

        {m.hasContractSummary ? (
          <>
            <View style={dualStyles.summaryGridDivider} />
            <View style={dualStyles.summaryGridRow}>
              <View style={dualStyles.summaryCell}>
                <Text style={dualStyles.summaryLabel}>Contract net price</Text>
                <Text style={dualStyles.summaryValue}>
                  {formatPkr(data.contractTotalPkr!)}
                </Text>
              </View>
              <View style={dualStyles.summaryCell}>
                <Text style={dualStyles.summaryLabel}>Total paid to date</Text>
                <Text style={[dualStyles.summaryValue, { color: PALETTE.success }]}>
                  {formatPkr(data.contractPaidPkr || "0")}
                </Text>
              </View>
              <View style={dualStyles.summaryCell}>
                <Text style={dualStyles.summaryLabel}>Outstanding contract balance</Text>
                <Text style={[dualStyles.summaryValue, { color: PALETTE.navy }]}>
                  {formatPkr(data.remainingBalancePkr || "0")}
                </Text>
              </View>
              <View style={dualStyles.summaryCellLast}>
                <Text style={dualStyles.summaryLabel}>Settlement progress</Text>
                <Text style={dualStyles.summaryValue}>{m.progressPct}% paid</Text>
              </View>
            </View>
          </>
        ) : m.hasRemainingOnly ? (
          <>
            <View style={dualStyles.summaryGridDivider} />
            <View style={dualStyles.summaryGridRow}>
              <View style={dualStyles.summaryCellLast}>
                <Text style={dualStyles.summaryLabel}>Outstanding contract balance</Text>
                <Text style={[dualStyles.summaryValue, { color: PALETTE.navy }]}>
                  {formatPkr(data.remainingBalancePkr!)}
                </Text>
              </View>
            </View>
          </>
        ) : null}
      </View>

      {/* 5. Compact Payment Details Row */}
      <View style={dualStyles.tableWrap}>
        <View style={dualStyles.tableHeader}>
          <Text style={[dualStyles.th, dualStyles.colDesc]}>Description</Text>
          <Text style={[dualStyles.th, dualStyles.colMode]}>Payment mode</Text>
          <Text style={[dualStyles.th, dualStyles.colBank]}>Bank / Channel</Text>
          <Text style={[dualStyles.th, dualStyles.colInstrument]}>Instrument / Ref</Text>
          <Text style={[dualStyles.th, dualStyles.colAmount]}>Amount</Text>
        </View>
        <View style={dualStyles.tableRow}>
          <Text style={[dualStyles.cellTitle, dualStyles.colDesc]}>
            {data.paymentTypeLabel}
          </Text>
          <Text style={[dualStyles.cellBody, dualStyles.colMode]}>{m.methodLabel}</Text>
          <Text style={[dualStyles.cellBody, dualStyles.colBank]}>{m.channelLabel}</Text>
          <Text style={[dualStyles.cellBody, dualStyles.colInstrument]}>
            {m.instrumentLabel}
          </Text>
          <Text style={[dualStyles.cellAmount, dualStyles.colAmount]}>
            {m.formattedAmount}
          </Text>
        </View>
      </View>

      {/* 6. Acknowledgment & Signatures */}
      {data.voidReason ? (
        <Text style={dualStyles.voidInline}>Voided: {data.voidReason}</Text>
      ) : null}
      <Text style={dualStyles.narrationLine}>
        {data.narration}
        {data.notes ? `  ·  Note: ${data.notes}` : ""}
      </Text>

      <View style={dualStyles.sigRow}>
        <View style={dualStyles.sigBlock}>
          <View style={dualStyles.sigLine} />
          <Text style={dualStyles.sigName}>
            {data.preparedBy || "Accounts Department"}
          </Text>
          <Text style={dualStyles.sigRole}>Received / Prepared by</Text>
        </View>

        <View style={dualStyles.sigBlockRight}>
          <View style={dualStyles.sigLine} />
          <Text style={dualStyles.sigName}>
            {data.signatoryName || "Authorized Signatory"}
          </Text>
          <Text style={dualStyles.sigRole}>
            {data.signatoryDesignation || m.legalName}
          </Text>
        </View>
      </View>

      <Text style={dualStyles.disclaimer}>
        Computer-generated official receipt issued by Sardar&apos;s Mall ERP. Cheque, pay
        order &amp; transfer payments are subject to bank realization.
      </Text>
    </View>
  );
}

export function VoucherPdfDocument({
  data,
  copyMode = "dual",
}: {
  data: VoucherPdfData;
  copyMode?: VoucherCopyMode;
}) {
  if (data.kind === "INVOICE") {
    return <InvoicePdfDocument data={data} copyMode={copyMode} />;
  }

  const docTitle = `Payment Receipt ${data.voucherNo}`;

  if (copyMode === "client") {
    return (
      <Document title={docTitle} author={COMPANY_LEGAL_NAME}>
        <ReceiptFullPage data={data} copyLabel="Client Copy" />
      </Document>
    );
  }

  return (
    <Document title={docTitle} author={COMPANY_LEGAL_NAME}>
      <Page size="A4" style={dualStyles.page}>
        <ReceiptDualHalf data={data} copyLabel="Client Copy" />

        <View style={dualStyles.cutDividerRow}>
          <View style={dualStyles.cutLine} />
          <Text style={dualStyles.cutLabel}>Cut Here · Developer Copy Below</Text>
          <View style={dualStyles.cutLine} />
        </View>

        <ReceiptDualHalf data={data} copyLabel="Developer Copy" />
      </Page>
    </Document>
  );
}
