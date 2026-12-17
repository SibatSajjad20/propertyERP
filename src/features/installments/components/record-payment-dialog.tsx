"use client";

import * as React from "react";
import { CheckCircle, Info, Warning } from "@phosphor-icons/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PaymentCategory, PaymentMethod } from "@/db/schema/enums";
import { allocatePayment } from "@/features/sales/calculator";
import { cn } from "@/lib/cn";
import { formatPkr, parseDecimal } from "@/lib/money";
import { recordInstallmentPayment } from "../actions";
import {
  computeCategoryDueInfo,
  computePrincipalForPreview,
  shouldShowBankFields,
  type InitialPaymentPreset,
} from "../payment-form-helpers";
import { paymentInstrumentIssues } from "@/lib/payment-instrument";
import type { BookingScheduleDetail } from "../queries";
import { summarizeBookingSurcharges } from "../surcharge";
import type { PrintableReceiptData } from "./payment-receipt-dialog";
import {
  PaymentProofUpload,
  type PaymentProofValue,
} from "@/features/documents/components/payment-proof-upload";

export type { InitialPaymentPreset };

export interface RecordPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: BookingScheduleDetail;
  client: { fullName: string; cnic: string; phone: string };
  initialPreset?: InitialPaymentPreset | null;
  onPaymentSuccess?: (receipt: PrintableReceiptData) => void;
}

