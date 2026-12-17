/* eslint-disable jsx-a11y/alt-text, react/no-unescaped-entities */
import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import { formatDecimal, parseDecimal, summarizePricing } from "@/lib/money";
import { effectivePricingArea, formatUnitDisplayCode } from "@/lib/area";
import { COMPANY_BANK_ACCOUNTS } from "@/lib/company-banks";
import { BOOKING_FORM_CONTENT, COMPANY_LEGAL_NAME } from "../booking-form-content";
import {
  formatPdfArea,
  formatPdfRs,
  planTitle,
  summarizeSchedule,
  tidyDocumentCode,
} from "./form-format";
import { pdfStyles } from "./styles";
import { SARDARS_MALL_MARK_DATA_URL } from "./logo-base64";
import type { EmbeddedImage } from "./images";

export type PdfParty = {
  name: string;
  relationPrefix?: string;
  relationName?: string;
  cnic: string;
  phone: string;
  address: string;
  postalAddress?: string;
  residentialAddress?: string;
  phoneOffice?: string;
  phoneRes?: string;
  mobile2?: string;
  email?: string;
  relation?: string;
};

export type PdfUnit = {
  unitCode: string;
  floorName: string;
  categoryName: string;
  grossAreaSqft?: string;
  netAreaSqft?: string;
  ratePerSqftPkr: string;
};

export type PdfInstallment = {
  seq: number;
  dueDate: Date | string;
  amount: string;
  status: string;
  type?: string;
  label?: string;
  surchargeAmount?: string;
};

export type PdfEnclosure = {
  amount?: string;
  mode?: string;
  reference?: string;
  date?: string;
  bank?: string;
};

export type FormPdfProps = {
  kind: "booking" | "sale";
  serialNo: number | string;
  applicationFormNo: string;
  registrationNo: string;
  documentNo?: string;
  date: Date | string;
  printDate?: Date | string;
  generatedOn: string;
  unit: PdfUnit;
  client: PdfParty;
  nextOfKin: PdfParty | null;
  jointApplicants?: Array<{
    clientId?: string;
    client: PdfParty;
    nextOfKin: PdfParty | null;
    photo?: EmbeddedImage | null;
  }>;
  photo: EmbeddedImage | null;
  kinPhoto?: EmbeddedImage | null;
  payment: {
    listPrice?: string;
    netPrice: string;
    discount?: string;
    downPayment?: string;
    plan?: string;
    installmentCount?: number;
    balloonAmountPerYear?: string;
    balloonTotalAmount?: string;
    possessionAmount?: string;
    postPossessionAmount?: string;
    postPossessionDueDate?: Date | string | null;
    surchargeAmount?: string;
  };
  installments?: PdfInstallment[];
  enclosure?: PdfEnclosure;
  appendix: {
    include: boolean;
    clientFront?: EmbeddedImage | null;
    clientBack?: EmbeddedImage | null;
    kinFront?: EmbeddedImage | null;
    kinBack?: EmbeddedImage | null;
  };
};

function dateLabel(value: Date | string) {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value || "—");
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function fillBlank(value: string | undefined, width = 20) {
  const trimmed = value?.trim();
  if (trimmed) return trimmed;
  return "_".repeat(width);
}

export function enclosureLines(
  _content: typeof BOOKING_FORM_CONTENT.enclosure,
  enclosure?: PdfEnclosure,
) {
  const rawAmount = enclosure?.amount?.trim();
  const amount = rawAmount
    ? rawAmount.replace(/^Rs\.?\s*/, "")
    : fillBlank(undefined, 27);
  const mode = enclosure?.mode?.trim() || "Cash / Cheque / Pay order / Bank transfer";
  const reference = fillBlank(enclosure?.reference, 23);
  const dated = fillBlank(enclosure?.date, 27);
  const bank = fillBlank(enclosure?.bank, 23);
  return [
    `Enclosed with this application is Rs. ${amount} towards booking of the above unit.`,
    `Mode of payment: ${mode}. Instrument / receipt no.: ${reference}.`,
    `Date: ${dated}. Bank: ${bank}.`,
  ];
}

