import { describe, expect, it } from "vitest";
import {
  resolveInvoiceStamp,
  resolveReceiptStamp,
} from "@/features/billing/stamp-status";

describe("resolveReceiptStamp", () => {
  it("returns VOIDED when voided regardless of source", () => {
    expect(resolveReceiptStamp({ source: "payment", isVoided: true }).code).toBe(
      "VOIDED",
    );
  });

  it("returns TOKEN_RECEIVED for active token receipts and CANCELLED if cancelled", () => {
    expect(resolveReceiptStamp({ source: "token" }).code).toBe("TOKEN_RECEIVED");
    expect(
      resolveReceiptStamp({ source: "token", isCancelledOrReversed: true }).code,
    ).toBe("CANCELLED");
  });

  it("distinguishes PAID vs PARTIALLY_PAID on down payments", () => {
    expect(
      resolveReceiptStamp({
        source: "down-payment",
        requiredAmount: "1000000",
        settledAmount: "400000",
      }).code,
    ).toBe("PARTIALLY_PAID");

    expect(
      resolveReceiptStamp({
        source: "down-payment",
        requiredAmount: "1000000",
        settledAmount: "1000000",
      }).code,
    ).toBe("PAID");
  });

  it("distinguishes PAID vs PARTIALLY_PAID on installment payments", () => {
    expect(
      resolveReceiptStamp({
        source: "payment",
        allocatedInstallmentStatuses: ["PAID", "PARTIAL"],
      }).code,
    ).toBe("PARTIALLY_PAID");

    expect(
      resolveReceiptStamp({
        source: "payment",
        allocatedInstallmentStatuses: ["PAID", "PAID"],
      }).code,
    ).toBe("PAID");
  });
});

describe("resolveInvoiceStamp", () => {
  const now = new Date("2026-12-09T12:00:00Z");

  it("returns PAID and CANCELLED as terminal statuses", () => {
    expect(resolveInvoiceStamp({ status: "PAID", dueDate: "2026-11-01", now }).code).toBe(
      "PAID",
    );
    expect(
      resolveInvoiceStamp({ status: "CANCELLED", dueDate: "2026-11-01", now }).code,
    ).toBe("CANCELLED");
  });

  it("returns OVERDUE when due date has passed on open invoice", () => {
    expect(
      resolveInvoiceStamp({
        status: "UNPAID",
        dueDate: "2026-12-01T00:00:00Z",
        now,
      }).code,
    ).toBe("OVERDUE");
  });

  it("returns PARTIALLY_PAID or UNPAID for future open invoices", () => {
    expect(
      resolveInvoiceStamp({
        status: "PARTIAL",
        dueDate: "2027-01-15T00:00:00Z",
        paidAmount: "200000",
        now,
      }).code,
    ).toBe("PARTIALLY_PAID");

    expect(
      resolveInvoiceStamp({
        status: "UNPAID",
        dueDate: "2027-01-15T00:00:00Z",
        paidAmount: "0",
        now,
      }).code,
    ).toBe("UNPAID");
  });
});
