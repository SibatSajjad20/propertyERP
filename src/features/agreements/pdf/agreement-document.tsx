/* eslint-disable jsx-a11y/alt-text, react/no-unescaped-entities */
import { Fragment } from "react";
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatUnitDisplayCode } from "@/lib/area";
import { isDueDatePassed } from "@/lib/datetime";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import { AGREEMENT_CLAUSES, AGREEMENT_DEFINITIONS } from "../template";
import { ASSH_LETTERHEAD_DATA_URL } from "./letterhead-base64";

// US Legal dimensions in PDF points (8.5in x 14in = 215.9mm x 355.6mm)
export const AGREEMENT_PAGE_SIZE = "LEGAL" as const;
export const LEGAL_WIDTH_PT = 612;
export const LEGAL_HEIGHT_PT = 1008;

// Precision layout metrics measured from the official ASSH Developers (Pvt) Ltd. Legal letterhead
// (1650x2718 canvas at exact Legal aspect ratio, QR code removed):
// - Header (logo, bar, NTN/SECP line) ends at 150.9pt (53.2mm) from top -> 170pt (60.0mm) reserves ~6.7mm clear margin
// - Footer (address, email, phone, bottom bar) starts at 60.1pt (21.2mm) from bottom (y = 947.9pt) ->
//   running footer sits at top 918pt (~10.5mm above footer contacts) and body content stops at 102pt from bottom (y = 906pt)
// - Letterhead left/right visual rails sit at ~27pt -> 40pt horizontal padding centers body cleanly inside.
// Every page (including pages 1–2 and Schedules A & B) renders the digital letterhead.
export const LETTERHEAD_START_PAGE = 1;
export const LETTERHEAD_PADDING_TOP_PT = 166;
export const LETTERHEAD_PADDING_BOTTOM_PT = 100;
export const LETTERHEAD_PADDING_HORIZONTAL_PT = 40;
export const LETTERHEAD_FOOTER_TOP_PT = 918;

export interface AgreementPdfScheduleRow {
  seq: number;
  label: string;
  type: string;
  dueDate: Date | string;
  amountPkr: string;
  paidDate?: Date | string | null;
  paidAmountPkr?: string | null;
  receiptNo?: string | null;
  surchargePkr?: string | null;
  status: string;
}

export interface AgreementPdfProps {
  agreementNo: string;
  agreementDate: Date | string;
  sellerName: string;
  anticipatedCompletionDate: string;
  buyer: {
    title?: string;
    fullName: string;
    relationPrefix: string;
    relationName: string;
    cnic: string;
    nationality: string;
    address: string;
    phone: string;
    email: string;
  };
  buyers?: Array<{
    title?: string;
    fullName: string;
    relationPrefix: string;
    relationName: string;
    cnic: string;
    nationality?: string;
    address: string;
    phone?: string;
    email?: string;
  }>;
  nominees?: Array<{
    name: string;
    relationPrefix?: string;
    relationName?: string;
    relation?: string;
    cnic: string;
    nationality?: string;
    address: string;
    phone?: string;
  }>;
  nominee: {
    name: string;
    relationPrefix?: string;
    relationName?: string;
    relation?: string;
    cnic: string;
    nationality: string;
    address: string;
    phone?: string;
  } | null;
  unit: {
    unitCode: string;
    categoryName: string;
    floorName: string;
    grossAreaSqft: string;
  };
  financials: {
    totalPricePkr: string;
    bookingAmountPkr: string;
    possessionAmountPkr?: string;
    postPossessionAmountPkr?: string;
    postPossessionDueDate?: Date | string | null;
    balloonTotalAmountPkr?: string;
    tokenAdjustedAmountPkr?: string;
    plan?: string;
    downPaymentReceiptNo?: string | null;
    downPaymentPaidAt?: Date | string | null;
    downPaymentPaidAmountPkr?: string | null;
  };
  witness1Name?: string | null;
  witness2Name?: string | null;
  scheduleRows: AgreementPdfScheduleRow[];
  asOfDate?: Date;
}