export function legalPdfPlainText(props: {
  serialNo: number | string;
  applicationFormNo: string;
  registrationNo: string;
  enclosure?: PdfEnclosure;
}) {
  return [
    BOOKING_FORM_CONTENT.declarationTitle,
    ...BOOKING_FORM_CONTENT.declaration,
    ...enclosureLines(BOOKING_FORM_CONTENT.enclosure, props.enclosure),
    ...BOOKING_FORM_CONTENT.terms,
    BOOKING_FORM_CONTENT.note,
    BOOKING_FORM_CONTENT.finalDeclaration,
    COMPANY_LEGAL_NAME,
    String(props.serialNo),
    props.applicationFormNo,
    props.registrationNo,
  ].join("\n");
}
function PageFooter({
  applicationFormNo,
  unitCode,
}: {
  applicationFormNo: string;
  unitCode: string;
}) {
  return (
    <View style={pdfStyles.docFooter} fixed>
      <Text>
        Sardar's Mall · {applicationFormNo} · Unit {unitCode}
      </Text>
      <Text
        render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
      />
    </View>
  );
}

function displayOrBlank(value?: string | null) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : " ";
}

function keepCode(value: string) {
  // Inter has no non-breaking hyphen. An en dash stays in the font and does not
  // split "SM-GF-…" onto two lines the way a hyphen-minus does.
  return value.replace(/-/g, "\u2013");
}

function percentOf(part: bigint, whole: bigint): number | null {
  if (whole <= 0n || part <= 0n) return null;
  const basisPoints = (part * 10000n + whole / 2n) / whole;
  return Number(basisPoints) / 100;
}

function LinedField({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <View style={pdfStyles.linedField}>
      <Text style={pdfStyles.linedLabel}>{label}</Text>
      <Text style={strong ? pdfStyles.linedValueStrong : pdfStyles.linedValue}>
        {displayOrBlank(value)}
      </Text>
    </View>
  );
}

function LinedRow({ children }: { children: React.ReactNode }) {
  return <View style={pdfStyles.linedRow}>{children}</View>;
}

function SectionTitle({ children }: { children: string }) {
  return (
    <View style={pdfStyles.docSectionRule} wrap={false}>
      <Text style={pdfStyles.docSection}>{children}</Text>
    </View>
  );
}

function PassportSlot({
  image,
  caption,
}: {
  image?: EmbeddedImage | null;
  caption: string;
}) {
  return (
    <View style={pdfStyles.photoSlot}>
      <View style={pdfStyles.photoDash}>
        {image ? (
          <Image src={image.dataUrl} style={pdfStyles.photoDashImage} />
        ) : (
          <Text style={pdfStyles.photoDashText}>{"Passport\nphotograph"}</Text>
        )}
      </View>
      <Text style={pdfStyles.photoCaption}>{caption}</Text>
    </View>
  );
}

function PartyLines({ party }: { party: PdfParty }) {
  const relation = party.relationPrefix || "S/O";
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <LinedRow>
        <LinedField label="Full Name" value={party.name} />
        <LinedField
          label={`Father / Husband (${relation})`}
          value={party.relationName ?? ""}
        />
      </LinedRow>
      <LinedRow>
        <LinedField label="CNIC Number" value={party.cnic} />
        <LinedField label="Mobile Contact" value={party.phone} />
      </LinedRow>
      <LinedRow>
        <LinedField label="Email Address" value={party.email ?? ""} />
        <LinedField
          label="Office / Secondary Phone"
          value={party.phoneOffice || party.mobile2 || ""}
        />
      </LinedRow>
      <LinedRow>
        <LinedField
          label="Residential Address"
          value={party.residentialAddress || party.address}
        />
        <LinedField
          label="Postal / Mailing Address"
          value={party.postalAddress || party.address}
        />
      </LinedRow>
    </View>
  );
}

function SignBox({ title, caption }: { title: string; caption: string }) {
  return (
    <View style={pdfStyles.pairBox}>
      <View style={pdfStyles.pairRule} />
      <Text style={pdfStyles.pairTitle}>{title}</Text>
      <Text style={pdfStyles.pairCaption}>{caption}</Text>
    </View>
  );
}

function OfficeBox({ title, caption }: { title: string; caption: string }) {
  return (
    <View style={pdfStyles.pairBox}>
      <View style={pdfStyles.pairRule} />
      <Text style={pdfStyles.pairTitle}>{title}</Text>
      <Text style={pdfStyles.pairCaption}>{caption}</Text>
    </View>
  );
}

