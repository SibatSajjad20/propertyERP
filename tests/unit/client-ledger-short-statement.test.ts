import React from "react";
import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  ClientLedgerPdf,
  computeScheduleRowsWithBalance,
  condenseScheduleForShortStatement,
} from "@/features/reports/pdf/client-ledger-document";
import type {
  ClientLedgerReportData,
  ClientLedgerScheduleRow,
} from "@/features/reports/queries";

function collectText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return collectText(node.props.children);
  }
  return "";
}

function makeFixtureData(
  scheduleRows: ClientLedgerScheduleRow[],
): ClientLedgerReportData {
  return {
    client: {
      id: "client-1",
      title: "Mr.",
      fullName: "Ahmad Khan",
      relationPrefix: "S/O",
      relationName: "Tariq Khan",
      cnic: "37405-1234567-1",
      phone: "0300-1234567",
      email: "ahmad@example.com",
      homeAddress: "House 12, Street 4, Rawalpindi",
      postalAddress: "House 12, Street 4, Rawalpindi",
    },
    nextOfKin: {
      name: "Bilal Khan",
      relation: "Brother",
      cnic: "37405-7654321-1",
      phone: "0301-7654321",
      address: "Rawalpindi",
    },
    units: [
      {
        unitId: "unit-1",
        unitCode: "GF-01",
        floorName: "Ground Floor",
        categoryName: "Retail",
        relationType: "BOOKED",
        bookingId: "booking-1",
        date: new Date("2025-01-01T00:00:00Z"),
        amountPkr: "2000000.00",
      },
    ],
    selectedUnitId: "unit-1",
    requiresUnitSelection: false,
    selectedUnitDetails: {
      unitId: "unit-1",
      unitCode: "GF-01",
      floorName: "Ground Floor",
      categoryName: "Retail",
      grossAreaSqft: "500",
      netAreaSqft: "450",
      ratePerSqftPkr: "4000.00",
      discountedRatePerSqftPkr: null,
      bookingNo: "BK-001",
      applicationFormNo: "FORM-001",
      plan: "MONTHLY",
      status: "ACTIVE",
    },
    financials: {
      listPrice: "2000000.00",
      discountValue: "0.00",
      netPrice: "2000000.00",
      downPayment: "500000.00",
      paidTotal: "750000.00",
      surchargeAmount: "0.00",
      govtCharges: "0.00",
      remainingAmount: "1250000.00",
    },
    scheduleRows,
    statement: {
      period: { startDate: "2025-01-01", endDate: "2026-12-31" },
      openingBalancePkr: "0.00",
      closingBalancePkr: "1250000.00",
      totalDebitsPkr: "2000000.00",
      totalCreditsPkr: "750000.00",
      entries: [],
    },
  };
}