const styles = StyleSheet.create({
  page: {
    paddingTop: LETTERHEAD_PADDING_TOP_PT,
    paddingBottom: LETTERHEAD_PADDING_BOTTOM_PT,
    paddingHorizontal: LETTERHEAD_PADDING_HORIZONTAL_PT,
    fontSize: 9.2,
    lineHeight: 1.24,
    color: "#111827",
    fontFamily: "Helvetica",
  },
  letterheadLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    width: LEGAL_WIDTH_PT,
    height: LEGAL_HEIGHT_PT,
  },
  letterheadImage: {
    width: LEGAL_WIDTH_PT,
    height: LEGAL_HEIGHT_PT,
    objectFit: "fill",
  },
  title: {
    fontSize: 15,
    fontFamily: "Helvetica-Bold",
    textAlign: "center",
    letterSpacing: 0.8,
    marginBottom: 4,
    color: "#0F172A",
  },
  subtitle: {
    fontSize: 9,
    textAlign: "center",
    color: "#475569",
    marginBottom: 6,
  },
  sectionHeading: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    marginTop: 6,
    marginBottom: 2,
    color: "#0F172A",
  },
  paragraph: {
    marginBottom: 2,
    textAlign: "justify",
  },
  subLine: {
    marginBottom: 1.2,
    textAlign: "justify",
  },
  bold: {
    fontFamily: "Helvetica-Bold",
  },
  table: {
    marginTop: 4,
    marginBottom: 5,
    borderWidth: 0.5,
    borderColor: "#CBD5E1",
  },
  defTable: {
    marginTop: 4,
    marginBottom: 5,
  },
  defTableRow: {
    flexDirection: "row",
    borderWidth: 0.5,
    borderColor: "#CBD5E1",
    marginTop: -0.5,
  },
  defTableHeaderRow: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    fontFamily: "Helvetica-Bold",
    borderWidth: 0.5,
    borderBottomWidth: 1,
    borderColor: "#CBD5E1",
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#CBD5E1",
  },
  tableHeader: {
    backgroundColor: "#F1F5F9",
    fontFamily: "Helvetica-Bold",
    borderBottomWidth: 1,
    borderBottomColor: "#CBD5E1",
  },
  defTermCell: {
    width: "26%",
    paddingVertical: 2.6,
    paddingHorizontal: 5,
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
    fontFamily: "Helvetica-Bold",
    fontSize: 8.3,
    lineHeight: 1.22,
  },
  defBodyCell: {
    width: "74%",
    paddingVertical: 2.6,
    paddingHorizontal: 5,
    fontSize: 8.3,
    lineHeight: 1.22,
    textAlign: "justify",
  },
  schedLabelCell: {
    width: "32%",
    paddingVertical: 3.5,
    paddingHorizontal: 5,
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
    fontFamily: "Helvetica-Bold",
    backgroundColor: "#F8FAFC",
    fontSize: 8.6,
    lineHeight: 1.25,
  },
  schedValCell: {
    width: "68%",
    paddingVertical: 3.5,
    paddingHorizontal: 5,
    fontSize: 8.6,
    lineHeight: 1.25,
  },
  schedGroupHeader: {
    backgroundColor: "#0F172A",
    color: "#FFFFFF",
    paddingVertical: 3.5,
    paddingHorizontal: 5,
    fontFamily: "Helvetica-Bold",
    fontSize: 8.8,
  },
  sigBlockWrap: {
    marginTop: 18,
  },
  sigSectionLabel: {
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
    letterSpacing: 0.4,
    color: "#0F172A",
    marginTop: 12,
    marginBottom: 2,
  },
  sigGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    marginTop: 2,
    marginBottom: 4,
  },
  sigCol: {
    width: "46%",
  },
  sigLineBox: {
    marginTop: 22,
    paddingTop: 2,
  },
  sigRule: {
    height: 0.8,
    backgroundColor: "#334155",
    marginBottom: 4,
  },
  sigLineText: {
    fontSize: 9,
  },
  sigRoleText: {
    fontSize: 8.5,
    color: "#475569",
    marginTop: 1.5,
  },
  sigWitnessHeading: {
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
    marginTop: 22,
  },
  footer: {
    position: "absolute",
    top: LETTERHEAD_FOOTER_TOP_PT,
    left: LETTERHEAD_PADDING_HORIZONTAL_PT,
    right: LETTERHEAD_PADDING_HORIZONTAL_PT,
  },
  footerRule: {
    height: 0.5,
    backgroundColor: "#CBD5E1",
    marginBottom: 4,
  },
  footerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.5,
    color: "#64748B",
  },
  payColSeq: {
    width: "3.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    textAlign: "center",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColItem: {
    width: "17.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    paddingLeft: 4,
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColDueDate: {
    width: "8.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    textAlign: "center",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColDueAmt: {
    width: "10.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    paddingRight: 4,
    textAlign: "right",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColPaidDate: {
    width: "8.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    textAlign: "center",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColPaidAmt: {
    width: "10.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    paddingRight: 4,
    textAlign: "right",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColSurcharge: {
    width: "8%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    paddingRight: 4,
    textAlign: "right",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColBalanceDue: {
    width: "10.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    paddingRight: 4,
    textAlign: "right",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColReceipt: {
    width: "13%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    textAlign: "center",
    borderRightWidth: 0.5,
    borderRightColor: "#CBD5E1",
  },
  payColStatus: {
    width: "9.5%",
    paddingVertical: 1.4,
    paddingHorizontal: 2,
    textAlign: "center",
  },
  payTableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#CBD5E1",
    fontSize: 6.5,
    lineHeight: 1.15,
  },
  payHeaderCell: {
    textAlign: "center",
    justifyContent: "center",
  },
});

function formatDateParts(date: Date | string) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) {
    return {
      day: "__",
      dayOrdinal: "__",
      month: "____",
      year: "2026",
      short: String(date),
    };
  }
  const dayNum = d.getDate();
  const v = dayNum % 100;
  const suffix =
    v >= 11 && v <= 13
      ? "th"
      : dayNum % 10 === 1
        ? "st"
        : dayNum % 10 === 2
          ? "nd"
          : dayNum % 10 === 3
            ? "rd"
            : "th";
  return {
    day: String(dayNum).padStart(2, "0"),
    dayOrdinal: `${dayNum}${suffix}`,
    month: d.toLocaleString("en-GB", { month: "long" }),
    year: String(d.getFullYear()),
    short: d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
  };
}

function buyerLine(buyer: NonNullable<AgreementPdfProps["buyers"]>[number]) {
  const title = buyer.title ? `${buyer.title.replace(/\.?$/, "")}. ` : "";
  return {
    displayName: `${title}${buyer.fullName}`,
    relation: relationLong(buyer.relationPrefix),
    relationName: buyer.relationName,
    cnic: buyer.cnic,
    address: buyer.address,
  };
}

function relationLong(prefix: string): string {
  switch (prefix.toUpperCase()) {
    case "W/O":
      return "wife of";
    case "D/O":
      return "daughter of";
    default:
      return "son of";
  }
}

