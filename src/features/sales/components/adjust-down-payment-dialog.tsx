"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowsSplit, CheckCircle } from "@phosphor-icons/react";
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
import { Label } from "@/components/ui/label";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import { cn } from "@/lib/cn";
import { toast } from "sonner";
import { adjustDownPaymentShortfall } from "../actions";
import {
  computeDownPaymentRollover,
  type RolloverInstallmentInput,
  type RolloverStrategy,
} from "../down-payment-rollover";

export interface AdjustDownPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  bookingNo: string;
  unitCode: string;
  netPricePkr: string;
  downPaymentPkr: string;
  paidTotalPkr: string;
  installments: RolloverInstallmentInput[];
}

function default30DaysIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

export function AdjustDownPaymentDialog(props: AdjustDownPaymentDialogProps) {
  if (!props.open) return null;
  return <AdjustDownPaymentDialogInner key={props.bookingId} {...props} />;
}

function AdjustDownPaymentDialogInner({
  open,
  onOpenChange,
  bookingId,
  bookingNo,
  unitCode,
  netPricePkr,
  downPaymentPkr,
  paidTotalPkr,
  installments,
}: AdjustDownPaymentDialogProps) {
  const router = useRouter();
  const dpPaisa = parseDecimal(downPaymentPkr || "0");
  const paidPaisa = parseDecimal(paidTotalPkr || "0");
  const paidTowardDpPaisa = paidPaisa > dpPaisa ? dpPaisa : paidPaisa;
  const shortfallPaisa = dpPaisa > paidTowardDpPaisa ? dpPaisa - paidTowardDpPaisa : 0n;
  const maxShortfallStr = formatDecimal(shortfallPaisa);

  const [rolloverAmount, setRolloverAmount] = React.useState(maxShortfallStr);
  const [strategy, setStrategy] = React.useState<RolloverStrategy>("SPREAD_EVENLY");
  const [dedicatedDueDate, setDedicatedDueDate] = React.useState(default30DaysIso);
  const [reason, setReason] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const preview = React.useMemo(() => {
    try {
      return {
        plan: computeDownPaymentRollover({
          netPricePkr,
          currentDownPaymentPkr: downPaymentPkr,
          paidTotalPkr,
          rolloverAmountPkr: rolloverAmount,
          strategy,
          dedicatedDueDate,
          installments,
        }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        plan: null,
        error: err instanceof Error ? err.message : "Invalid adjustment",
      };
    }
  }, [
    netPricePkr,
    downPaymentPkr,
    paidTotalPkr,
    rolloverAmount,
    strategy,
    dedicatedDueDate,
    installments,
  ]);

  async function handleConfirm() {
    if (!preview.plan || !preview.plan.invariantValid) {
      toast.error(preview.error || "Invalid adjustment plan");
      return;
    }
    if (reason.trim().length < 5) {
      toast.error("Please provide an approval reason (at least 5 characters).");
      return;
    }
    setSubmitting(true);
    try {
      await adjustDownPaymentShortfall({
        bookingId,
        rolloverAmountPkr: rolloverAmount,
        strategy,
        dedicatedDueDate:
          strategy === "DEDICATED_INSTALLMENT" ? dedicatedDueDate : undefined,
        reason: reason.trim(),
      });
      toast.success(
        `Adjusted ${formatPkr(preview.plan.rolledShortfallPkr)} from down payment into installments.`,
      );
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to adjust down payment shortfall",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <ArrowsSplit weight="light" className="size-4.5 text-primary" />
            Roll Down Payment Shortfall into Installments
          </DialogTitle>
          <DialogDescription>
            Move unpaid down payment balance for{" "}
            <strong className="text-ink">{bookingNo}</strong> (Unit{" "}
            <strong className="text-ink">{unitCode}</strong>) into the installment
            schedule while keeping the exact contract price unchanged.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-[13px]">
          {/* Summary Strip */}
          <div className="grid grid-cols-3 gap-3 rounded-[8px] border border-line bg-subtle/40 p-3 text-center">
            <div>
              <div className="text-[11px] text-ink-muted">Current Down Payment</div>
              <div className="mt-0.5 font-semibold text-ink tabular-nums">
                {formatPkr(downPaymentPkr)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-muted">Paid Toward DP</div>
              <div className="mt-0.5 font-semibold text-available tabular-nums">
                {formatPkr(formatDecimal(paidTowardDpPaisa))}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-muted">Unpaid Shortfall</div>
              <div className="mt-0.5 font-semibold text-bad tabular-nums">
                {formatPkr(maxShortfallStr)}
              </div>
            </div>
          </div>

          {/* Amount to Roll */}
          <div>
            <Label htmlFor="rollover-amount" className="mb-1 block text-[12px]">
              Amount to Move into Installments (PKR) <span className="text-bad">*</span>
            </Label>
            <MoneyInput
              id="rollover-amount"
              value={rolloverAmount}
              onValueChange={setRolloverAmount}
              placeholder={maxShortfallStr}
            />
          </div>

          {/* Strategy Selector */}
          <div className="space-y-2">
            <Label className="block text-[12px]">How should this amount be added?</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                {
                  id: "SPREAD_EVENLY" as const,
                  title: "Spread Evenly",
                  desc: "Distribute across remaining regular installments (Recommended)",
                },
                {
                  id: "DEDICATED_INSTALLMENT" as const,
                  title: "Dedicated Installment",
                  desc: "Add one separate adjustment installment on a due date",
                },
                {
                  id: "ADD_TO_POSSESSION" as const,
                  title: "Add to Possession",
                  desc: "Keep monthly installments unchanged; add to Possession",
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStrategy(opt.id)}
                  className={cn(
                    "rounded-[8px] border p-3 text-left transition-colors",
                    strategy === opt.id
                      ? "border-primary bg-primary-soft/40 text-primary"
                      : "border-line bg-surface text-ink hover:border-line-strong",
                  )}
                >
                  <div className="text-[12.5px] font-semibold">{opt.title}</div>
                  <div className="mt-1 text-[11px] leading-snug text-ink-muted">
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {strategy === "DEDICATED_INSTALLMENT" && (
            <div className="max-w-xs">
              <Label htmlFor="dedicated-due" className="mb-1 block text-[12px]">
                Adjustment Installment Due Date <span className="text-bad">*</span>
              </Label>
              <Input
                id="dedicated-due"
                type="date"
                value={dedicatedDueDate}
                onChange={(e) => setDedicatedDueDate(e.target.value)}
              />
            </div>
          )}

          {/* Live Preview */}
          {preview.error ? (
            <div className="rounded-[8px] border border-bad/30 bg-bad-soft/60 px-3.5 py-2.5 text-[12px] text-bad">
              {preview.error}
            </div>
          ) : preview.plan ? (
            <div className="space-y-1.5 rounded-[8px] border border-available/30 bg-ok-soft/40 px-3.5 py-2.5 text-[12px]">
              <div className="flex items-center gap-1.5 font-semibold text-available">
                <CheckCircle weight="light" className="size-4" />
                <span>Exact Contract Price Verified ({formatPkr(netPricePkr)})</span>
              </div>
              <div className="text-ink">
                New Down Payment:{" "}
                <strong className="tabular-nums">
                  {formatPkr(preview.plan.newDownPaymentPkr)}
                </strong>
                {" · "}
                {preview.plan.strategy === "SPREAD_EVENLY" &&
                  preview.plan.updatedInstallments.length > 0 && (
                    <span>
                      Adds ~
                      <strong className="tabular-nums">
                        {formatPkr(preview.plan.updatedInstallments[0]!.deltaPkr)}
                      </strong>{" "}
                      to each of{" "}
                      <strong>{preview.plan.updatedInstallments.length}</strong> unpaid
                      installments.
                    </span>
                  )}
                {preview.plan.strategy === "DEDICATED_INSTALLMENT" &&
                  preview.plan.newInstallment && (
                    <span>
                      Adds 1 adjustment installment of{" "}
                      <strong className="tabular-nums">
                        {formatPkr(preview.plan.newInstallment.amountPkr)}
                      </strong>
                      .
                    </span>
                  )}
                {preview.plan.strategy === "ADD_TO_POSSESSION" && (
                  <span>
                    Adds{" "}
                    <strong className="tabular-nums">
                      {formatPkr(preview.plan.rolledShortfallPkr)}
                    </strong>{" "}
                    to the Possession milestone.
                  </span>
                )}
              </div>
            </div>
          ) : null}

          {/* Admin Reason */}
          <div>
            <Label htmlFor="rollover-reason" className="mb-1 block text-[12px]">
              Admin Approval Reason <span className="text-bad">*</span>
            </Label>
            <Input
              id="rollover-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Client paid 1.90 Cr; Director approved rolling 10 Lac into installments"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleConfirm}
            disabled={submitting || !preview.plan || reason.trim().length < 5}
          >
            {submitting ? "Applying Adjustment..." : "Confirm & Update Schedule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
