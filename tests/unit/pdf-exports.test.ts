import React from "react";
import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { InstallmentSchedulePdf } from "@/features/installments/pdf/installment-schedule-document";
import { ClientLedgerPdf } from "@/features/reports/pdf/client-ledger-document";
import { ReportPdfDocument } from "@/features/reports/pdf/report-document";

function collectText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return collectText(node.props.children);
  }
  return "";
}

function findScheduleBTableRows(tree: React.ReactNode): string[][] {
  const tables: string[][][] = [];
  function walk(node: React.ReactNode) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return;
    const children = React.Children.toArray(node.props.children);
    if (children.length >= 2) {
      const firstRow = children[0];
      if (React.isValidElement<{ children?: React.ReactNode }>(firstRow)) {
        const headerCells = React.Children.toArray(firstRow.props.children).map((c) =>
          collectText(c).trim(),
        );
        if (headerCells[0] === "Sr #") {
          const allRows = children.flatMap((rowNode) => {
            if (!React.isValidElement<{ children?: React.ReactNode }>(rowNode)) return [];
            return [
              React.Children.toArray(rowNode.props.children).map((c) =>
                collectText(c).trim(),
              ),
            ];
          });
          tables.push(allRows);
          return;
        }
      }
    }
    children.forEach(walk);
  }
  walk(tree);
  return tables[0] ?? [];
}

