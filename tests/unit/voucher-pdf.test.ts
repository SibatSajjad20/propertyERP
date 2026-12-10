import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  VoucherPdfDocument,
  type VoucherPdfData,
} from "@/features/billing/pdf/voucher-document";
import { buildInvoiceLineItems } from "@/features/billing/invoice-breakdown";
import { VOUCHER_STAMPS } from "@/features/billing/stamp-status";

const baseReceipt: VoucherPdfData = {
  kind: "RECEIPT",
  voucherNo: "SM-REC-2026-0042",
  issueDate: new Date("2026-12-25T10:00:00Z"),
  paymentTypeLabel: "Installment #4",
  amountPkr: "2500000.00",
  remainingBalancePkr: "7500000.00",
  paymentMethod: "PAY_ORDER",
  bankName: "United Bank Limited (UBL)",
  instrumentNo: "Pay Order #654986452",
  bookingRef: "SM-BK-2026-0009",
  clientTitle: "Mr",
  clientName: "Amir Younus Khan",
  clientRelationPrefix: "S/O",
  clientRelationName: "Younus Khan",
  clientCnic: "11101-885652-8",
  clientPhone: "0300-1234567",
  unitCode: "8F-RA21",
  floorName: "8th Floor",
  unitType: "2 Bed Apartment",
  areaSqft: "1592",
  stamp: VOUCHER_STAMPS.PAID,
  narration:
    "Received with thanks from Amir Younus Khan (Installment #4) via Pay Order in United Bank Limited (UBL), Pay Order #654986452.",
  preparedBy: "Accounts Officer",
  signatoryName: "Afnan Khan",
  signatoryDesignation: "Director",
};

describe("buildInvoiceLineItems", () => {
  it("builds a detailed single-installment line item with chargeable days and surcharge note", () => {
    const result = buildInvoiceLineItems({
      invoice: {
        category: "INSTALLMENT",
        title: "Installment #1",
        principalAmount: "1780500.00",
        surchargeAmount: "104159.25",
        paidBeforeIssue: "0.00",
        amountDue: "1884659.25",
        issueDate: new Date("2026-12-10T00:00:00Z"),
        dueDate: new Date("2026-12-16T00:00:00Z"),
      },
      linkedInstallments: [
        {
          id: "inst-1",
          seq: 1,
          type: "REGULAR",
          label: "Installment #1",
          dueDate: new Date("2026-07-16T00:00:00Z"),
          amount: "1780500.00",
          paidAmount: "0.00",
          status: "OVERDUE",
          surchargeWaived: false,
          surchargeWaivedAmount: "0.00",
          surchargePaidAmount: "0.00",
        },
      ],
      booking: { downPayment: "1000000.00", surchargeExempt: false },
    });

    expect(result.lineItems).toHaveLength(1);
    const [row] = result.lineItems;
    expect(row?.label).toBe("Installment #1");
    expect(row?.subtitle).toBe("Scheduled Installment");
    expect(row?.principalDuePkr).toBe("1780500.00");
    expect(row?.surchargePkr).toBe("104159.25");
    expect(row?.totalDuePkr).toBe("1884659.25");
    expect(row?.chargeableDays).toBeGreaterThan(0);
    expect(row?.surchargeNote).toContain("chargeable day");
  });

  it("reconciles multi-installment consolidated invoice with down payment balance and surcharge", () => {
    const result = buildInvoiceLineItems({
      invoice: {
        category: "CONSOLIDATED",
        title: "Down Payment Balance + Installment #1, Balloon #2",
        principalAmount: "1500000.00",
        surchargeAmount: "25000.00",
        paidBeforeIssue: "200000.00",
        amountDue: "1325000.00",
        issueDate: new Date("2026-12-10T00:00:00Z"),
        dueDate: new Date("2026-12-20T00:00:00Z"),
      },
      linkedInstallments: [
        {
          id: "inst-1",
          seq: 1,
          type: "REGULAR",
          label: "Installment #1",
          dueDate: new Date("2026-09-01T00:00:00Z"),
          amount: "500000.00",
          paidAmount: "200000.00",
          status: "PARTIAL",
          surchargeWaived: false,
          surchargeWaivedAmount: "0.00",
          surchargePaidAmount: "0.00",
        },
        {
          id: "inst-2",
          seq: 2,
          type: "BALLOON",
          label: null,
          dueDate: new Date("2026-10-01T00:00:00Z"),
          amount: "600000.00",
          paidAmount: "0.00",
          status: "OVERDUE",
          surchargeWaived: false,
          surchargeWaivedAmount: "0.00",
          surchargePaidAmount: "0.00",
        },
      ],
      booking: { downPayment: "400000.00", surchargeExempt: false },
    });

    expect(result.lineItems).toHaveLength(3);
    expect(result.lineItems[0]?.label).toBe("Down Payment Balance");
    expect(result.lineItems[1]?.label).toBe("Installment #1");
    expect(result.lineItems[2]?.label).toBe("Balloon #2");
    expect(result.lineItems[2]?.subtitle).toBe("Annual Balloon Payment");

    const sumTotal = result.lineItems.reduce((sum, r) => sum + Number(r.totalDuePkr), 0);
    expect(sumTotal).toBeCloseTo(1325000, 2);
  });

  it("handles exempt bookings cleanly with Rs 0 surcharge note", () => {
    const result = buildInvoiceLineItems({
      invoice: {
        category: "INSTALLMENT",
        title: "Installment #2",
        principalAmount: "450000.00",
        surchargeAmount: "0.00",
        paidBeforeIssue: "0.00",
        amountDue: "450000.00",
        issueDate: new Date("2026-12-10T00:00:00Z"),
        dueDate: new Date("2026-12-20T00:00:00Z"),
      },
      linkedInstallments: [
        {
          id: "inst-2",
          seq: 2,
          type: "REGULAR",
          label: "Installment #2",
          dueDate: new Date("2026-08-01T00:00:00Z"),
          amount: "450000.00",
          paidAmount: "0.00",
          status: "OVERDUE",
          surchargeWaived: false,
          surchargeWaivedAmount: "0.00",
          surchargePaidAmount: "0.00",
        },
      ],
      booking: { surchargeExempt: true },
    });

    expect(result.lineItems[0]?.surchargePkr).toBe("0.00");
    expect(result.lineItems[0]?.surchargeNote).toBe("Booking surcharge exempt");
  });
});