function SignatureParty({ name, role }: { name: string; role: string }) {
  return (
    <View style={styles.sigCol} wrap={false}>
      <View style={styles.sigLineBox}>
        <View style={styles.sigRule} />
        <Text style={styles.sigLineText}>
          <Text style={styles.bold}>Name: </Text>
          {name}
        </Text>
      </View>
      <Text style={styles.sigRoleText}>{role}</Text>
    </View>
  );
}

function SignatureBlock({
  sellerName,
  buyerName,
  buyerNames,
  witness1Name,
  witness2Name,
}: {
  sellerName: string;
  buyerName: string;
  buyerNames?: string[];
  witness1Name?: string | null;
  witness2Name?: string | null;
}) {
  const names = buyerNames && buyerNames.length > 0 ? buyerNames : [buyerName];
  const joint = names.length > 1;
  return (
    <View style={styles.sigBlockWrap} wrap={false}>
      <Text style={styles.sigSectionLabel}>SELLER</Text>
      <View style={styles.sigGrid}>
        <SignatureParty name={sellerName} role="The Seller / Vendor" />
      </View>
      <Text style={styles.sigSectionLabel}>{joint ? "BUYERS" : "BUYER"}</Text>
      <View style={styles.sigGrid}>
        {names.map((name, idx) => (
          <SignatureParty
            key={`${name}-${idx}`}
            name={name}
            role={joint ? `Buyer / Vendee ${idx + 1}` : "The Buyer / Vendee"}
          />
        ))}
      </View>
      <Text style={styles.sigWitnessHeading}>WITNESSES</Text>
      <View style={styles.sigGrid}>
        <SignatureParty
          name={witness1Name?.trim() || "___________________________"}
          role="Witness 1"
        />
        <SignatureParty
          name={witness2Name?.trim() || "___________________________"}
          role="Witness 2"
        />
      </View>
    </View>
  );
}

function AgreementLetterhead() {
  return (
    <View style={styles.letterheadLayer} fixed>
      <Image src={ASSH_LETTERHEAD_DATA_URL} style={styles.letterheadImage} />
    </View>
  );
}

function AgreementFooter({
  agreementNo,
  unitDisplay,
}: {
  agreementNo: string;
  unitDisplay: string;
}) {
  return (
    <View style={styles.footer} fixed>
      <View style={styles.footerRule} />
      <View style={styles.footerRow}>
        <Text>{`Agreement # ${agreementNo} • ${unitDisplay} • SARDAR'S MALL`}</Text>
        <Text
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
        />
      </View>
    </View>
  );
}

function renderFormattedParagraph(text: string) {
  if (!text.includes("**")) {
    return text;
  }
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <Text key={i} style={styles.bold}>
          {part.slice(2, -2)}
        </Text>
      );
    }
    return part;
  });
}

function renderClauseParagraph(text: string, keyPrefix: string) {
  const lines = text.split("\n");
  if (lines.length === 1) {
    return (
      <Text key={keyPrefix} style={styles.paragraph} orphans={1} widows={1}>
        {renderFormattedParagraph(text)}
      </Text>
    );
  }
  return lines.map((line, idx) => (
    <Text
      key={`${keyPrefix}-${idx}`}
      style={idx === lines.length - 1 ? styles.paragraph : styles.subLine}
      orphans={1}
      widows={1}
    >
      {renderFormattedParagraph(line)}
    </Text>
  ));
}

function safeParseDecimal(value: string | null | undefined): bigint {
  if (!value) return 0n;
  try {
    return parseDecimal(value);
  } catch {
    return 0n;
  }
}

function computeAgreementScheduleBalance(
  financials: AgreementPdfProps["financials"],
  scheduleRows: AgreementPdfScheduleRow[],
  agreementDate: Date | string,
  asOfDate: Date = new Date(),
) {
  const downPaymentDuePaisa = safeParseDecimal(financials.bookingAmountPkr);
  const downPaymentPaidStr =
    financials.downPaymentPaidAmountPkr || financials.bookingAmountPkr;
  const downPaymentPaidPaisa = safeParseDecimal(downPaymentPaidStr);

  const downPaymentUnpaidPaisa =
    downPaymentDuePaisa > downPaymentPaidPaisa
      ? downPaymentDuePaisa - downPaymentPaidPaisa
      : 0n;
  const downPaymentDuePassed = isDueDatePassed(agreementDate, asOfDate);
  const downPaymentBalanceDuePaisa: bigint | null =
    downPaymentDuePassed || downPaymentUnpaidPaisa === 0n ? downPaymentUnpaidPaisa : null;

  let runningBalancePaisa = downPaymentBalanceDuePaisa ?? 0n;
  let totalPaidPaisa = downPaymentPaidPaisa;

  const scheduleRowsWithBalance = scheduleRows.map((row) => {
    const statusUpper = row.status?.toUpperCase() || "";
    const isPaid = statusUpper === "PAID";
    const isCancelled = statusUpper === "CANCELLED";
    const isOverdue = statusUpper === "OVERDUE";
    const hasPaidAmt = Boolean(row.paidAmountPkr && Number(row.paidAmountPkr) > 0);
    const duePaisa = safeParseDecimal(row.amountPkr);
    const paidPaisa = hasPaidAmt
      ? safeParseDecimal(row.paidAmountPkr)
      : isPaid
        ? duePaisa
        : 0n;

    totalPaidPaisa += paidPaisa;

    const duePassed =
      !isCancelled && (isOverdue || isDueDatePassed(row.dueDate, asOfDate));
    let balanceDuePaisa: bigint | null = null;
    if (!isCancelled && (duePassed || isPaid)) {
      const nextBal = runningBalancePaisa + (duePaisa - paidPaisa);
      runningBalancePaisa = nextBal > 0n ? nextBal : 0n;
      balanceDuePaisa = runningBalancePaisa;
    }

    return {
      ...row,
      isPaid,
      hasPaidAmt,
      balanceDuePaisa,
    };
  });

  const totalPricePaisa = safeParseDecimal(financials.totalPricePkr);
  const totalBalanceDuePaisa =
    totalPricePaisa > totalPaidPaisa ? totalPricePaisa - totalPaidPaisa : 0n;

  return {
    downPaymentBalanceDuePaisa,
    scheduleRowsWithBalance,
    totalPaidAmountPkr: formatDecimal(totalPaidPaisa),
    totalBalanceDuePkr: formatDecimal(totalBalanceDuePaisa),
  };
}