describe("Client Ledger Short Statement", () => {
  const sampleSchedule: ClientLedgerScheduleRow[] = [
    {
      seq: 0,
      label: "Down Payment",
      type: "DOWN_PAYMENT",
      dueDate: "2025-01-01",
      amountPkr: "500000.00",
      paidDate: "2025-01-01",
      paidAmountPkr: "500000.00",
      receiptNo: "RCP-000",
      surchargePkr: "—",
      status: "PAID",
    },
    {
      seq: 1,
      label: "Installment #1",
      type: "REGULAR",
      dueDate: "2025-02-01",
      amountPkr: "200000.00",
      paidDate: "2025-02-01",
      paidAmountPkr: "200000.00",
      receiptNo: "RCP-001",
      surchargePkr: "—",
      status: "PAID",
    },
    {
      seq: 2,
      label: "Installment #2",
      type: "REGULAR",
      dueDate: "2025-03-01",
      amountPkr: "200000.00",
      paidDate: "2025-03-05",
      paidAmountPkr: "50000.00",
      receiptNo: "RCP-002",
      surchargePkr: "—",
      status: "PARTIAL",
    },
    {
      seq: 3,
      label: "Installment #3",
      type: "REGULAR",
      dueDate: "2025-04-01",
      amountPkr: "200000.00",
      paidDate: null,
      paidAmountPkr: "0.00",
      receiptNo: "—",
      surchargePkr: "1500.00",
      status: "OVERDUE",
    },
    {
      seq: 4,
      label: "Installment #4",
      type: "REGULAR",
      dueDate: "2025-05-01",
      amountPkr: "200000.00",
      paidDate: null,
      paidAmountPkr: "0.00",
      receiptNo: "—",
      surchargePkr: "—",
      status: "PENDING",
    },
    {
      seq: 5,
      label: "Balloon Payment #1",
      type: "BALLOON",
      dueDate: "2025-06-01",
      amountPkr: "400000.00",
      paidDate: null,
      paidAmountPkr: "0.00",
      receiptNo: "—",
      surchargePkr: "—",
      status: "PENDING",
    },
    {
      seq: 6,
      label: "Possession Payment",
      type: "POSSESSION",
      dueDate: "2025-12-01",
      amountPkr: "300000.00",
      paidDate: null,
      paidAmountPkr: "0.00",
      receiptNo: "—",
      surchargePkr: "—",
      status: "PENDING",
    },
  ];

  it("keeps paid and partially paid rows itemized and separates unpaid rows by installments, balloons, and possession", () => {
    const asOf = new Date("2025-04-15T00:00:00Z");
    const full = computeScheduleRowsWithBalance(sampleSchedule, asOf);
    const short = condenseScheduleForShortStatement(full);

    // 3 itemized (Down Payment, Inst #1 PAID, Inst #2 PARTIAL) + 3 summary rows (Installments, Balloon, Possession)
    expect(short.rows).toHaveLength(6);
    expect(short.rows[0]!.label).toBe("Down Payment");
    expect(short.rows[1]!.label).toBe("Installment #1");
    expect(short.rows[2]!.label).toBe("Installment #2");

    const unpaidInstallments = short.rows[3]!;
    expect(unpaidInstallments.isSummary).toBe(true);
    expect(unpaidInstallments.seqLabel).toBe("—");
    expect(unpaidInstallments.label).toBe("Unpaid Installments (2)");
    expect(unpaidInstallments.dueAmt).toBe(400000);
    expect(unpaidInstallments.paidAmt).toBe(0);
    expect(unpaidInstallments.surchargePkr).toBe("1500.00");
    expect(unpaidInstallments.status).toBe("OVERDUE");
    expect(unpaidInstallments.balanceDue).toBe(400000);
    expect(unpaidInstallments.dueDate).toBe("2025-04-01");
    expect(unpaidInstallments.dueDateEnd).toBe("2025-05-01");

    const unpaidBalloon = short.rows[4]!;
    expect(unpaidBalloon.isSummary).toBe(true);
    expect(unpaidBalloon.seqLabel).toBe("—");
    expect(unpaidBalloon.label).toBe("Unpaid Balloon (1)");
    expect(unpaidBalloon.dueAmt).toBe(400000);
    expect(unpaidBalloon.paidAmt).toBe(0);
    expect(unpaidBalloon.surchargePkr).toBe("—");
    expect(unpaidBalloon.status).toBe("UNPAID");
    expect(unpaidBalloon.balanceDue).toBe(400000);
    expect(unpaidBalloon.dueDate).toBe("2025-06-01");
    expect(unpaidBalloon.dueDateEnd).toBeNull();

    const unpaidPossession = short.rows[5]!;
    expect(unpaidPossession.isSummary).toBe(true);
    expect(unpaidPossession.seqLabel).toBe("—");
    expect(unpaidPossession.label).toBe("Unpaid Possession (1)");
    expect(unpaidPossession.dueAmt).toBe(300000);
    expect(unpaidPossession.paidAmt).toBe(0);
    expect(unpaidPossession.surchargePkr).toBe("—");
    expect(unpaidPossession.status).toBe("UNPAID");
    expect(unpaidPossession.balanceDue).toBe(300000);
    expect(unpaidPossession.dueDate).toBe("2025-12-01");
    expect(unpaidPossession.dueDateEnd).toBeNull();

    // Totals match full schedule exactly
    expect(short.totalDue).toBe(full.totalDue);
    expect(short.totalPaid).toBe(full.totalPaid);
    expect(short.totalBalanceDue).toBe(full.totalBalanceDue);
  });

  it("omits balloon and possession summary rows when none are unpaid", () => {
    const noBalloonOrPossession = sampleSchedule.filter(
      (r) => r.type !== "BALLOON" && r.type !== "POSSESSION",
    );
    const full = computeScheduleRowsWithBalance(
      noBalloonOrPossession,
      new Date("2025-04-15T00:00:00Z"),
    );
    const short = condenseScheduleForShortStatement(full);

    // 3 itemized + 1 unpaid installments row only
    expect(short.rows).toHaveLength(4);
    expect(short.rows[3]!.label).toBe("Unpaid Installments (2)");
  });

  it("omits the summary rows when all installments are fully paid", () => {
    const allPaid: ClientLedgerScheduleRow[] = sampleSchedule
      .slice(0, 2)
      .map((r) => ({ ...r, status: "PAID", paidAmountPkr: r.amountPkr }));
    const full = computeScheduleRowsWithBalance(
      allPaid,
      new Date("2025-04-15T00:00:00Z"),
    );
    const short = condenseScheduleForShortStatement(full);

    expect(short.rows).toHaveLength(2);
    expect(short.rows.every((r) => !r.isSummary)).toBe(true);
    expect(short.totalBalanceDue).toBe(0);
  });

  it("marks all summary rows as UNPAID when no unpaid milestones are overdue", () => {
    const pendingOnly = sampleSchedule.map((r) =>
      r.status === "OVERDUE" ? { ...r, status: "PENDING" } : r,
    );
    const full = computeScheduleRowsWithBalance(
      pendingOnly,
      new Date("2025-03-10T00:00:00Z"),
    );
    const short = condenseScheduleForShortStatement(full);
    const summaryRows = short.rows.filter((r) => r.isSummary);

    expect(summaryRows).toHaveLength(3);
    expect(summaryRows.every((r) => r.status === "UNPAID")).toBe(true);
  });

  it("renders a valid PDF buffer for the short statement variant", async () => {
    const data = makeFixtureData(sampleSchedule);
    const element = ClientLedgerPdf({
      data,
      mode: "print",
      variant: "short",
      asOfDate: new Date("2025-04-15T00:00:00Z"),
    });

    const text = collectText(element);
    expect(text).toContain("Account Statement — Concise (GF-01)");
    expect(text).toContain("Payment Summary (Paid Installments & Remaining Balance)");
    expect(text).toContain("Unpaid Installments (2)");
    expect(text).toContain("Unpaid Balloon (1)");
    expect(text).toContain("Unpaid Possession (1)");
    expect(text).not.toContain("Balloon Payment #1");

    const buf = await renderToBuffer(element);
    expect(buf.byteLength).toBeGreaterThan(1000);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
