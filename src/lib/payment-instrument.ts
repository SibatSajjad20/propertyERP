import type { PaymentMethod } from "@/db/schema/enums";

export type InstrumentField = "chequeNo" | "bank";

export type InstrumentIssue = {
  field: InstrumentField;
  message: string;
};

export function paymentInstrumentIssues(
  method: PaymentMethod | undefined,
  chequeNo: string | null | undefined,
  bank: string | null | undefined,
): InstrumentIssue[] {
  if (!method || method === "CASH") return [];
  const issues: InstrumentIssue[] = [];
  const cheque = (chequeNo ?? "").trim();
  const bankName = (bank ?? "").trim();

  if ((method === "CHEQUE" || method === "PAY_ORDER") && cheque.length < 3) {
    issues.push({
      field: "chequeNo",
      message:
        method === "CHEQUE"
          ? "Cheque number is required."
          : "Pay order / instrument number is required.",
    });
  }
  if (method === "BANK_TRANSFER" && cheque.length > 0 && cheque.length < 3) {
    issues.push({
      field: "chequeNo",
      message: "Reference number looks too short.",
    });
  }
  if (bankName.length < 2) {
    issues.push({
      field: "bank",
      message: "Bank name is required for this payment method.",
    });
  }
  return issues;
}