function BulletNote({ children }: { children: string }) {
  return (
    <View style={pdfStyles.bulletRow} wrap={false}>
      <View style={pdfStyles.bulletMark} />
      <Text style={pdfStyles.bulletText}>{children}</Text>
    </View>
  );
}

const EMPTY_PARTY: PdfParty = {
  name: "",
  relationPrefix: "S/O",
  relationName: "",
  cnic: "",
  phone: "",
  address: "",
};

function AppendixCard({
  title,
  name,
  cnic,
  image,
  emptyLabel,
}: {
  title: string;
  name?: string;
  cnic?: string;
  image?: EmbeddedImage | null;
  emptyLabel: string;
}) {
  return (
    <View style={pdfStyles.idCard} wrap={false}>
      <Text style={pdfStyles.idCardTitle}>{title}</Text>
      <View style={pdfStyles.idFrame}>
        {image ? (
          <Image src={image.dataUrl} style={pdfStyles.idImage} />
        ) : (
          <Text style={pdfStyles.photoDashText}>
            {`${emptyLabel}\n${cnic?.trim() || ""}`}
          </Text>
        )}
      </View>
      <Text style={pdfStyles.idStatus}>
        {`Holder: ${name?.trim() || "—"}  ·  Status: ${image ? "On file" : "Not on file"}`}
      </Text>
    </View>
  );
}

