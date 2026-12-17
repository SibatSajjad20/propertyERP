import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { pkrToWords } from "@/lib/number-to-words";
import { formatPkr } from "@/lib/money";
import {
  AGREEMENT_PAGE_SIZE,
  LEGAL_HEIGHT_PT,
  LEGAL_WIDTH_PT,
  LETTERHEAD_PADDING_BOTTOM_PT,
  LETTERHEAD_PADDING_HORIZONTAL_PT,
  LETTERHEAD_PADDING_TOP_PT,
} from "@/features/agreements/pdf/agreement-document";
import { ASSH_LETTERHEAD_DATA_URL } from "@/features/agreements/pdf/letterhead-base64";

export type TransferAgreementParty = {
  title: string;
  fullName: string;
  relationPrefix: string;
  relationName: string;
  cnic: string;
  address: string;
  hasAttorney: boolean;
  attorneyName: string | null;
  attorneyRelationPrefix: string | null;
  attorneyRelationName: string | null;
  attorneyCnic: string | null;
  attorneyAddress: string | null;
};

export interface TransferAgreementPdfProps {
  transferNo: string;
  agreementNo: string | null;
  agreementDate: Date | string;
  unitCode: string;
  floorName: string;
  categoryName: string;
  originalAgreementNo: string | null;
  originalAgreementDate: Date | string | null;
  listPricePkr: string;
  netPricePkr: string;
  paidTotalPkr: string;
  balancePkr: string;
  feeAmountPkr: string;
  assignors: TransferAgreementParty[];
  assignee: TransferAgreementParty;
  witness1Name: string | null;
  witness2Name: string | null;
}

function dateLabel(value: Date | string | null | undefined) {
  if (!value) return "_______________";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "_______________";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function personLine(p: {
  title: string;
  fullName: string;
  relationPrefix: string;
  relationName: string;
  cnic: string;
  address: string;
}) {
  const title = p.title?.trim() ? `${p.title} ` : "";
  return `${title}${p.fullName} ${p.relationPrefix} ${p.relationName}, holding CNIC No. ${p.cnic}, resident of ${p.address}`;
}

function moneyLine(amount: string) {
  const paisaSafe = amount && amount !== "0" ? amount : "0.00";
  return `${formatPkr(paisaSafe)} (${pkrToWords(paisaSafe)})`;
}

const styles = StyleSheet.create({
  page: {
    paddingTop: LETTERHEAD_PADDING_TOP_PT,
    paddingBottom: LETTERHEAD_PADDING_BOTTOM_PT,
    paddingHorizontal: LETTERHEAD_PADDING_HORIZONTAL_PT,
    fontSize: 9.4,
    lineHeight: 1.28,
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
    fontSize: 13,
    fontFamily: "Helvetica-Bold",
    textAlign: "center",
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  paragraph: {
    marginBottom: 6,
    textAlign: "justify",
  },
  heading: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    marginTop: 8,
    marginBottom: 4,
  },
  signBlock: {
    marginTop: 8,
  },
  signRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 16,
    marginTop: 6,
  },
  signCol: {
    flex: 1,
  },
  line: {
    marginTop: 12,
    borderBottomWidth: 0.6,
    borderBottomColor: "#94A3B8",
  },
  muted: {
    fontSize: 8,
    color: "#475569",
    marginTop: 2,
  },
});

function Letterhead() {
  return (
    <View style={styles.letterheadLayer} fixed>
      <Image src={ASSH_LETTERHEAD_DATA_URL} style={styles.letterheadImage} />
    </View>
  );
}