export function RecordPaymentDialog({
  open,
  onOpenChange,
  booking,
  client,
  initialPreset,
  onPaymentSuccess,
}: RecordPaymentDialogProps) {
  const isDownPaymentSettled =
    parseDecimal(booking.paidTotal || "0") >= parseDecimal(booking.downPayment || "0");
  const defaultCategory: PaymentCategory = isDownPaymentSettled
    ? "INSTALLMENT"
    : "DOWN_PAYMENT";

  const resolveInitialCategory = React.useCallback((): PaymentCategory => {
    const requested = initialPreset?.category ?? defaultCategory;
    if (isDownPaymentSettled && requested === "DOWN_PAYMENT") {
      return "INSTALLMENT";
    }
    return requested;
  }, [initialPreset?.category, defaultCategory, isDownPaymentSettled]);

  const [amountPkr, setAmountPkr] = React.useState(initialPreset?.amountPkr ?? "");
  const [category, setCategory] = React.useState<PaymentCategory>(resolveInitialCategory);
  const [surchargeAmountPkr, setSurchargeAmountPkr] = React.useState("");
  const [method, setMethod] = React.useState<PaymentMethod>("CASH");
  const [chequeNo, setChequeNo] = React.useState("");
  const [bank, setBank] = React.useState("");
  const [paidAt, setPaidAt] = React.useState(new Date().toISOString().split("T")[0]!);
  const [notes, setNotes] = React.useState("");
  const [proof, setProof] = React.useState<PaymentProofValue | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<
    Partial<Record<"amount" | "chequeNo" | "bank", string>>
  >({});
  const [wasOpen, setWasOpen] = React.useState(open);
  const idempotencyKeyRef = React.useRef<string>("");

  if (open && !wasOpen) {
    setWasOpen(true);
    setCategory(resolveInitialCategory());
    setAmountPkr(initialPreset?.amountPkr ?? "");
    setSurchargeAmountPkr("");
    setMethod("CASH");
    setChequeNo("");
    setBank("");
    setPaidAt(new Date().toISOString().split("T")[0]!);
    setNotes("");
    setProof(null);
    setError(null);
    setFieldErrors({});
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const effectiveCategory: PaymentCategory =
    isDownPaymentSettled && category === "DOWN_PAYMENT" ? "INSTALLMENT" : category;

  const showBankFields = shouldShowBankFields(method);

  const asOfDate = React.useMemo(() => {
    if (!paidAt) return new Date();
    const parsed = new Date(paidAt);
    return isNaN(parsed.getTime()) ? new Date() : parsed;
  }, [paidAt]);

  const surchargeSummary = React.useMemo(
    () =>
      summarizeBookingSurcharges(
        booking.schedule,
        booking.surchargeExempt ?? false,
        asOfDate,
      ),
    [booking.schedule, booking.surchargeExempt, asOfDate],
  );
  const totalSurchargeDuePaisa = parseDecimal(surchargeSummary.totalNetDuePkr);

  const categoryDueInfo = React.useMemo(
    () =>
      computeCategoryDueInfo({
        category: effectiveCategory,
        schedule: booking.schedule,
        downPayment: booking.downPayment,
        paidTotal: booking.paidTotal,
        surchargeExempt: booking.surchargeExempt ?? false,
        asOfDate,
      }),
    [
      effectiveCategory,
      booking.schedule,
      booking.downPayment,
      booking.paidTotal,
      booking.surchargeExempt,
      asOfDate,
    ],
  );

  React.useEffect(() => {
    if (open) {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
  }, [open, booking.id, amountPkr, effectiveCategory]);

  // Compute live waterfall allocation preview (principal only; never for SURCHARGE-only)
  const allocationPreview = React.useMemo(() => {
    const principalPkr = computePrincipalForPreview(
      effectiveCategory,
      amountPkr,
      surchargeAmountPkr,
    );
    if (!principalPkr) return null;

    try {
      const instRows = booking.schedule.map((i) => ({
        id: i.id,
        seq: i.seq,
        dueDate: new Date(i.dueDate),
        amount: i.amount,
        paidAmount: i.paidAmount,
        status: i.status,
      }));

      return allocatePayment({
        paymentAmountPkr: principalPkr,
        currentPaidTotalPkr: booking.paidTotal,
        netPricePkr: booking.netPrice,
        downPaymentPkr: booking.downPayment,
        installments: instRows,
      });
    } catch {
      return null;
    }
  }, [effectiveCategory, amountPkr, surchargeAmountPkr, booking]);

  const isSurchargeBlocked =
    effectiveCategory === "SURCHARGE" && totalSurchargeDuePaisa <= 0n;

  function handleMethodChange(val: PaymentMethod) {
    setMethod(val);
    if (!shouldShowBankFields(val)) {
      setChequeNo("");
      setBank("");
    }
  }

  function handleCategoryChange(val: PaymentCategory) {
    setCategory(val);
    setError(null);
    if (val === "SURCHARGE") {
      setSurchargeAmountPkr("");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const trimmed = amountPkr.replace(/,/g, "").trim();
    if (!trimmed || isNaN(Number(trimmed)) || Number(trimmed) <= 0) {
      setFieldErrors({ amount: "Enter a valid payment amount greater than 0." });
      setError("Enter a valid payment amount greater than 0.");
      return;
    }

    const instrument = paymentInstrumentIssues(method, chequeNo, bank);
    if (instrument.length > 0) {
      const next: Partial<Record<"amount" | "chequeNo" | "bank", string>> = {};
      for (const item of instrument) next[item.field] = item.message;
      setFieldErrors(next);
      setError(instrument[0]!.message);
      return;
    }

    const amountPaisa = parseDecimal(trimmed);

    if (effectiveCategory === "SURCHARGE") {
      if (totalSurchargeDuePaisa <= 0n) {
        setError(
          booking.surchargeExempt
            ? "This booking is exempt from late payment surcharge."
            : "No surcharge is currently due on this booking.",
        );
        return;
      }
      if (amountPaisa > totalSurchargeDuePaisa) {
        setError(
          `Surcharge amount exceeds applicable surcharge due (${formatPkr(surchargeSummary.totalNetDuePkr)}).`,
        );
        return;
      }
    } else {
      const trimmedSur = surchargeAmountPkr.replace(/,/g, "").trim();
      if (trimmedSur && !isNaN(Number(trimmedSur)) && Number(trimmedSur) > 0) {
        const surPaisa = parseDecimal(trimmedSur);
        if (surPaisa > totalSurchargeDuePaisa) {
          setError(
            `Included surcharge exceeds applicable surcharge due (${formatPkr(surchargeSummary.totalNetDuePkr)}).`,
          );
          return;
        }
      }
    }

    const submittedChequeNo = showBankFields ? chequeNo.trim() || undefined : undefined;
    const submittedBank = showBankFields ? bank.trim() || undefined : undefined;

    try {
      setSubmitting(true);
      const res = await recordInstallmentPayment({
        bookingId: booking.id,
        amountPkr: trimmed,
        category: effectiveCategory,
        surchargeAmountPkr:
          effectiveCategory === "SURCHARGE"
            ? undefined
            : surchargeAmountPkr.replace(/,/g, "").trim() || undefined,
        method,
        chequeNo: submittedChequeNo,
        bank: submittedBank,
        paidAt: paidAt ? new Date(paidAt).toISOString() : undefined,
        notes: notes.trim() || undefined,
        proofPath: proof?.storagePath ?? null,
        proofMimeType: proof?.mimeType ?? null,
        idempotencyKey: idempotencyKeyRef.current || undefined,
      });

      setProof(null);
      onOpenChange(false);

      if (onPaymentSuccess) {
        onPaymentSuccess({
          receiptNo: res.receiptNo,
          paidAt: paidAt || new Date(),
          amountPkr: trimmed,
          method,
          chequeNo: submittedChequeNo ?? null,
          bank: submittedBank ?? null,
          notes: notes.trim() || null,
          clientName: client.fullName,
          clientCnic: client.cnic,
          clientPhone: client.phone,
          bookingNo: booking.bookingNo,
          unitCode: booking.unit.unitCode,
          floorName: booking.unit.floorName,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to record payment.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-x-hidden overflow-y-auto p-0">
        <DialogHeader className="border-b border-line bg-subtle/30 p-4">
          <DialogTitle className="text-[16px] font-semibold text-ink">
            Record Installment Payment
          </DialogTitle>
          <DialogDescription className="text-[12px] text-ink-muted">
            Booking #{booking.bookingNo} · Unit {booking.unit.unitCode} ({client.fullName}
            )
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-4 p-5">
          {error && (
            <div className="flex items-center gap-2 rounded-[8px] border border-bad/25 bg-bad-soft p-3 text-[12px] text-bad">
              <Warning weight="light" className="size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Selected installment context pill when opened from a specific row's Pay button */}
          {initialPreset?.installmentLabel && initialPreset?.amountPkr && (
            <div className="flex items-center justify-between gap-2 rounded-[8px] border border-primary/20 bg-primary-soft/50 px-3 py-2 text-[12px]">
              <div className="min-w-0">
                <span className="font-medium text-ink">
                  {initialPreset.installmentLabel}
                </span>
                <span className="ml-1.5 text-ink-muted tabular-nums">
                  · Remaining {formatPkr(initialPreset.amountPkr)}
                </span>
              </div>
              {amountPkr !== initialPreset.amountPkr && (
                <button
                  type="button"
                  onClick={() => {
                    setAmountPkr(initialPreset.amountPkr!);
                    if (initialPreset.category) {
                      setCategory(initialPreset.category);
                    }
                  }}
                  className="shrink-0 cursor-pointer text-[11.5px] font-medium text-primary hover:underline"
                >
                  Auto-fill
                </button>
              )}
            </div>
          )}

          {/* Category-specific due amount banner (Surcharge, Post-Possession, Balloon, Possession, Down Payment) */}
          {categoryDueInfo && (
            <div
              className={cn(
                "flex items-center justify-between gap-3 rounded-[8px] border px-3 py-2.5 text-[12px]",
                categoryDueInfo.canAutoFill
                  ? "border-line bg-subtle/60 text-ink"
                  : effectiveCategory === "SURCHARGE"
                    ? "border-bad/25 bg-bad-soft/60 text-bad"
                    : "border-line bg-subtle/40 text-ink-muted",
              )}
            >
              <div className="flex min-w-0 items-start gap-2">
                {categoryDueInfo.canAutoFill ? (
                  <Info weight="light" className="mt-0.5 size-4 shrink-0 text-primary" />
                ) : (
                  <Warning weight="light" className="mt-0.5 size-4 shrink-0" />
                )}
                <div className="min-w-0">
                  {categoryDueInfo.canAutoFill ? (
                    <>
                      <p className="font-medium text-ink">
                        {categoryDueInfo.label}:{" "}
                        <span className="font-semibold tabular-nums">
                          {formatPkr(categoryDueInfo.duePkr)}
                        </span>
                      </p>
                      {categoryDueInfo.detail && (
                        <p className="text-[11px] text-ink-muted">
                          {categoryDueInfo.detail}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="font-medium">{categoryDueInfo.emptyMessage}</p>
                  )}
                </div>
              </div>
              {categoryDueInfo.canAutoFill && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-7 shrink-0 px-2.5 text-[11.5px]"
                  onClick={() => setAmountPkr(categoryDueInfo.duePkr)}
                >
                  Auto-fill
                </Button>
              )}
            </div>
          )}

          {/* Amount & Date */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-medium text-ink-muted uppercase">
                Payment Amount (PKR) *
              </label>
              <MoneyInput
                value={amountPkr}
                onValueChange={setAmountPkr}
                placeholder="e.g. 1,50,000"
                className="mt-1"
                disabled={isSurchargeBlocked}
                required
                aria-invalid={Boolean(fieldErrors.amount)}
              />
              {fieldErrors.amount ? (
                <p className="mt-1 text-[11px] font-medium text-bad">
                  {fieldErrors.amount}
                </p>
              ) : null}
            </div>
            <div>
              <label className="text-[11px] font-medium text-ink-muted uppercase">
                Payment Date *
              </label>
              <div className="mt-1">
                <DatePicker value={paidAt} onChange={(val) => setPaidAt(val)} />
              </div>
            </div>
          </div>

          {/* Category & Optional Surcharge Collected */}
          <div
            className={cn(
              "grid grid-cols-1 gap-3",
              effectiveCategory !== "SURCHARGE" && "sm:grid-cols-2",
            )}
          >
            <div>
              <label className="text-[11px] font-medium text-ink-muted uppercase">
                Payment Category *
              </label>
              <div className="mt-1">
                <Select
                  value={effectiveCategory}
                  onValueChange={(val) => handleCategoryChange(val as PaymentCategory)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {!isDownPaymentSettled && (
                      <SelectItem value="DOWN_PAYMENT">Down Payment</SelectItem>
                    )}
                    <SelectItem value="INSTALLMENT">Installment</SelectItem>
                    <SelectItem value="BALLOON">Balloon Payment</SelectItem>
                    <SelectItem value="POSSESSION">Possession Payment</SelectItem>
                    <SelectItem value="POST_POSSESSION">
                      Post-Possession Payment
                    </SelectItem>
                    <SelectItem value="SURCHARGE">Surcharge Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {effectiveCategory !== "SURCHARGE" && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-ink-muted uppercase">
                    Incl. Surcharge (PKR)
                  </label>
                  {totalSurchargeDuePaisa > 0n && (
                    <button
                      type="button"
                      onClick={() =>
                        setSurchargeAmountPkr(surchargeSummary.totalNetDuePkr)
                      }
                      className="cursor-pointer text-[11px] font-medium text-primary tabular-nums hover:underline"
                    >
                      Due: {formatPkr(surchargeSummary.totalNetDuePkr)}
                    </button>
                  )}
                </div>
                <MoneyInput
                  value={surchargeAmountPkr}
                  onValueChange={setSurchargeAmountPkr}
                  placeholder="0 (if applicable)"
                  className="mt-1"
                />
              </div>
            )}
          </div>

          {/* Method & Conditional Bank/Cheque fields */}
          <div
            className={cn("grid grid-cols-1 gap-3", showBankFields && "sm:grid-cols-3")}
          >
            <div>
              <label className="text-[11px] font-medium text-ink-muted uppercase">
                Method *
              </label>
              <div className="mt-1">
                <Select
                  value={method}
                  onValueChange={(val: PaymentMethod) => handleMethodChange(val)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH">Cash</SelectItem>
                    <SelectItem value="CHEQUE">Cheque</SelectItem>
                    <SelectItem value="BANK_TRANSFER">Online</SelectItem>
                    <SelectItem value="PAY_ORDER">Pay Order</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {showBankFields && (
              <>
                <div>
                  <label className="text-[11px] font-medium text-ink-muted uppercase">
                    Cheque / Ref #
                  </label>
                  <Input
                    type="text"
                    value={chequeNo}
                    onChange={(e) => setChequeNo(e.target.value)}
                    placeholder={method === "BANK_TRANSFER" ? "Optional" : "Required"}
                    aria-invalid={Boolean(fieldErrors.chequeNo)}
                    className="mt-1"
                  />
                  {fieldErrors.chequeNo ? (
                    <p className="mt-1 text-[11px] font-medium text-bad">
                      {fieldErrors.chequeNo}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label className="text-[11px] font-medium text-ink-muted uppercase">
                    Bank Name
                  </label>
                  <Input
                    type="text"
                    value={bank}
                    onChange={(e) => setBank(e.target.value)}
                    placeholder="e.g. HBL"
                    aria-invalid={Boolean(fieldErrors.bank)}
                    className="mt-1"
                  />
                  {fieldErrors.bank ? (
                    <p className="mt-1 text-[11px] font-medium text-bad">
                      {fieldErrors.bank}
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="text-[11px] font-medium text-ink-muted uppercase">
              Notes / Remarks
            </label>
            <Input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional payment notes..."
              className="mt-1"
            />
          </div>

          <PaymentProofUpload value={proof} onChange={setProof} disabled={submitting} />

          {/* Surcharge-only allocation summary (never leaks into installments) */}
          {effectiveCategory === "SURCHARGE" &&
            !isSurchargeBlocked &&
            amountPkr.trim() &&
            !isNaN(Number(amountPkr)) &&
            Number(amountPkr) > 0 && (
              <div className="flex items-center justify-between rounded-[8px] border border-line bg-subtle/50 px-3.5 py-2.5 text-[12px]">
                <span className="text-ink-muted">
                  Applied strictly to late payment surcharge (no installment principal)
                </span>
                <span className="font-semibold text-ink tabular-nums">
                  {formatPkr(amountPkr)}
                </span>
              </div>
            )}

          {/* Live Waterfall Allocation Preview */}
          {allocationPreview && (
            <div className="flex flex-col gap-2 rounded-[8px] border border-line bg-subtle/50 p-3.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-ink">
                <span>Waterfall Allocation Preview</span>
                <span className="font-semibold text-available tabular-nums">
                  {allocationPreview.downPaymentStatus &&
                  allocationPreview.allocations.length === 0
                    ? "Down payment updated"
                    : allocationPreview.downPaymentStatus
                      ? `Down payment + ${allocationPreview.allocations.length} installment${allocationPreview.allocations.length === 1 ? "" : "s"}`
                      : `${allocationPreview.allocations.length} installment${allocationPreview.allocations.length === 1 ? "" : "s"} updated`}
                </span>
              </div>

              <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto pr-1">
                {allocationPreview.downPaymentStatus && (
                  <div className="flex items-center justify-between rounded-[4px] border border-primary/25 bg-primary-soft/40 p-1.5 text-[11px]">
                    <span className="font-medium text-ink">Down Payment</span>
                    <span className="text-ink-muted tabular-nums">
                      +{formatPkr(allocationPreview.downPaymentAllocatedPkr)}
                    </span>
                    <span
                      className={
                        allocationPreview.downPaymentStatus === "PAID"
                          ? "font-medium text-available"
                          : "font-medium text-primary"
                      }
                    >
                      {allocationPreview.downPaymentStatus}
                    </span>
                  </div>
                )}
                {allocationPreview.allocations.map((alloc) => (
                  <div
                    key={alloc.installmentId}
                    className="flex items-center justify-between rounded-[4px] border border-line/60 bg-surface p-1.5 text-[11px]"
                  >
                    <span className="font-sans text-ink tabular-nums">
                      Inst #{alloc.seq}
                    </span>
                    <span className="text-ink-muted tabular-nums">
                      +{formatPkr(alloc.allocatedPkr)}
                    </span>
                    <span
                      className={
                        alloc.newStatus === "PAID"
                          ? "font-medium text-available"
                          : "font-medium text-primary"
                      }
                    >
                      {alloc.newStatus}
                    </span>
                  </div>
                ))}
              </div>

              {/* Completion Banner */}
              {allocationPreview.isCompleted && (
                <div className="mt-1 flex items-center gap-2 rounded-[6px] border border-available/30 bg-available/10 p-2 text-[11px] font-medium text-available">
                  <CheckCircle weight="light" className="size-4 shrink-0" />
                  <span>
                    100% Paid! This payment will complete the booking and automatically
                    move Unit {booking.unit.unitCode} to SOLD.
                  </span>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="border-t border-line pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting || isSurchargeBlocked}
            >
              {submitting ? "Recording..." : "Record & Print Receipt"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