describe("VoucherPdfDocument", () => {
  it("renders a valid Dual Copy Payment Receipt PDF", async () => {
    const buf = await renderToBuffer(
      VoucherPdfDocument({ data: baseReceipt, copyMode: "dual" }),
    );
    expect(buf.byteLength).toBeGreaterThan(2000);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("renders a valid Client Copy Payment Invoice PDF with itemized breakdown, bank details & OVERDUE stamp", async () => {
    const invoice: VoucherPdfData = {
      ...baseReceipt,
      kind: "INVOICE",
      voucherNo: "SM-INV-2026-0011",
      dueDate: new Date("2026-12-01T00:00:00Z"),
      invoiceCategory: "INSTALLMENT",
      principalPkr: "2500000.00",
      surchargePkr: "12500.00",
      paidBeforePkr: "500000.00",
      amountPkr: "2012500.00",
      contractTotalPkr: "12500000.00",
      contractPaidPkr: "5000000.00",
      remainingBalancePkr: "7500000.00",
      paymentPlan: "QUARTERLY",
      applicationFormNo: "SM-AF-2026-0009",
      registrationNo: "SM-REG-2026-0009",
      clientAddress: "House 12, Street 4, Sector F-8/3, Islamabad",
      lineItems: [
        {
          label: "Installment #4",
          subtitle: "Scheduled Installment",
          dueDate: new Date("2026-10-15T00:00:00Z"),
          scheduledPkr: "2500000.00",
          paidBeforePkr: "500000.00",
          principalDuePkr: "2000000.00",
          surchargePkr: "12500.00",
          totalDuePkr: "2012500.00",
          daysPastDue: 43,
          chargeableDays: 13,
          surchargeNote: "13 chargeable days @ 0.05%/day",
        },
      ],
      stamp: VOUCHER_STAMPS.OVERDUE,
      narration:
        "Payment reminder for Amir Younus Khan (Installment #4 — Unit 8F-RA21), payable on or before 01 Dec 2026.",
      notes: "Kindly deposit before month-end to avoid further daily surcharge accrual.",
      company: {
        projectName: "Sardar's Mall",
        legalName: "ASSH Developers (Pvt) Ltd",
        bankName: "United Bank Limited (UBL)",
        accountTitle: "ASSH Developers (Pvt) Ltd",
        iban: "PK00UNIL0109000123456789",
      },
    };
    const buf = await renderToBuffer(
      VoucherPdfDocument({ data: invoice, copyMode: "client" }),
    );
    expect(buf.byteLength).toBeGreaterThan(2000);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("renders a valid Dual Copy (2-page) Payment Invoice PDF with consolidated line items", async () => {
    const invoice: VoucherPdfData = {
      ...baseReceipt,
      kind: "INVOICE",
      voucherNo: "SM-INV-2026-0018",
      paymentTypeLabel: "Installment #1, Installment #2",
      dueDate: new Date("2026-12-20T00:00:00Z"),
      principalPkr: "1200000.00",
      surchargePkr: "15000.00",
      paidBeforePkr: "0.00",
      amountPkr: "1215000.00",
      lineItems: [
        {
          label: "Installment #1",
          subtitle: "Scheduled Installment",
          dueDate: new Date("2026-09-20T00:00:00Z"),
          scheduledPkr: "600000.00",
          paidBeforePkr: "0.00",
          principalDuePkr: "600000.00",
          surchargePkr: "15000.00",
          totalDuePkr: "615000.00",
          chargeableDays: 50,
          surchargeNote: "50 chargeable days @ 0.05%/day",
        },
        {
          label: "Installment #2",
          subtitle: "Scheduled Installment",
          dueDate: new Date("2026-12-20T00:00:00Z"),
          scheduledPkr: "600000.00",
          paidBeforePkr: "0.00",
          principalDuePkr: "600000.00",
          surchargePkr: "0.00",
          totalDuePkr: "600000.00",
          surchargeNote: null,
        },
      ],
      stamp: VOUCHER_STAMPS.UNPAID,
      narration:
        "Payment reminder for Amir Younus Khan (Installment #1, Installment #2 — Unit 8F-RA21), payable on or before 20 Dec 2026.",
    };
    const buf = await renderToBuffer(
      VoucherPdfDocument({ data: invoice, copyMode: "dual" }),
    );
    expect(buf.byteLength).toBeGreaterThan(3000);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