export function TransferAgreementPdf(props: TransferAgreementPdfProps) {
  const agreementDate = dateLabel(props.agreementDate);
  const originalDate = dateLabel(props.originalAgreementDate);
  const assignee = props.assignee;
  const remaining =
    parseFloat(props.balancePkr || "0") > 0 ? moneyLine(props.balancePkr) : "Nil";

  return (
    <Document>
      <Page size={AGREEMENT_PAGE_SIZE} style={styles.page}>
        <Letterhead />
        <Text style={styles.title}>AGREEMENT TO TRANSFER OF BOOKING RIGHTS</Text>
        <Text style={styles.paragraph}>
          This agreement for transfer of booking rights (hereinafter referred to as the
          “Agreement”) is entered into at Rawalpindi on this {agreementDate}.
        </Text>
        <Text style={styles.heading}>BY AND BETWEEN</Text>
        {props.assignors.map((assignor, index) => (
          <Text key={`${assignor.cnic}-${index}`} style={styles.paragraph}>
            {personLine(assignor)}
            {index === props.assignors.length - 1
              ? " (hereinafter collectively referred to as the “First Party” / “Assignors / Original Buyers”, which expression shall, where the context so admits, include their respective heirs, legal representatives, successors and permitted assigns)."
              : "; AND"}
          </Text>
        ))}
        <Text style={styles.paragraph}>AND</Text>
        <Text style={styles.paragraph}>
          {personLine(assignee)}
          {assignee.hasAttorney && assignee.attorneyName
            ? `, acting through his duly constituted Attorney / nominee ${assignee.attorneyName} ${assignee.attorneyRelationPrefix ?? ""} ${assignee.attorneyRelationName ?? ""}, holding CNIC No. ${assignee.attorneyCnic ?? "_______________"}, resident of ${assignee.attorneyAddress ?? "_______________"}`
            : ""}{" "}
          (hereinafter referred to as the “Second Party” / “Assignee / New Buyer”, which
          expression shall, where the context so admits, include his heirs, legal
          representatives, successors and permitted assigns).
        </Text>
        <Text style={styles.paragraph}>AND</Text>
        <Text style={styles.paragraph}>
          M/s ASSH Developers (Private) Limited, a company incorporated under the laws of
          Pakistan, bearing NTN No. 8608279-5 and SECP Incorporation No. 0224303, having
          its registered office at Office No. 54-C, Satellite Town, Chandni Chowk,
          Rawalpindi, Pakistan, through its Authorized Representative Mr. Afnan Khan;
          (hereinafter referred to as the “Third Party” / “Developer / Seller”).
        </Text>
        <Text style={styles.heading}>WHEREAS</Text>
        <Text style={styles.paragraph}>
          That the developer and the assignors previously entered into a sale and purchase
          agreement dated {originalDate}
          {props.originalAgreementNo ? ` (${props.originalAgreementNo})` : ""} for the
          purchase of unit No. {props.unitCode} ({props.categoryName.toLowerCase()}),
          located on the {props.floorName} of Sardar’s Mall, Plot No. 54-C, Satellite
          Town, Rawalpindi (hereinafter referred to as the “Unit”).
        </Text>
        <Text style={styles.paragraph}>
          That under the original agreement, the total agreed purchase price of the Unit
          was {moneyLine(props.netPricePkr || props.listPricePkr)}, out of which an amount
          of {moneyLine(props.paidTotalPkr)} was paid by the assignors to the developer.
        </Text>
        <Text style={styles.paragraph}>
          That the assignors have requested the developer to permit the transfer and
          assignment of their booking rights and all corresponding rights and interests in
          respect of the unit in favour of {assignee.fullName}.
        </Text>
        <Text style={styles.paragraph}>
          That the assignee has agreed to accept the transfer and assignment of the
          booking rights in respect of the Unit and to assume responsibility for payment
          of all remaining unpaid installments, outstanding amounts, applicable
          surcharges, taxes, charges and other dues payable in respect of the Unit.
          Remaining dues as of the date of this Agreement: {remaining}.
        </Text>
        <Text style={styles.heading}>NOW THIS AGREEMENT WITNESSETH AS UNDER:</Text>
        <Text style={styles.heading}>1. TRANSFER AND ASSIGNMENT</Text>
        <Text style={styles.paragraph}>
          That the Assignors hereby irrevocably assign, transfer and relinquish in favour
          of the assignee all their rights, title, interests, booking rights, benefits and
          claims in respect of Unit No. {props.unitCode}, {props.floorName}, Sardar’s
          Mall, Plot No. 54-C, Satellite Town, Rawalpindi. The assignors shall, from the
          effective date of this agreement, have no further right, title, interest, claim
          or demand in respect of the said Unit or the booking thereof.
        </Text>
        <Text style={styles.heading}>2. ACCEPTANCE BY THE ASSIGNEE</Text>
        <Text style={styles.paragraph}>
          That {assignee.fullName}
          {assignee.hasAttorney && assignee.attorneyName
            ? `, through his duly constituted Attorney / nominee ${assignee.attorneyName}`
            : ""}
          , hereby expressly accepts the transfer and assignment of the booking rights in
          respect of the Unit and agrees to strictly abide by all the terms, conditions,
          rules, covenants and payment obligations contained in the original agreement
          dated {originalDate}. The assignee shall be solely responsible for all future
          payments and obligations relating to the Unit.
        </Text>
        <Text style={styles.heading}>3. AMOUNT ALREADY PAID BY THE ASSIGNORS</Text>
        <Text style={styles.paragraph}>
          The parties acknowledge that an amount of {moneyLine(props.paidTotalPkr)} has
          already been paid by the assignors to the developer against the Unit. Upon
          completion of this transfer, the said amount shall remain credited towards the
          Unit for the benefit of the assignee. The developer shall not be liable to
          refund that amount to the Assignors. Any private settlement between the
          Assignors and the Assignee shall be exclusively between them.
        </Text>
      </Page>
      <Page size={AGREEMENT_PAGE_SIZE} style={styles.page}>
        <Letterhead />
        <Text style={styles.heading}>4. RELEASE OF THE ASSIGNORS</Text>
        <Text style={styles.paragraph}>
          Subject to completion of the transfer formalities, the Assignors shall stand
          released and discharged from all future payment obligations and liabilities
          towards the Developer arising under the Original Agreement in respect of the
          Unit.
        </Text>
        <Text style={styles.heading}>
          5. CONSENT OF THE DEVELOPER AND SUBSTITUTION OF BUYER
        </Text>
        <Text style={styles.paragraph}>
          The Developer hereby consents to and approves the transfer and assignment of the
          booking rights of Unit No. {props.unitCode} from the Assignors to the Assignee.
          The Developer shall update its records and substitute {assignee.fullName}{" "}
          {assignee.relationPrefix} {assignee.relationName} as the Buyer/Allottee in
          respect of the Unit.
        </Text>
        <Text style={styles.heading}>
          6. ASSUMPTION AND CONTINUATION OF ORIGINAL AGREEMENT
        </Text>
        <Text style={styles.paragraph}>
          The assignee confirms that he has reviewed and accepts the terms of the original
          agreement dated {originalDate}, and shall be bound by those terms as if he were
          the original buyer. Except to the extent expressly modified by this Agreement,
          all other terms of the original agreement remain unchanged and binding.
        </Text>
        <Text style={styles.heading}>7. TRANSFER CHARGES AND OTHER DUES</Text>
        <Text style={styles.paragraph}>
          The applicable transfer fee of {moneyLine(props.feeAmountPkr)} shall be borne
          and paid by the Assignors / original buyers. The developer shall not be required
          to complete or recognize the transfer until all applicable transfer formalities
          and charges have been duly completed and paid.
        </Text>
        <Text style={styles.heading}>8. REPRESENTATION AND INDEMNITY</Text>
        <Text style={styles.paragraph}>
          The assignors represent that they have not previously transferred, assigned,
          sold, pledged, mortgaged or otherwise created any third-party interest in
          respect of the booking rights of the Unit, and shall indemnify the Developer and
          the Assignee against any claim arising from any previous assignment or
          encumbrance created by the Assignors.
        </Text>
        <Text style={styles.heading}>9. GOVERNING LAW</Text>
        <Text style={styles.paragraph}>
          This agreement shall be governed by the laws of Pakistan. The competent courts
          at Rawalpindi shall have jurisdiction in respect of any dispute arising out of
          this agreement.
        </Text>
        <Text style={styles.paragraph}>
          IN WITNESS WHEREOF, the Parties hereto have set their hands and executed this
          agreement on the day, month, and year first written above in the presence of the
          witnesses. Transfer No. {props.transferNo}
          {props.agreementNo ? ` · Agreement No. ${props.agreementNo}` : ""}.
        </Text>
        <View style={styles.signBlock}>
          <Text style={styles.heading}>
            For & On Behalf of the First Party (Assignors)
          </Text>
          <View style={styles.signRow}>
            {props.assignors.slice(0, 2).map((assignor) => (
              <View key={assignor.cnic} style={styles.signCol}>
                <Text>
                  {assignor.hasAttorney && assignor.attorneyName
                    ? `${assignor.attorneyName} (Attorney for ${assignor.fullName})`
                    : `${assignor.fullName} ${assignor.relationPrefix} ${assignor.relationName}`}
                </Text>
                <Text style={styles.muted}>
                  CNIC: {assignor.hasAttorney ? assignor.attorneyCnic : assignor.cnic}
                </Text>
                <View style={styles.line} />
                <Text style={styles.muted}>Signature</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={styles.signBlock}>
          <Text style={styles.heading}>
            For & On Behalf of the Second Party (Assignee)
          </Text>
          <Text>
            {assignee.hasAttorney && assignee.attorneyName
              ? `${assignee.attorneyName} (Authorized Attorney for ${assignee.fullName})`
              : `${assignee.fullName} ${assignee.relationPrefix} ${assignee.relationName}`}
          </Text>
          <Text style={styles.muted}>
            CNIC: {assignee.hasAttorney ? assignee.attorneyCnic : assignee.cnic}
          </Text>
          <View style={styles.line} />
          <Text style={styles.muted}>Signature</Text>
        </View>
        <View style={styles.signBlock}>
          <Text style={styles.heading}>
            For & On Behalf of the Third Party (Developer)
          </Text>
          <Text>ASSH Developers (Private) Limited</Text>
          <Text>Authorized Signatory: Mr. Afnan Khan</Text>
          <View style={styles.line} />
          <Text style={styles.muted}>Signature</Text>
        </View>
        <View style={styles.signRow} wrap={false}>
          <View style={styles.signCol}>
            <Text>Witness 1: {props.witness1Name || "_________________________"}</Text>
            <Text style={styles.muted}>CNIC: _____________________________</Text>
          </View>
          <View style={styles.signCol}>
            <Text>Witness 2: {props.witness2Name || "_________________________"}</Text>
            <Text style={styles.muted}>CNIC: _____________________________</Text>
          </View>
        </View>
      </Page>
    </Document>
  );
}