export function SalePurchaseAgreementPdf(props: AgreementPdfProps) {
  const dt = formatDateParts(props.agreementDate);
  const unitDisplay = formatUnitDisplayCode(props.unit.unitCode, props.unit.categoryName);
  const allBuyers =
    props.buyers && props.buyers.length > 0 ? props.buyers : [props.buyer];
  const isJoint = allBuyers.length > 1;
  const buyerTitle = props.buyer.title
    ? `${props.buyer.title.replace(/\.?$/, "")}. `
    : "";
  const buyerDisplayName = `${buyerTitle}${props.buyer.fullName}`;
  const isFemale =
    props.buyer.title === "Mrs" ||
    props.buyer.title === "Ms" ||
    props.buyer.relationPrefix === "W/O" ||
    props.buyer.relationPrefix === "D/O";
  const signatureNames = allBuyers.map((b) => buyerLine(b).displayName);
  const allNominees =
    props.nominees && props.nominees.length > 0
      ? props.nominees
      : props.nominee
        ? [props.nominee]
        : [];

  const {
    downPaymentBalanceDuePaisa,
    scheduleRowsWithBalance,
    totalPaidAmountPkr,
    totalBalanceDuePkr,
  } = computeAgreementScheduleBalance(
    props.financials,
    props.scheduleRows,
    props.agreementDate,
    props.asOfDate,
  );

  return (
    <Document
      title={`Sale and Purchase Agreement - ${props.agreementNo}`}
      author="M/s ASSH Developers (Private) Limited"
    >
      {/* Pages 1+: Main Agreement Body & Clauses */}
      <Page size={AGREEMENT_PAGE_SIZE} style={styles.page} wrap>
        <AgreementLetterhead />
        <Text style={[styles.title, { marginBottom: 12 }]}>
          SALE AND PURCHASE AGREEMENT
        </Text>

        <Text style={styles.paragraph}>
          This Agreement is made at Rawalpindi on this{" "}
          <Text style={styles.bold}>{dt.dayOrdinal}</Text> day of{" "}
          <Text style={styles.bold}>
            {dt.month} {dt.year}
          </Text>
        </Text>

        <Text style={[styles.bold, { marginTop: 4, marginBottom: 2.5 }]}>BETWEEN:</Text>
        <Text style={styles.paragraph}>
          <Text style={styles.bold}>{props.sellerName}</Text> (hereinafter referred to as
          the "Seller/ Vendor" which expression shall, where the context so admits, means
          and include his nominees, successors, successors-in-title, administrators, or
          assignees) The party of the First Part
        </Text>

        <Text style={[styles.bold, { marginTop: 4, marginBottom: 2.5 }]}>AND</Text>
        {isJoint ? (
          <View>
            {allBuyers.map((buyer, index) => {
              const line = buyerLine(buyer);
              return (
                <Text key={`${buyer.cnic}-${index}`} style={styles.paragraph}>
                  {index + 1}. <Text style={styles.bold}>{line.displayName}</Text>{" "}
                  {line.relation} <Text style={styles.bold}>{line.relationName}</Text>,
                  having CNIC No. <Text style={styles.bold}>{line.cnic}</Text>, Resident
                  of <Text style={styles.bold}>{line.address}</Text>
                  {index < allBuyers.length - 1 ? ", AND" : ""}
                </Text>
              );
            })}
            <Text style={styles.paragraph}>
              (hereinafter jointly and severally referred to as the "Buyers/Vendees",
              which expression shall, where the context so admits, mean and include their
              respective nominees, successors, successors-in-title, and further detailed
              as mentioned in Schedule-A), the Parties of the Second Part.
            </Text>
          </View>
        ) : (
          <Text style={styles.paragraph}>
            <Text style={styles.bold}>{buyerDisplayName}</Text>{" "}
            {relationLong(props.buyer.relationPrefix)}{" "}
            <Text style={styles.bold}>{props.buyer.relationName}</Text> having CNIC No.{" "}
            <Text style={styles.bold}>{props.buyer.cnic}</Text> Resident of{" "}
            <Text style={styles.bold}>{props.buyer.address}</Text> (hereinafter referred
            to as the "Buyer / Vendee" which expression shall, where the context so
            admits, means and include {isFemale ? "her" : "his"} nominees, successors,
            successors-in-title) and further detailed as mentioned in the Schedule-A. The
            party of the Second Part
          </Text>
        )}

        <Text style={[styles.bold, { marginTop: 4, marginBottom: 2.5 }]}>WHEREAS</Text>
        <Text style={styles.paragraph}>
          (i) The Seller/Vendor being the absolute owner is developing/constructing a
          multistory commercial, residential apartment / office building/complex known as
          M/s ASSH DEVELOPERS (PRIVATE) LIMITED Building on the Plot located at 54-C Iran
          Road, Block C, near Chandni Chowk, Rawalpindi (hereinafter referred to as the
          "PROJECT"), where the PROJECT being developed by the Seller/Vendor is known as
          the SARDAR'S MALL.
        </Text>
        <Text style={styles.paragraph}>
          {isJoint ? (
            <>
              (ii) The Buyers/Vendees have seen the plan for the PROJECT and desire to
              jointly acquire and purchase from the Seller/Vendor the{" "}
            </>
          ) : (
            <>
              (ii) The Buyer/Vendee has seen the plan for the PROJECT and desires to
              acquire and purchase from the Seller/Vendor the{" "}
            </>
          )}
          <Text style={styles.bold}>{unitDisplay}</Text> Located at{" "}
          <Text style={styles.bold}>{props.unit.floorName}</Text> (Gross Area:{" "}
          <Text style={styles.bold}>{props.unit.grossAreaSqft} sq-ft</Text>) (hereinafter
          referred to as the "Unit") as detailed in the Schedule-B.
        </Text>
        <Text style={styles.paragraph}>
          {isJoint ? (
            <>
              (iii) The Seller/Vendor has agreed to sell and the Buyers/Vendees have
              jointly agreed to buy the Unit at the under-construction PROJECT against the
              agreed consideration in installments as detailed in the Schedule-B.
            </>
          ) : (
            <>
              (iii) The Seller/Vendor has agreed to sell and the Buyer/Vendee has agreed
              to buy the Unit, at the under-construction PROJECT against the agreed
              consideration in installments as detailed in the Schedule-B.
            </>
          )}
        </Text>
        <Text style={styles.paragraph}>
          NOW, THEREFORE, the Parties, intending to be legally bound, agree to the
          following terms and conditions of this Agreement along with two Schedules
          appended hereto, which shall form an integral part of this Agreement:
        </Text>
        {isJoint ? (
          <Text style={styles.paragraph}>
            The Buyers/Vendees purchase the Unit together. Each of them is jointly and
            severally liable for the Purchase Price, the installments in Schedule-B, and
            every obligation of the Buyer/Vendee in this Agreement. A notice sent to any
            one Buyer/Vendee is notice to all of them.
          </Text>
        ) : null}

        <SignatureBlock
          sellerName={props.sellerName}
          buyerName={props.buyer.fullName}
          buyerNames={signatureNames}
          witness1Name={props.witness1Name}
          witness2Name={props.witness2Name}
        />

        <AgreementFooter agreementNo={props.agreementNo} unitDisplay={unitDisplay} />
      </Page>

      {/* Definitions & Interpretation + All 22 Clauses */}
      <Page size={AGREEMENT_PAGE_SIZE} style={styles.page} wrap>
        <AgreementLetterhead />
        <Text style={[styles.sectionHeading, { marginTop: 0 }]} minPresenceAhead={40}>
          DEFINITIONS AND INTERPRETATION
        </Text>
        <Text style={styles.paragraph} orphans={1} widows={1}>
          Unless the context otherwise requires, capitalized terms used in this Agreement
          of Sale and Purchase shall have the meanings set out below:
        </Text>

        <View style={styles.defTable}>
          <View style={styles.defTableHeaderRow} wrap={false}>
            <View style={styles.defTermCell}>
              <Text>Term</Text>
            </View>
            <View style={styles.defBodyCell}>
              <Text>Definition</Text>
            </View>
          </View>
          {AGREEMENT_DEFINITIONS.map((row) => (
            <View key={row.term} style={styles.defTableRow} wrap={false}>
              <View style={styles.defTermCell}>
                <Text>{row.term}</Text>
              </View>
              <View style={styles.defBodyCell}>
                <Text style={{ textAlign: "justify" }}>{row.definition}</Text>
              </View>
            </View>
          ))}
        </View>

        {AGREEMENT_CLAUSES.map((clause) => (
          <Fragment key={clause.number}>
            <Text style={styles.sectionHeading} minPresenceAhead={36}>
              {clause.number}. {clause.title}
            </Text>
            {clause.paragraphs.map((p, idx) =>
              renderClauseParagraph(p, `${clause.number}-${idx}`),
            )}
          </Fragment>
        ))}

        <View wrap={false}>
          <Text style={[styles.paragraph, { marginTop: 5 }]}>
            IN WITNESS WHEREOF the Parties above named have signed this Agreement in
            acceptance of its terms, in the presence of the witnesses.
          </Text>
          <SignatureBlock
            sellerName={props.sellerName}
            buyerName={props.buyer.fullName}
            buyerNames={signatureNames}
            witness1Name={props.witness1Name}
            witness2Name={props.witness2Name}
          />
        </View>

        <AgreementFooter agreementNo={props.agreementNo} unitDisplay={unitDisplay} />
      </Page>

      {/* Schedule-A: Owner Details */}
      <Page size={AGREEMENT_PAGE_SIZE} style={styles.page} wrap>
        <AgreementLetterhead />
        <Text style={styles.title}>SCHEDULE-A</Text>
        <Text style={styles.subtitle}>OWNER &amp; UNIT DETAILS</Text>

        <View style={styles.table}>
          {allBuyers.map((buyer, index) => {
            const line = buyerLine(buyer);
            return (
              <View key={`sched-buyer-${buyer.cnic}-${index}`}>
                <View style={styles.schedGroupHeader}>
                  <Text>{isJoint ? `BUYER ${index + 1}` : "BUYER"}</Text>
                </View>
                <View style={styles.tableRow} wrap={false}>
                  <View style={styles.schedLabelCell}>
                    <Text>NAME</Text>
                  </View>
                  <View style={styles.schedValCell}>
                    <Text>{line.displayName}</Text>
                  </View>
                </View>
                <View style={styles.tableRow} wrap={false}>
                  <View style={styles.schedLabelCell}>
                    <Text>S/O, D/O, W/O</Text>
                  </View>
                  <View style={styles.schedValCell}>
                    <Text>
                      {buyer.relationPrefix} {buyer.relationName}
                    </Text>
                  </View>
                </View>
                <View style={styles.tableRow} wrap={false}>
                  <View style={styles.schedLabelCell}>
                    <Text>NATIONALITY</Text>
                  </View>
                  <View style={styles.schedValCell}>
                    <Text>{buyer.nationality || props.buyer.nationality}</Text>
                  </View>
                </View>
                <View style={styles.tableRow} wrap={false}>
                  <View style={styles.schedLabelCell}>
                    <Text>CNIC NO.</Text>
                  </View>
                  <View style={styles.schedValCell}>
                    <Text>{buyer.cnic}</Text>
                  </View>
                </View>
                <View style={styles.tableRow} wrap={false}>
                  <View style={styles.schedLabelCell}>
                    <Text>MOBILE</Text>
                  </View>
                  <View style={styles.schedValCell}>
                    <Text>{buyer.phone || "—"}</Text>
                  </View>
                </View>
                <View style={styles.tableRow} wrap={false}>
                  <View style={styles.schedLabelCell}>
                    <Text>PRESENT ADDRESS</Text>
                  </View>
                  <View style={styles.schedValCell}>
                    <Text>{buyer.address}</Text>
                  </View>
                </View>
              </View>
            );
          })}

          {allNominees.map((nominee, index) => (
            <View key={`sched-nominee-${nominee.cnic}-${index}`}>
              <View style={styles.schedGroupHeader}>
                <Text>
                  {allNominees.length > 1 ? `NOMINEE OF BUYER ${index + 1}` : "NOMINEE"}
                </Text>
              </View>
              <View style={styles.tableRow} wrap={false}>
                <View style={styles.schedLabelCell}>
                  <Text>NAME</Text>
                </View>
                <View style={styles.schedValCell}>
                  <Text>{nominee.name || "—"}</Text>
                </View>
              </View>
              <View style={styles.tableRow} wrap={false}>
                <View style={styles.schedLabelCell}>
                  <Text>RELATION</Text>
                </View>
                <View style={styles.schedValCell}>
                  <Text>
                    {nominee.relationPrefix && nominee.relationName
                      ? `${nominee.relationPrefix} ${nominee.relationName}`
                      : nominee.relation || "—"}
                  </Text>
                </View>
              </View>
              <View style={styles.tableRow} wrap={false}>
                <View style={styles.schedLabelCell}>
                  <Text>NATIONALITY</Text>
                </View>
                <View style={styles.schedValCell}>
                  <Text>{nominee.nationality || "Pakistani"}</Text>
                </View>
              </View>
              <View style={styles.tableRow} wrap={false}>
                <View style={styles.schedLabelCell}>
                  <Text>CNIC NO.</Text>
                </View>
                <View style={styles.schedValCell}>
                  <Text>{nominee.cnic || "—"}</Text>
                </View>
              </View>
              <View style={styles.tableRow} wrap={false}>
                <View style={styles.schedLabelCell}>
                  <Text>PRESENT ADDRESS</Text>
                </View>
                <View style={styles.schedValCell}>
                  <Text>{nominee.address || props.buyer.address}</Text>
                </View>
              </View>
            </View>
          ))}

          <View style={styles.schedGroupHeader}>
            <Text>UNIT PARTICULARS</Text>
          </View>
          <View style={styles.tableRow} wrap={false}>
            <View style={styles.schedLabelCell}>
              <Text>COMPLETION DATE</Text>
            </View>
            <View style={styles.schedValCell}>
              <Text>{props.anticipatedCompletionDate}</Text>
            </View>
          </View>
          <View style={styles.tableRow} wrap={false}>
            <View style={styles.schedLabelCell}>
              <Text>UNIT DETAILS</Text>
            </View>
            <View style={styles.schedValCell}>
              <Text>
                {`${unitDisplay}, ${props.unit.categoryName}, ${props.unit.floorName}, Unit Size# ${props.unit.grossAreaSqft} sq-ft`}
              </Text>
            </View>
          </View>
          <View style={styles.tableRow} wrap={false}>
            <View style={styles.schedLabelCell}>
              <Text>TOTAL UNIT PRICE</Text>
            </View>
            <View style={styles.schedValCell}>
              <Text style={styles.bold}>
                {formatPkr(props.financials.totalPricePkr)}/- Total Unit Price
              </Text>
            </View>
          </View>
          <View style={styles.tableRow} wrap={false}>
            <View style={styles.schedLabelCell}>
              <Text>DOWN PAYMENT</Text>
            </View>
            <View style={styles.schedValCell}>
              <Text style={styles.bold}>
                {formatPkr(props.financials.bookingAmountPkr)}/- Down Payment
              </Text>
            </View>
          </View>
          {props.financials.possessionAmountPkr &&
          Number(props.financials.possessionAmountPkr) > 0 ? (
            <View style={styles.tableRow} wrap={false}>
              <View style={styles.schedLabelCell}>
                <Text>POSSESSION AMOUNT</Text>
              </View>
              <View style={styles.schedValCell}>
                <Text style={styles.bold}>
                  {formatPkr(props.financials.possessionAmountPkr)}/- On Possession
                </Text>
              </View>
            </View>
          ) : null}
          {props.financials.balloonTotalAmountPkr &&
          Number(props.financials.balloonTotalAmountPkr) > 0 ? (
            <View style={styles.tableRow} wrap={false}>
              <View style={styles.schedLabelCell}>
                <Text>ANNUAL BALLOON PAYMENTS</Text>
              </View>
              <View style={styles.schedValCell}>
                <Text style={styles.bold}>
                  {formatPkr(props.financials.balloonTotalAmountPkr)}/- Total Balloon
                  Payments
                </Text>
              </View>
            </View>
          ) : null}
          {props.financials.postPossessionAmountPkr &&
          Number(props.financials.postPossessionAmountPkr) > 0 ? (
            <View style={styles.tableRow} wrap={false}>
              <View style={styles.schedLabelCell}>
                <Text>POST-POSSESSION AMOUNT</Text>
              </View>
              <View style={styles.schedValCell}>
                <Text style={styles.bold}>
                  {formatPkr(props.financials.postPossessionAmountPkr)}/- Post-Possession
                  {props.financials.postPossessionDueDate
                    ? ` (Due: ${formatDateParts(props.financials.postPossessionDueDate).short})`
                    : ""}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        <Text style={[styles.paragraph, { marginTop: 7 }]}>
          {isJoint ? (
            <>
              That we, <Text style={styles.bold}>{signatureNames.join(", ")}</Text>, have
              each read and understood the terms contained herein, and our understanding
              as to the meaning and implication of the terms is clear and unambiguous, and
              that this Agreement, along with all accompanying documents mentioned herein
              and forming part hereof, shall be read together as a composite document, and
              we do hereby agree to be bound by the same, jointly and severally.
            </>
          ) : (
            <>
              That I{" "}
              <Text style={styles.bold}>
                {buyerDisplayName}, {props.buyer.relationPrefix}{" "}
                {props.buyer.relationName}
              </Text>{" "}
              have read and understood the terms contained herein, and my understanding as
              to the meaning and implication of the terms is clear and unambiguous, and
              that this Agreement, along with all accompanying documents mentioned herein
              and forming part hereof as the case may be, shall be read together as a
              composite document and I do hereby agree to be bound by the same.
            </>
          )}
        </Text>

        <SignatureBlock
          sellerName={props.sellerName}
          buyerName={buyerDisplayName}
          buyerNames={signatureNames}
          witness1Name={props.witness1Name}
          witness2Name={props.witness2Name}
        />

        <AgreementFooter agreementNo={props.agreementNo} unitDisplay={unitDisplay} />
      </Page>

      {/* Schedule-B: Payment Plan Schedule */}
      <Page size={AGREEMENT_PAGE_SIZE} style={styles.page} wrap>
        <AgreementLetterhead />
        <Text style={styles.title}>SCHEDULE-B</Text>
        <Text style={styles.subtitle}>
          PAYMENT PLAN SCHEDULE • {unitDisplay} •{" "}
          {isJoint ? signatureNames.join(" & ") : buyerDisplayName}
        </Text>

        <View style={styles.table}>
          <View style={[styles.payTableRow, styles.tableHeader]} wrap={false}>
            <View style={[styles.payColSeq, styles.payHeaderCell]}>
              <Text>Sr #</Text>
            </View>
            <View style={[styles.payColItem, styles.payHeaderCell]}>
              <Text>Payment Milestone</Text>
            </View>
            <View style={[styles.payColDueDate, styles.payHeaderCell]}>
              <Text>Due Date</Text>
            </View>
            <View style={[styles.payColDueAmt, styles.payHeaderCell]}>
              <Text>Due Amount</Text>
            </View>
            <View style={[styles.payColPaidDate, styles.payHeaderCell]}>
              <Text>Paid Date</Text>
            </View>
            <View style={[styles.payColPaidAmt, styles.payHeaderCell]}>
              <Text>Paid Amount</Text>
            </View>
            <View style={[styles.payColSurcharge, styles.payHeaderCell]}>
              <Text>Surcharge</Text>
            </View>
            <View style={[styles.payColBalanceDue, styles.payHeaderCell]}>
              <Text>Balance Due</Text>
            </View>
            <View style={[styles.payColReceipt, styles.payHeaderCell]}>
              <Text>Receipt No</Text>
            </View>
            <View style={[styles.payColStatus, styles.payHeaderCell]}>
              <Text>Status</Text>
            </View>
          </View>

          {/* Booking / Down Payment Row */}
          <View style={styles.payTableRow} wrap={false}>
            <View style={styles.payColSeq}>
              <Text>0</Text>
            </View>
            <View style={styles.payColItem}>
              <Text style={styles.bold}>Down Payment</Text>
            </View>
            <View style={styles.payColDueDate}>
              <Text>{dt.short}</Text>
            </View>
            <View style={styles.payColDueAmt}>
              <Text style={styles.bold}>
                {formatPkr(props.financials.bookingAmountPkr)}
              </Text>
            </View>
            <View style={styles.payColPaidDate}>
              <Text>
                {props.financials.downPaymentPaidAt
                  ? formatDateParts(props.financials.downPaymentPaidAt).short
                  : dt.short}
              </Text>
            </View>
            <View style={styles.payColPaidAmt}>
              <Text style={styles.bold}>
                {formatPkr(
                  props.financials.downPaymentPaidAmountPkr ||
                    props.financials.bookingAmountPkr,
                )}
              </Text>
            </View>
            <View
              style={[styles.payColSurcharge, { textAlign: "center", paddingRight: 0 }]}
            >
              <Text>—</Text>
            </View>
            <View
              style={[
                styles.payColBalanceDue,
                downPaymentBalanceDuePaisa === null
                  ? { textAlign: "center", paddingRight: 0 }
                  : undefined,
              ]}
            >
              {downPaymentBalanceDuePaisa === null ? (
                <Text>—</Text>
              ) : (
                <Text
                  style={[
                    styles.bold,
                    {
                      color: downPaymentBalanceDuePaisa > 0n ? "#0B558B" : "#475569",
                    },
                  ]}
                >
                  {formatPkr(formatDecimal(downPaymentBalanceDuePaisa))}
                </Text>
              )}
            </View>
            <View style={styles.payColReceipt}>
              <Text style={{ fontSize: 5.8 }}>
                {props.financials.downPaymentReceiptNo || "—"}
              </Text>
            </View>
            <View style={styles.payColStatus}>
              <Text style={[styles.bold, { color: "#166534" }]}>PAID</Text>
            </View>
          </View>

          {scheduleRowsWithBalance.map((row) => {
            const paidDateStr = row.paidDate ? formatDateParts(row.paidDate).short : "—";
            const paidAmtStr = row.hasPaidAmt
              ? formatPkr(row.paidAmountPkr!)
              : row.isPaid
                ? formatPkr(row.amountPkr)
                : "—";
            const hasSurcharge =
              row.surchargePkr &&
              row.surchargePkr !== "—" &&
              Number(row.surchargePkr) > 0;
            const surchargeStr = hasSurcharge ? formatPkr(row.surchargePkr!) : "—";

            return (
              <View key={row.seq} style={styles.payTableRow} wrap={false}>
                <View style={styles.payColSeq}>
                  <Text>{row.seq}</Text>
                </View>
                <View style={styles.payColItem}>
                  <Text>{row.label}</Text>
                </View>
                <View style={styles.payColDueDate}>
                  <Text>{formatDateParts(row.dueDate).short}</Text>
                </View>
                <View style={styles.payColDueAmt}>
                  <Text>{formatPkr(row.amountPkr)}</Text>
                </View>
                <View style={styles.payColPaidDate}>
                  <Text>{paidDateStr}</Text>
                </View>
                <View
                  style={[
                    styles.payColPaidAmt,
                    paidAmtStr === "—"
                      ? { textAlign: "center", paddingRight: 0 }
                      : undefined,
                  ]}
                >
                  <Text>{paidAmtStr}</Text>
                </View>
                <View
                  style={[
                    styles.payColSurcharge,
                    surchargeStr === "—"
                      ? { textAlign: "center", paddingRight: 0 }
                      : undefined,
                  ]}
                >
                  <Text>{surchargeStr}</Text>
                </View>
                <View
                  style={[
                    styles.payColBalanceDue,
                    row.balanceDuePaisa === null
                      ? { textAlign: "center", paddingRight: 0 }
                      : undefined,
                  ]}
                >
                  {row.balanceDuePaisa === null ? (
                    <Text>—</Text>
                  ) : (
                    <Text
                      style={[
                        styles.bold,
                        {
                          color: row.balanceDuePaisa > 0n ? "#0B558B" : "#475569",
                        },
                      ]}
                    >
                      {formatPkr(formatDecimal(row.balanceDuePaisa))}
                    </Text>
                  )}
                </View>
                <View style={styles.payColReceipt}>
                  <Text style={{ fontSize: 5.8 }}>{row.receiptNo || "—"}</Text>
                </View>
                <View style={styles.payColStatus}>
                  <Text
                    style={
                      row.isPaid
                        ? [styles.bold, { color: "#166534" }]
                        : row.status?.toUpperCase() === "OVERDUE"
                          ? [styles.bold, { color: "#991B1B" }]
                          : undefined
                    }
                  >
                    {row.status}
                  </Text>
                </View>
              </View>
            );
          })}

          <View style={[styles.payTableRow, styles.tableHeader]} wrap={false}>
            <View style={styles.payColSeq}>
              <Text>—</Text>
            </View>
            <View style={styles.payColItem}>
              <Text style={styles.bold}>TOTAL PURCHASE PRICE</Text>
            </View>
            <View style={styles.payColDueDate}>
              <Text>—</Text>
            </View>
            <View style={styles.payColDueAmt}>
              <Text style={styles.bold}>{formatPkr(props.financials.totalPricePkr)}</Text>
            </View>
            <View style={styles.payColPaidDate}>
              <Text>—</Text>
            </View>
            <View style={styles.payColPaidAmt}>
              <Text style={[styles.bold, { color: "#166534" }]}>
                {formatPkr(totalPaidAmountPkr)}
              </Text>
            </View>
            <View
              style={[styles.payColSurcharge, { textAlign: "center", paddingRight: 0 }]}
            >
              <Text>—</Text>
            </View>
            <View style={styles.payColBalanceDue}>
              <Text style={[styles.bold, { color: "#0B558B" }]}>
                {formatPkr(totalBalanceDuePkr)}
              </Text>
            </View>
            <View style={styles.payColReceipt}>
              <Text>—</Text>
            </View>
            <View style={styles.payColStatus}>
              <Text>—</Text>
            </View>
          </View>
        </View>

        <SignatureBlock
          sellerName={props.sellerName}
          buyerName={buyerDisplayName}
          buyerNames={signatureNames}
          witness1Name={props.witness1Name}
          witness2Name={props.witness2Name}
        />

        <AgreementFooter agreementNo={props.agreementNo} unitDisplay={unitDisplay} />
      </Page>
    </Document>
  );
}