export function FormalFormPdf(props: FormPdfProps) {
  const isBooking = props.kind === "booking";
  const title = isBooking ? "Booking Application Form" : "Sale Application Form";
  const extraApplicants = props.jointApplicants ?? [];
  const nominee = props.nextOfKin;
  const hasInstallments = Boolean(props.installments && props.installments.length > 0);
  const formNo = keepCode(tidyDocumentCode(props.applicationFormNo));
  const registrationNo = keepCode(tidyDocumentCode(props.registrationNo));
  const unitCode = keepCode(props.unit.unitCode);
  const jointSlots =
    extraApplicants.length > 0
      ? extraApplicants
      : [{ client: EMPTY_PARTY, nextOfKin: null, photo: null }];

  const netPrice = parseDecimal(props.payment.netPrice || "0");
  const downPayment = parseDecimal(props.payment.downPayment || "0");
  const balance = netPrice > downPayment ? netPrice - downPayment : 0n;
  const balancePkr = formatDecimal(balance);
  const downPct = props.payment.downPayment ? percentOf(downPayment, netPrice) : null;
  const pricingArea = effectivePricingArea(
    props.unit.grossAreaSqft,
    props.unit.netAreaSqft || "0",
  );
  const pricingSummary = summarizePricing({
    listPricePkr: props.payment.listPrice || props.payment.netPrice,
    netPricePkr: props.payment.netPrice,
    areaSqft: pricingArea,
    listRatePerSqftPkr: props.unit.ratePerSqftPkr,
  });
  const rateValue =
    pricingSummary.discountedRatePerSqftPkr ?? pricingSummary.baseRatePerSqftPkr;
  const scheduleSummary = summarizeSchedule({
    plan: props.payment.plan,
    installments: props.installments ?? [],
    balancePkr,
  });
  const balloonCount = (props.installments ?? []).filter((row) => {
    const type = row.type?.toUpperCase();
    return type === "BALLOON" || /balloon/i.test(row.label ?? "");
  }).length;
  const planName = planTitle(props.payment.plan);
  const installmentLabel = planName === "—" ? "Installments" : `${planName} Installments`;
  const applicantFront = props.appendix.clientFront ?? null;
  const applicantBack = props.appendix.clientBack ?? null;
  const sameImage = (a?: EmbeddedImage | null, b?: EmbeddedImage | null) =>
    Boolean(a && b && a.dataUrl === b.dataUrl);
  const nomineeFront =
    nominee &&
    !sameImage(props.appendix.kinFront, applicantFront) &&
    !sameImage(props.appendix.kinFront, applicantBack)
      ? (props.appendix.kinFront ?? null)
      : null;
  const nomineeBack =
    nominee &&
    !sameImage(props.appendix.kinBack, applicantFront) &&
    !sameImage(props.appendix.kinBack, applicantBack) &&
    !sameImage(props.appendix.kinBack, nomineeFront)
      ? (props.appendix.kinBack ?? null)
      : null;

  let section = 1;
  const unitSection = section++;
  const applicantSection = section++;
  const nomineeSection = nominee ? section++ : null;
  const jointSection = section++;
  const enclosureSection = section++;
  const officeSection = section++;

  const closing = (
    <View style={pdfStyles.execGrid} wrap={false}>
      <View style={pdfStyles.execCell}>
        <View style={pdfStyles.pairRule} />
        <Text style={pdfStyles.pairTitle}>Signature of Applicant 1</Text>
        <Text style={pdfStyles.pairCaption}>{props.client.name}</Text>
      </View>
      <View style={pdfStyles.execCell}>
        <View style={pdfStyles.pairRule} />
        <Text style={pdfStyles.pairTitle}>Signature of Applicant 2</Text>
        <Text style={pdfStyles.pairCaption}>
          {extraApplicants[0]?.client.name?.trim() || "(If applicable)"}
        </Text>
      </View>
      <View style={[pdfStyles.execCell, { alignItems: "center" }]}>
        <View style={[pdfStyles.photoDash, { width: 54, height: 42 }]}>
          <Text style={pdfStyles.photoDashText}>{"Thumb\nimpression"}</Text>
        </View>
        <Text style={pdfStyles.pairCaption}>Applicant 1</Text>
      </View>
      <View style={pdfStyles.execCell}>
        <View style={pdfStyles.pairRule} />
        <Text style={pdfStyles.pairTitle}>Authorized Signatory</Text>
        <Text style={pdfStyles.pairCaption}>{COMPANY_LEGAL_NAME}</Text>
      </View>
    </View>
  );

  return (
    <Document
      title={`${title} - ${props.applicationFormNo}`}
      author={COMPANY_LEGAL_NAME}
      subject={`Unit ${props.unit.unitCode} Allotment Application`}
    >
      <Page size="A4" style={pdfStyles.page}>
        <View style={pdfStyles.mastheadBrand}>
          <Image src={SARDARS_MALL_MARK_DATA_URL} style={pdfStyles.brandLogo} />
          <View style={{ flex: 1 }}>
            <Text style={pdfStyles.mastheadName}>Sardar's Mall</Text>
            <Text style={pdfStyles.mastheadBy}>by {COMPANY_LEGAL_NAME}</Text>
          </View>
          <View>
            <Text style={pdfStyles.docTitle}>{title}</Text>
            <Text style={pdfStyles.docSubtitle}>Commercial Unit Allotment</Text>
          </View>
        </View>
        <View style={pdfStyles.docRule} />
        <View style={pdfStyles.headerMetaBox}>
          <View style={pdfStyles.headerMetaItem}>
            <Text style={pdfStyles.headerMetaLabel}>Serial No.</Text>
            <Text style={pdfStyles.headerMetaValue}>{String(props.serialNo)}</Text>
          </View>
          <View style={[pdfStyles.headerMetaItem, pdfStyles.headerMetaItemWide]}>
            <Text style={pdfStyles.headerMetaLabel}>Application Form No.</Text>
            <Text style={pdfStyles.headerMetaValue}>{keepCode(formNo)}</Text>
          </View>
          <View style={[pdfStyles.headerMetaItem, pdfStyles.headerMetaItemWide]}>
            <Text style={pdfStyles.headerMetaLabel}>Registration No.</Text>
            <Text style={pdfStyles.headerMetaValue}>{keepCode(registrationNo)}</Text>
          </View>
          <View style={[pdfStyles.headerMetaItem, pdfStyles.headerMetaItemLast]}>
            <Text style={pdfStyles.headerMetaLabel}>
              {props.kind === "sale" ? "Sale Date" : "Booking Date"}
            </Text>
            <Text style={pdfStyles.headerMetaValue}>{dateLabel(props.date)}</Text>
          </View>
        </View>
        <View style={[pdfStyles.docRule, { marginTop: 2 }]} />

        <SectionTitle>{`${unitSection}. Unit Specifications & Pricing`}</SectionTitle>
        <Text style={pdfStyles.docSubhead}>Unit Details & Consideration Summary</Text>
        <LinedRow>
          <LinedField
            label="Unit Unique No."
            value={keepCode(
              formatUnitDisplayCode(props.unit.unitCode, props.unit.categoryName),
            )}
          />
          <LinedField label="Floor Level" value={props.unit.floorName} />
          <LinedField label="Property Category" value={props.unit.categoryName} />
        </LinedRow>
        <LinedRow>
          <LinedField
            label="Gross Area"
            value={formatPdfArea(props.unit.grossAreaSqft || props.unit.netAreaSqft)}
          />
          <LinedField
            label="Rate per sq. ft."
            value={rateValue ? formatPdfRs(rateValue) : "—"}
          />
          <LinedField
            label="Total Unit Price"
            value={formatPdfRs(props.payment.netPrice)}
            strong
          />
        </LinedRow>
        <LinedRow>
          <LinedField
            label={
              downPct != null
                ? `Down Payment Amount (${downPct}%)`
                : "Down Payment Amount"
            }
            value={
              props.payment.downPayment ? formatPdfRs(props.payment.downPayment) : "—"
            }
            strong
          />
          <LinedField
            label={
              balloonCount > 0
                ? `Annual Balloon Payments (${balloonCount} ×)`
                : "Annual Balloon Payments"
            }
            value={
              props.payment.balloonTotalAmount &&
              Number(props.payment.balloonTotalAmount) > 0
                ? formatPdfRs(props.payment.balloonTotalAmount)
                : "None"
            }
          />
          <LinedField
            label="On Possession Amount"
            value={
              props.payment.possessionAmount && Number(props.payment.possessionAmount) > 0
                ? formatPdfRs(props.payment.possessionAmount)
                : "None"
            }
          />
        </LinedRow>
        <LinedRow>
          <LinedField label="Payment Plan Structure" value={planName} />
          <LinedField
            label={installmentLabel}
            value={
              props.payment.installmentCount
                ? String(props.payment.installmentCount)
                : "—"
            }
          />
          <LinedField
            label="Balance Due After Down Payment"
            value={formatPdfRs(balancePkr)}
          />
        </LinedRow>
        {props.payment.postPossessionAmount &&
        Number(props.payment.postPossessionAmount) > 0 ? (
          <LinedRow>
            <LinedField
              label="Post-Possession Amount"
              value={
                props.payment.postPossessionDueDate
                  ? `${formatPdfRs(props.payment.postPossessionAmount)} (${dateLabel(props.payment.postPossessionDueDate)})`
                  : formatPdfRs(props.payment.postPossessionAmount)
              }
            />
            <LinedField label=" " value=" " />
            <LinedField label=" " value=" " />
          </LinedRow>
        ) : null}
        {props.payment.surchargeAmount && Number(props.payment.surchargeAmount) > 0 ? (
          <LinedRow>
            <LinedField
              label="Overdue Surcharge"
              value={formatPdfRs(props.payment.surchargeAmount)}
            />
            <LinedField label=" " value=" " />
            <LinedField label=" " value=" " />
          </LinedRow>
        ) : null}

        <View wrap={false}>
          <SectionTitle>{`${applicantSection}. Applicant Particulars`}</SectionTitle>
          <View style={pdfStyles.personRow}>
            <PartyLines party={props.client} />
            <PassportSlot image={props.photo} caption="Applicant 1" />
          </View>
        </View>

        {nominee && nomineeSection != null ? (
          <>
            <SectionTitle>{`${nomineeSection}. Next of Kin / Nominee Particulars`}</SectionTitle>
            <LinedRow>
              <LinedField label="Nominee Name" value={nominee.name} />
              <LinedField
                label={`Father / Husband (${nominee.relationPrefix || "S/O"})`}
                value={nominee.relationName ?? ""}
              />
              <LinedField label="Relationship" value={nominee.relation ?? ""} />
            </LinedRow>
            <LinedRow>
              <LinedField label="Nominee CNIC" value={nominee.cnic} />
              <LinedField label="Contact Number" value={nominee.phone} />
              <LinedField label="Nominee Address" value={nominee.address || "—"} />
            </LinedRow>
          </>
        ) : null}

        {jointSlots.map((party, index) => (
          <View key={`joint-${index}`} wrap={false}>
            <SectionTitle>
              {index === 0
                ? `${jointSection}. Joint Applicant 2 Particulars (If Applicable)`
                : `Joint Applicant ${index + 2} Particulars`}
            </SectionTitle>
            <View style={pdfStyles.personRow}>
              <PartyLines party={party.client} />
              <PassportSlot image={party.photo} caption={`Applicant ${index + 2}`} />
            </View>
            {party.nextOfKin ? (
              <View style={{ marginTop: 2 }}>
                <Text
                  style={pdfStyles.docSubhead}
                >{`Nominee of applicant ${index + 2}`}</Text>
                <LinedRow>
                  <LinedField label="Nominee Name" value={party.nextOfKin.name} />
                  <LinedField
                    label={`Father / Husband (${party.nextOfKin.relationPrefix || "S/O"})`}
                    value={party.nextOfKin.relationName ?? ""}
                  />
                  <LinedField
                    label="Relationship"
                    value={party.nextOfKin.relation ?? ""}
                  />
                </LinedRow>
              </View>
            ) : null}
          </View>
        ))}

        <View wrap={false}>
          <SectionTitle>{`${enclosureSection}. Payment Enclosure & Booking Undertaking`}</SectionTitle>
          <View style={pdfStyles.declareBar}>
            {BOOKING_FORM_CONTENT.declaration.map((item, index) => (
              <Text key={item} style={pdfStyles.declareLine}>
                {`${index + 1}. ${item}`}
              </Text>
            ))}
            <View style={pdfStyles.encloseRow}>
              <Text style={[pdfStyles.encloseText, { marginRight: 14 }]}>
                {"Amount Enclosed: "}
                <Text style={pdfStyles.encloseStrong}>
                  {props.enclosure?.amount?.trim() || "—"}
                </Text>
              </Text>
              <Text style={[pdfStyles.encloseText, { marginRight: 14 }]}>
                {"Payment Mode: "}
                <Text style={pdfStyles.encloseStrong}>
                  {props.enclosure?.mode?.trim() || "—"}
                </Text>
              </Text>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end" }}>
                <Text style={pdfStyles.encloseText}>Instrument / Receipt No.</Text>
                {props.enclosure?.reference?.trim() ? (
                  <Text style={pdfStyles.encloseStrong}>
                    {` ${props.enclosure.reference.trim()}`}
                  </Text>
                ) : (
                  <View style={pdfStyles.encloseLine} />
                )}
              </View>
            </View>
            <View style={pdfStyles.encloseRow}>
              <Text style={[pdfStyles.encloseText, { marginRight: 18 }]}>
                {"Date: "}
                <Text style={pdfStyles.encloseStrong}>
                  {props.enclosure?.date?.trim() || "—"}
                </Text>
              </Text>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end" }}>
                <Text style={pdfStyles.encloseText}>Drawn on / Bank</Text>
                {props.enclosure?.bank?.trim() ? (
                  <Text style={pdfStyles.encloseStrong}>
                    {` ${props.enclosure.bank.trim()}`}
                  </Text>
                ) : (
                  <View style={pdfStyles.encloseLine} />
                )}
              </View>
            </View>
          </View>
          <View style={pdfStyles.pairGrid}>
            <SignBox
              title="Signature of Applicant 1"
              caption={`${props.client.name} · CNIC: ${props.client.cnic}`}
            />
            <SignBox
              title="Signature of Applicant 2 (If Applicable)"
              caption={
                extraApplicants[0]?.client.cnic?.trim()
                  ? `${extraApplicants[0].client.name} · CNIC: ${extraApplicants[0].client.cnic}`
                  : "CNIC:"
              }
            />
          </View>
        </View>

        <View wrap={false}>
          <SectionTitle>
            {`${officeSection}. For Office Use Only — Verification & Approvals`}
          </SectionTitle>
          <View style={pdfStyles.officeGrid}>
            <OfficeBox title="Prepared By" caption="Accountant" />
            <OfficeBox title="Reviewed By" caption="Director Operations" />
            <OfficeBox title="Approved By" caption="Chief Executive" />
          </View>
        </View>

        {isBooking && hasInstallments ? (
          <View>
            <SectionTitle>Payment Plan & Installment Schedule</SectionTitle>
            <LinedRow>
              <LinedField label="Application Form No." value={formNo} />
              <LinedField label="Unit Unique No." value={unitCode} />
              <LinedField label="Applicant Name" value={props.client.name} />
            </LinedRow>
            <LinedRow>
              <LinedField
                label="Total Unit Price"
                value={formatPdfRs(props.payment.netPrice)}
                strong
              />
              <LinedField
                label="Down Payment"
                value={
                  props.payment.downPayment ? formatPdfRs(props.payment.downPayment) : "—"
                }
                strong
              />
              <LinedField
                label="On Possession"
                value={
                  props.payment.possessionAmount &&
                  Number(props.payment.possessionAmount) > 0
                    ? formatPdfRs(props.payment.possessionAmount)
                    : "None"
                }
              />
              <LinedField label="Balance Due" value={formatPdfRs(balancePkr)} />
            </LinedRow>
            <View style={pdfStyles.planNote}>
              <Text style={pdfStyles.planNoteText}>
                {scheduleSummary.sentence}
                {scheduleSummary.roundingNote ? ` ${scheduleSummary.roundingNote}` : ""}
              </Text>
            </View>

            <View break style={{ marginTop: 8 }}>
              <View style={pdfStyles.schedHead}>
                <Text style={[pdfStyles.schedTh, { width: 36 }]}>#</Text>
                <Text style={[pdfStyles.schedTh, { width: 92 }]}>Due Date</Text>
                <Text style={[pdfStyles.schedTh, { width: 227 }]}>
                  Milestone Description
                </Text>
                <Text style={[pdfStyles.schedTh, { width: 110, textAlign: "right" }]}>
                  Amount (PKR)
                </Text>
                <Text style={[pdfStyles.schedTh, { width: 66, textAlign: "right" }]}>
                  Status
                </Text>
              </View>
              {props.installments!.map((inst, index) => {
                const description =
                  inst.label ||
                  (inst.type === "BALLOON"
                    ? `Balloon Payment #${inst.seq}`
                    : inst.type === "POSSESSION"
                      ? "Possession Payment"
                      : inst.type === "POST_POSSESSION"
                        ? "Post-Possession Payment"
                        : `Installment #${inst.seq}`);
                const status =
                  inst.status === "PAID"
                    ? "Paid"
                    : inst.status === "OVERDUE"
                      ? "Overdue"
                      : inst.status === "PARTIAL"
                        ? "Partial"
                        : "Pending";
                return (
                  <View
                    key={`${inst.seq}-${index}`}
                    style={pdfStyles.schedRow}
                    wrap={false}
                  >
                    <Text style={[pdfStyles.schedTd, { width: 36 }]}>{inst.seq}</Text>
                    <Text style={[pdfStyles.schedTd, { width: 92 }]}>
                      {dateLabel(inst.dueDate)}
                    </Text>
                    <Text style={[pdfStyles.schedTd, { width: 227 }]}>{description}</Text>
                    <Text style={[pdfStyles.schedTd, { width: 110, textAlign: "right" }]}>
                      {formatPdfRs(inst.amount)}
                    </Text>
                    <Text style={[pdfStyles.schedTd, { width: 66, textAlign: "right" }]}>
                      {status}
                    </Text>
                  </View>
                );
              })}
              <View style={pdfStyles.schedTotal} wrap={false}>
                <Text style={[pdfStyles.schedStrong, { width: 355 }]}>
                  {`Total Scheduled Commitment (${props.installments!.length} Milestones)`}
                </Text>
                <Text style={[pdfStyles.schedStrong, { width: 110, textAlign: "right" }]}>
                  {formatPdfRs(scheduleSummary.totalPkr)}
                </Text>
                <Text style={[pdfStyles.schedTd, { width: 66 }]}> </Text>
              </View>
            </View>

            <View wrap={false} style={{ marginTop: 8 }}>
              <SectionTitle>Payment Instructions & Banking Channels</SectionTitle>
              <View style={{ flexDirection: "row", marginBottom: 6 }}>
                {COMPANY_BANK_ACCOUNTS.map((bank) => (
                  <View key={bank.id} style={pdfStyles.bankCol}>
                    <Text style={pdfStyles.bankName}>{bank.bankName}</Text>
                    <Text style={pdfStyles.bankLine}>
                      Account Title: {bank.accountTitle}
                    </Text>
                    <Text style={pdfStyles.bankLine}>
                      {`Account #: ${bank.accountNo}  ·  Branch Code: ${bank.branchCode}`}
                    </Text>
                    <Text style={pdfStyles.bankLine}>Branch: {bank.branch}</Text>
                    <Text style={pdfStyles.bankLine}>IBAN: {bank.iban}</Text>
                    {bank.swiftCode ? (
                      <Text style={pdfStyles.bankLine}>SWIFT Code: {bank.swiftCode}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
              <BulletNote>
                All installment payments must be deposited via crossed cheque, demand
                draft, pay order, or bank transfer into the accounts listed above.
              </BulletNote>
              <BulletNote>
                {`Please write the Unit Unique No. (${unitCode}) and Application Form No. (${formNo}) on the reverse of all payment instruments.`}
              </BulletNote>
              <BulletNote>
                Cash payments are acknowledged only against an official computerized
                system receipt issued by the Sardar's Mall accounts office.
              </BulletNote>
              <View style={[pdfStyles.execGrid, { marginTop: 8 }]}>
                <View style={pdfStyles.execCell}>
                  <View style={pdfStyles.pairRule} />
                  <Text
                    style={pdfStyles.pairTitle}
                  >{`Client Signature: ${props.client.name}`}</Text>
                  <Text
                    style={pdfStyles.pairCaption}
                  >{`CNIC: ${props.client.cnic}`}</Text>
                </View>
                <View style={pdfStyles.execCell}>
                  <View style={pdfStyles.pairRule} />
                  <Text style={pdfStyles.pairTitle}>Authorized Officer / Director</Text>
                  <Text style={pdfStyles.pairCaption}>{COMPANY_LEGAL_NAME}</Text>
                </View>
              </View>
            </View>
          </View>
        ) : null}

        <PageFooter applicationFormNo={formNo} unitCode={unitCode} />
      </Page>

      <Page size="A4" style={pdfStyles.page}>
        <Text style={pdfStyles.docSection}>Terms and Conditions</Text>
        <View style={pdfStyles.docRule} />
        <LinedRow>
          <LinedField label="Application Form No." value={formNo} />
          <LinedField label="Unit Unique No." value={unitCode} />
        </LinedRow>
        {BOOKING_FORM_CONTENT.terms.map((term, index) => (
          <View key={term} style={pdfStyles.termLine}>
            <Text style={pdfStyles.termNo}>{String(index + 1).padStart(2, "0")}.</Text>
            <Text style={pdfStyles.termBody}>{term}</Text>
          </View>
        ))}
        <View wrap={false}>
          <View style={[pdfStyles.planNote, { marginTop: 4 }]}>
            <Text style={pdfStyles.planNoteText}>
              <Text style={{ fontWeight: 600 }}>Note: </Text>
              {BOOKING_FORM_CONTENT.note}
            </Text>
          </View>
          <Text style={[pdfStyles.declareLine, { marginTop: 6 }]}>
            <Text style={{ fontWeight: 600 }}>Declaration: </Text>
            {BOOKING_FORM_CONTENT.finalDeclaration}
          </Text>
          {closing}
        </View>
        <PageFooter applicationFormNo={formNo} unitCode={unitCode} />
      </Page>

      {props.appendix.include ? (
        <Page size="A4" style={pdfStyles.page}>
          <Text style={pdfStyles.docSection}>Appendix — Identification Copies</Text>
          <View style={pdfStyles.docRule} />
          <LinedRow>
            <LinedField label="Application Form No." value={formNo} />
            <LinedField label="Unit Unique No." value={unitCode} />
            <LinedField label="Applicant Name" value={props.client.name} />
          </LinedRow>
          <View style={pdfStyles.idGrid}>
            <AppendixCard
              title="Applicant CNIC — Front"
              name={props.client.name}
              cnic={props.client.cnic}
              image={applicantFront}
              emptyLabel="Attach Applicant CNIC (Front)"
            />
            <AppendixCard
              title="Applicant CNIC — Back"
              name={props.client.name}
              cnic={props.client.cnic}
              image={applicantBack}
              emptyLabel="Attach Applicant CNIC (Back)"
            />
            <AppendixCard
              title="Nominee CNIC — Front"
              name={nominee?.name}
              cnic={nominee?.cnic}
              image={nomineeFront}
              emptyLabel="No copy on file"
            />
            <AppendixCard
              title="Nominee CNIC — Back"
              name={nominee?.name}
              cnic={nominee?.cnic}
              image={nomineeBack}
              emptyLabel="No copy on file"
            />
          </View>
          <Text style={pdfStyles.planNoteText}>
            {`Each identification card slot above is assigned strictly to the named individual for application ${formNo} (Unit ${unitCode}). Any missing copy is intentionally left blank rather than substituted with another person's card.`}
          </Text>
          <PageFooter applicationFormNo={formNo} unitCode={unitCode} />
        </Page>
      ) : null}
    </Document>
  );
}