describe("New PDF Document Renderers", () => {
  it("renders InstallmentSchedulePdf buffer without errors", async () => {
    const buf = await renderToBuffer(
      InstallmentSchedulePdf({
        bookingNo: "SM-BK-2026-0001",
        applicationFormNo: "SM-APP-001",
        bookingDate: new Date("2026-11-20T00:00:00Z"),
        plan: "4_YEAR_QUARTERLY",
        client: {
          title: "Mr",
          fullName: "Rahim Baz Khan",
          cnic: "11101-7634417-1",
          phone: "+92 336 1050888",
          address: "Sector F-10, Islamabad",
        },
        unit: {
          unitCode: "4F-08",
          floorName: "4th Floor",
          categoryName: "Office",
          grossAreaSqft: "500.00",
        },
        financials: {
          listPrice: "5000000.00",
          discountValue: "0.00",
          netPrice: "5000000.00",
          downPayment: "1250000.00",
          paidTotal: "1250000.00",
          balance: "3750000.00",
        },
        installments: [
          {
            seq: 1,
            label: "Installment #1",
            type: "REGULAR",
            dueDate: new Date("2026-12-05T00:00:00Z"),
            amount: "4101700.00",
            paidAmount: "0.00",
            status: "PENDING",
            receiptNo: null,
          },
        ],
        payments: [
          {
            receiptNo: "SM-REC-2026-0001",
            paidAt: new Date("2026-11-20T00:00:00Z"),
            method: "BANK_TRANSFER",
            amount: "1250000.00",
            surchargeAmount: "0.00",
          },
        ],
      }),
    );
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renders ClientLedgerPdf buffer without errors", async () => {
    const buf = await renderToBuffer(
      ClientLedgerPdf({
        data: {
          client: {
            id: "client-1",
            fullName: "Rahim Baz Khan",
            cnic: "11101-7634417-1",
            phone: "+92 336 1050888",
            email: "rahim@example.com",
            homeAddress: "House 123, Islamabad",
            postalAddress: "House 123, Islamabad",
          },
          nextOfKin: {
            name: "Baz Khan",
            relation: "Father",
            phone: "+92 300 1234567",
            cnic: "11101-1234567-1",
            address: "House 123, Islamabad",
          },
          units: [
            {
              unitId: "unit-1",
              unitCode: "4F-08",
              floorName: "4th Floor",
              amountPkr: "5000000.00",
              relationType: "BOOKED",
              date: new Date("2026-11-20T00:00:00Z"),
            },
          ],
          selectedUnitDetails: {
            unitId: "unit-1",
            unitCode: "4F-08",
            floorName: "4th Floor",
            categoryName: "Office",
            grossAreaSqft: "500.00",
            netAreaSqft: "450.00",
            ratePerSqftPkr: "12000.00",
            discountedRatePerSqftPkr: "10000.00",
            bookingNo: "SM-BK-2026-0001",
            applicationFormNo: "SM-APP-001",
            plan: "MONTHLY",
            status: "BOOKED",
          },
          financials: {
            listPrice: "6000000.00",
            discountValue: "1000000.00",
            discountPercent: 16.67,
            netPrice: "5000000.00",
            downPayment: "1250000.00",
            paidTotal: "1250000.00",
            surchargeAmount: "0.00",
            govtCharges: "0.00",
            remainingAmount: "3750000.00",
          },
          statement: {
            period: {
              startDate: "2026-11-01",
              endDate: "2026-11-30",
            },
            openingBalancePkr: "0.00",
            totalDebitsPkr: "5000000.00",
            totalCreditsPkr: "1250000.00",
            closingBalancePkr: "3750000.00",
            entries: [
              {
                date: new Date("2026-11-20T00:00:00Z"),
                description: "Booking 4F-08 Contract",
                receiptNo: null,
                debitPkr: "5000000.00",
                creditPkr: "0.00",
                runningBalancePkr: "5000000.00",
              },
              {
                date: new Date("2026-11-20T00:00:00Z"),
                description: "Down payment receipt",
                receiptNo: "SM-REC-2026-0001",
                debitPkr: "0.00",
                creditPkr: "1250000.00",
                runningBalancePkr: "3750000.00",
              },
            ],
          },
        },
      }),
    );
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renders ClientLedgerPdf with Schedule B installments and cumulative balance due", async () => {
    const buf = await renderToBuffer(
      ClientLedgerPdf({
        data: {
          client: {
            id: "client-1",
            fullName: "Rahim Baz Khan",
            cnic: "11101-7634417-1",
            phone: "+92 336 1050888",
            email: "rahim@example.com",
            homeAddress: "House 123, Islamabad",
            postalAddress: "House 123, Islamabad",
          },
          nextOfKin: {
            name: "Baz Khan",
            relation: "Father",
            phone: "+92 300 1234567",
            cnic: "11101-1234567-1",
            address: "House 123, Islamabad",
          },
          units: [
            {
              unitId: "unit-1",
              unitCode: "4F-08",
              floorName: "4th Floor",
              amountPkr: "140000.00",
              relationType: "BOOKED",
              date: new Date("2026-09-01T00:00:00Z"),
            },
          ],
          selectedUnitDetails: {
            unitId: "unit-1",
            unitCode: "4F-08",
            floorName: "4th Floor",
            categoryName: "Office",
            grossAreaSqft: "500",
            netAreaSqft: "450",
            bookingNo: "SM-BK-2026-0001",
            applicationFormNo: "SM-APP-001",
            plan: "CUSTOM",
            status: "BOOKED",
          },
          financials: {
            listPrice: "140000.00",
            discountValue: "0.00",
            netPrice: "140000.00",
            downPayment: "50000.00",
            paidTotal: "90000.00",
            surchargeAmount: "0.00",
            govtCharges: "0.00",
            remainingAmount: "50000.00",
          },
          scheduleRows: [
            {
              seq: 0,
              label: "Down Payment",
              type: "DOWN_PAYMENT",
              dueDate: new Date("2026-09-01T00:00:00Z"),
              amountPkr: "50000.00",
              paidDate: new Date("2026-09-01T00:00:00Z"),
              paidAmountPkr: "50000.00",
              receiptNo: "SM-REC-001",
              surchargePkr: "—",
              status: "PAID",
            },
            ...Array.from({ length: 14 }, (_, i) => ({
              seq: i + 1,
              label: `Installment #${i + 1}`,
              type: "REGULAR",
              dueDate: new Date("2026-10-20T00:00:00Z"),
              amountPkr: "40000.00",
              paidDate: null,
              paidAmountPkr: null,
              receiptNo: null,
              surchargePkr: "—",
              status: "PENDING",
            })),
          ],
          statement: {
            period: {
              startDate: "2026-09-01",
              endDate: "2026-10-31",
            },
            openingBalancePkr: "0.00",
            totalDebitsPkr: "140000.00",
            totalCreditsPkr: "90000.00",
            closingBalancePkr: "50000.00",
            entries: [],
          },
        },
      }),
    );
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renders ReportPdfDocument buffer without errors", async () => {
    const buf = await renderToBuffer(
      ReportPdfDocument({
        title: "COLLECTIONS REPORT",
        subtitle: "Monthly Collections Overview",
        filterDesc: "Period: This Month",
        stats: [{ label: "Total Collected", value: "Rs 14,00,000" }],
        columns: [
          { key: "receiptNo", label: "Receipt #", width: "20%", align: "center" },
          { key: "customer", label: "Customer", width: "40%", align: "left" },
          {
            key: "amount",
            label: "Amount (PKR)",
            width: "40%",
            align: "right",
            isMoney: true,
          },
        ],
        rows: [
          {
            receiptNo: "SM-REC-2026-0001",
            customer: "Rahim Baz Khan",
            amount: "1400000.00",
          },
        ],
        totals: {
          amount: "Rs 14,00,000",
        },
      }),
    );
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renders ClientLedgerPdf in print mode with signature blocks", async () => {
    const buf = await renderToBuffer(
      ClientLedgerPdf({
        mode: "print",
        data: {
          client: {
            id: "client-1",
            fullName: "Rahim Baz Khan",
            cnic: "11101-7634417-1",
            phone: "+92 336 1050888",
            email: "rahim@example.com",
            homeAddress: "House 123, Islamabad",
            postalAddress: "House 123, Islamabad",
          },
          nextOfKin: {
            name: "Baz Khan",
            relation: "Father",
            phone: "+92 300 1234567",
            cnic: "11101-1234567-1",
            address: "House 123, Islamabad",
          },
          units: [
            {
              unitId: "unit-1",
              unitCode: "4F-08",
              floorName: "4th Floor",
              amountPkr: "5000000.00",
              relationType: "BOOKED",
              date: new Date("2026-11-20T00:00:00Z"),
            },
          ],
          selectedUnitDetails: {
            unitId: "unit-1",
            unitCode: "4F-08",
            floorName: "4th Floor",
            categoryName: "Office",
            grossAreaSqft: "500.00",
            netAreaSqft: "450.00",
            ratePerSqftPkr: "12000.00",
            discountedRatePerSqftPkr: "10000.00",
            bookingNo: "SM-BK-2026-0001",
            applicationFormNo: "SM-APP-001",
            plan: "MONTHLY",
            status: "BOOKED",
          },
          financials: {
            listPrice: "6000000.00",
            discountValue: "1000000.00",
            discountPercent: 16.67,
            netPrice: "5000000.00",
            downPayment: "1250000.00",
            paidTotal: "1250000.00",
            surchargeAmount: "0.00",
            govtCharges: "0.00",
            remainingAmount: "3750000.00",
          },
          statement: {
            period: {
              startDate: "2026-11-01",
              endDate: "2026-11-30",
            },
            openingBalancePkr: "0.00",
            totalDebitsPkr: "5000000.00",
            totalCreditsPkr: "1250000.00",
            closingBalancePkr: "3750000.00",
            entries: [],
          },
        },
      }),
    );
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renders ClientLedgerPdf Schedule-B with exact 10-column order and shows Balance Due only when due date has passed", () => {
    const element = ClientLedgerPdf({
      asOfDate: new Date("2026-12-02T12:00:00Z"),
      data: {
        client: {
          id: "client-1",
          fullName: "Rahim Baz Khan",
          cnic: "11101-7634417-1",
          phone: "+92 336 1050888",
          email: "rahim@example.com",
          homeAddress: "House 123, Islamabad",
          postalAddress: "House 123, Islamabad",
        },
        nextOfKin: null,
        units: [
          {
            unitId: "unit-1",
            unitCode: "4F-08",
            floorName: "4th Floor",
            amountPkr: "320000.00",
            relationType: "BOOKED",
            date: new Date("2026-09-01T00:00:00Z"),
          },
        ],
        scheduleRows: [
          {
            seq: 0,
            label: "Down Payment",
            type: "DOWN_PAYMENT",
            dueDate: new Date("2026-09-01T00:00:00Z"),
            amountPkr: "50000.00",
            paidDate: new Date("2026-09-01T00:00:00Z"),
            paidAmountPkr: "50000.00",
            receiptNo: "SM-REC-001",
            surchargePkr: "—",
            status: "PAID",
          },
          {
            seq: 1,
            label: "Installment #1",
            type: "REGULAR",
            dueDate: new Date("2026-10-20T00:00:00Z"),
            amountPkr: "90000.00",
            paidDate: new Date("2026-10-25T00:00:00Z"),
            paidAmountPkr: "40000.00",
            receiptNo: "SM-REC-002",
            surchargePkr: "250.00",
            status: "PARTIAL",
          },
          {
            seq: 2,
            label: "Installment #2",
            type: "REGULAR",
            dueDate: new Date("2026-11-20T00:00:00Z"),
            amountPkr: "90000.00",
            paidDate: null,
            paidAmountPkr: null,
            receiptNo: null,
            surchargePkr: "—",
            status: "PENDING",
          },
          {
            seq: 3,
            label: "Installment #3",
            type: "REGULAR",
            dueDate: new Date("2026-12-27T00:00:00Z"),
            amountPkr: "90000.00",
            paidDate: null,
            paidAmountPkr: null,
            receiptNo: null,
            surchargePkr: "—",
            status: "PENDING",
          },
        ],
        statement: {
          period: { startDate: "2026-09-01", endDate: "2026-12-31" },
          openingBalancePkr: "0.00",
          totalDebitsPkr: "320000.00",
          totalCreditsPkr: "90000.00",
          closingBalancePkr: "230000.00",
          entries: [],
        },
      },
    });

    const rows = findScheduleBTableRows(element);
    expect(rows.length).toBe(6); // header + 4 schedule rows + totals row
    expect(rows[0]).toEqual([
      "Sr #",
      "Payment Milestone",
      "Due Date",
      "Due Amount",
      "Paid Date",
      "Paid Amount",
      "Surcharge",
      "Balance Due",
      "Receipt No",
      "Status",
    ]);

    // Down payment row
    expect(rows[1]?.[0]).toBe("0");
    expect(rows[1]?.[1]).toBe("Down Payment");
    expect(rows[1]?.[6]).toBe("—");
    expect(rows[1]?.[7]).toBe("Rs 0");
    expect(rows[1]?.[8]).toBe("SM-REC-001");
    expect(rows[1]?.[9]).toBe("PAID");

    // Past-due partial installment row: Surcharge before Balance Due, Receipt No before Status
    expect(rows[2]?.[0]).toBe("1");
    expect(rows[2]?.[1]).toBe("Installment #1");
    expect(rows[2]?.[6]).toBe("Rs 250");
    expect(rows[2]?.[7]).toBe("Rs 50,000");
    expect(rows[2]?.[8]).toBe("SM-REC-002");
    expect(rows[2]?.[9]).toBe("PARTIAL");

    // Second past-due unpaid installment row: cumulative pending Balance Due
    expect(rows[3]?.[0]).toBe("2");
    expect(rows[3]?.[7]).toBe("Rs 1,40,000");
    expect(rows[3]?.[9]).toBe("PENDING");

    // Future installment row (due date not passed): displays dash in Balance Due
    expect(rows[4]?.[0]).toBe("3");
    expect(rows[4]?.[7]).toBe("—");
    expect(rows[4]?.[9]).toBe("PENDING");

    // Totals row (merged first 3 cols -> 8 cells total)
    expect(rows[5]).toEqual([
      "TOTAL",
      "Rs 3,20,000",
      "—",
      "Rs 90,000",
      "—",
      "Rs 2,30,000",
      "—",
      "—",
    ]);
  });
});
