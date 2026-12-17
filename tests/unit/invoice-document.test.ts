import React from "react";
import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { InvoicePdfDocument } from "@/features/billing/pdf/invoice-document";
import type { VoucherPdfData } from "@/features/billing/pdf/voucher-document";

function countPdfPages(buffer: Buffer): number {
  const matches = buffer.toString("latin1").match(/\/Type\s*\/Page\b/g);
  return matches ? matches.length : 0;
}

const sampleInvoice: VoucherPdfData = {
  kind: "INVOICE",
  voucherNo: "SM-INV-2026-0021",
  issueDate: new Date("2026-12-16T00:00:00Z"),
  dueDate: new Date("2026-12-23T00:00:00Z"),
  bookingRef: "SM-BK-2026-0014",
  applicationFormNo: "SM-8F-RA21-26-019",
  clientName: "Syed Asad Jamil",
  clientRelationPrefix: "S/O",
  clientRelationName: "Syed Jamil Ahmed",
  clientCnic: "37405-1234567-1",
  clientPhone: "0300-1234567",
  clientAddress: "House 12, Street 4, Sector F-8/3, Islamabad",
  unitCode: "Apartment No. 8F-RA21",
  unitType: "2-BED",
  floorName: "8th",
  areaSqft: "1592",
  paymentPlan: "MONTHLY",
  contractTotalPkr: "33608000.00",
  contractPaidPkr: "5658948.00",
  remainingBalancePkr: "27949052.00",
  paymentTypeLabel: "Down Payment Balance",
  invoiceCategory: "DOWN_PAYMENT",
  principalPkr: "8402000.00",
  paidBeforePkr: "5658948.00",
  surchargePkr: "0.00",
  amountPkr: "2743052.00",
  narration:
    "Payment reminder for Syed Asad Jamil (Down Payment Balance — Unit Apartment No. 8F-RA21), payable on or before 23 Dec 2026.",
  notes: "Kindly deposit before month-end to avoid late surcharge.",
  stamp: {
    code: "UNPAID",
    label: "PAYMENT DUE",
    tone: "info",
  },
};

describe("InvoicePdfDocument layout", () => {
  it("fits a single-item invoice (with note) on exactly 1 page in client mode", async () => {
    const buffer = await renderToBuffer(
      React.createElement(InvoicePdfDocument, {
        data: sampleInvoice,
        copyMode: "client",
      }) as Parameters<typeof renderToBuffer>[0],
    );
    expect(countPdfPages(buffer)).toBe(1);
  });

  it("fits a single-item invoice on exactly 2 pages in dual mode (1 per copy)", async () => {
    const buffer = await renderToBuffer(
      React.createElement(InvoicePdfDocument, {
        data: sampleInvoice,
        copyMode: "dual",
      }) as Parameters<typeof renderToBuffer>[0],
    );
    expect(countPdfPages(buffer)).toBe(2);
  });
});
