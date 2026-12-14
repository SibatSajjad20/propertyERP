"use client";

import * as React from "react";
import { CaretDown } from "@phosphor-icons/react";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import type { PaymentPlan } from "@/db/schema/enums";
import { cn } from "@/lib/cn";
import { formatPkr, parseDecimal, summarizePricing } from "@/lib/money";
import type { InstallmentDraft, PaymentSchedule } from "../calculator";

export interface SchedulePreviewCardsProps {
  schedule: PaymentSchedule;
  plan: PaymentPlan;
  defaultExpanded?: boolean;
  bookingDate?: string | null;
  areaSqft?: string | null;
  listRatePerSqftPkr?: string | null;
}

const PLAN_LABELS: Record<PaymentPlan, string> = {
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  SEMI_ANNUAL: "Semi-Annual",
};

function formatShortDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatInstallmentLabel(inst: InstallmentDraft): string {
  if (inst.type === "REGULAR") {
    const match = /^Installment #(\d+)$/.exec(inst.label);
    if (match?.[1]) {
      return `Installment #${match[1].padStart(2, "0")}`;
    }
  }
  return inst.label;
}

export function SchedulePreviewCards({
  schedule,
  plan,
  defaultExpanded = false,
  bookingDate,
  areaSqft,
  listRatePerSqftPkr,
}: SchedulePreviewCardsProps) {
  const [isExpanded, setIsExpanded] = React.useState(defaultExpanded);
  const bookingDateLabel = React.useMemo(() => {
    if (!bookingDate) return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bookingDate.trim());
    if (!match) return null;
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return isNaN(d.getTime()) ? null : formatShortDate(d);
  }, [bookingDate]);

  const pricingSummary = React.useMemo(
    () =>
      summarizePricing({
        listPricePkr: schedule.listPricePkr,
        netPricePkr: schedule.netPricePkr,
        areaSqft,
        listRatePerSqftPkr,
      }),
    [schedule.listPricePkr, schedule.netPricePkr, areaSqft, listRatePerSqftPkr],
  );

  const regularInsts = React.useMemo(
    () => schedule.installments.filter((inst) => inst.type === "REGULAR"),
    [schedule.installments],
  );

  const hasRegularTotal =
    regularInsts.length > 0 && parseDecimal(schedule.totalInstallmentsPkr) > 0n;
  const hasPossession = parseDecimal(schedule.possessionAmountPkr) > 0n;
  const hasPostPossession = parseDecimal(schedule.postPossessionAmountPkr) > 0n;
  const hasDownPayment = parseDecimal(schedule.downPaymentPkr) > 0n;

  const planLabel = PLAN_LABELS[plan] ?? "Regular";

  const fullPreviewItems = React.useMemo(
    () => schedule.installments.filter((inst) => parseDecimal(inst.amountPkr) > 0n),
    [schedule.installments],
  );

  const totalRowCount = (hasDownPayment ? 1 : 0) + fullPreviewItems.length;

  const breakdownSummaryHint = React.useMemo(() => {
    const parts: string[] = [];
    if (regularInsts.length > 0 && hasRegularTotal) {
      parts.push(
        `${regularInsts.length} ${regularInsts.length === 1 ? "installment" : "installments"}`,
      );
    }
    if (schedule.balloonCount > 0) {
      parts.push(
        `${schedule.balloonCount} ${schedule.balloonCount === 1 ? "balloon" : "balloons"}`,
      );
    }
    if (hasPossession) {
      parts.push("possession");
    }
    if (hasPostPossession) {
      parts.push("post-possession");
    }
    return parts.join(" · ");
  }, [
    regularInsts.length,
    hasRegularTotal,
    schedule.balloonCount,
    hasPossession,
    hasPostPossession,
  ]);

  return (
    <div className="space-y-4">
      {/* Summary Schedule Preview Card */}
      <Panel
        title="Schedule Preview"
        hint={`${schedule.installmentCount} ${schedule.installmentCount === 1 ? "installment" : "installments"}`}
      >
        {pricingSummary.hasDiscount && (
          <div className="mb-3 space-y-1.5 rounded-[8px] border border-primary/20 bg-primary-soft/20 px-3 py-2.5 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-muted">Total Price (List)</span>
              <span className="font-medium text-ink tabular-nums">
                {formatPkr(pricingSummary.listPricePkr)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-muted">
                Discount ({pricingSummary.discountPercent}%)
              </span>
              <span className="font-medium text-available tabular-nums">
                - {formatPkr(pricingSummary.discountAmountPkr)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-primary/15 pt-1.5">
              <span className="font-semibold text-ink">Price After Discount</span>
              <span className="font-bold text-primary tabular-nums">
                {formatPkr(pricingSummary.netPricePkr)}
              </span>
            </div>
            {pricingSummary.discountedRatePerSqftPkr && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span>Discounted Rate / sq ft</span>
                <span className="font-medium text-ink tabular-nums">
                  {formatPkr(pricingSummary.discountedRatePerSqftPkr)}
                  {pricingSummary.baseRatePerSqftPkr
                    ? ` (was ${formatPkr(pricingSummary.baseRatePerSqftPkr)})`
                    : ""}
                </span>
              </div>
            )}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <tbody className="divide-y divide-line/60">
              <tr>
                <td className="py-2 text-ink-muted">On Booking (Down Payment)</td>
                <td className="py-2 text-right font-semibold text-primary tabular-nums">
                  {formatPkr(schedule.downPaymentPkr)}
                </td>
              </tr>

              {hasRegularTotal && (
                <tr>
                  <td className="py-2 text-ink-muted">
                    {planLabel} Installments ({regularInsts.length}{" "}
                    {regularInsts.length === 1 ? "payment" : "payments"})
                  </td>
                  <td className="py-2 text-right font-medium text-ink tabular-nums">
                    {formatPkr(schedule.totalInstallmentsPkr)}
                  </td>
                </tr>
              )}

              {schedule.balloonCount > 0 && (
                <tr>
                  <td className="py-2 text-ink-muted">
                    Annual Balloons ({schedule.balloonCount}{" "}
                    {schedule.balloonCount === 1 ? "payment" : "payments"})
                  </td>
                  <td className="py-2 text-right font-medium text-ink tabular-nums">
                    {formatPkr(schedule.balloonTotalAmountPkr)}
                  </td>
                </tr>
              )}

              {hasPossession && (
                <tr>
                  <td className="py-2 text-ink-muted">On Possession</td>
                  <td className="py-2 text-right font-medium text-ink tabular-nums">
                    {formatPkr(schedule.possessionAmountPkr)}
                  </td>
                </tr>
              )}

              {hasPostPossession && (
                <tr>
                  <td className="py-2 text-ink-muted">
                    Post-Possession
                    {schedule.postPossessionDueDate
                      ? ` (${formatShortDate(schedule.postPossessionDueDate)})`
                      : ""}
                  </td>
                  <td className="py-2 text-right font-medium text-ink tabular-nums">
                    {formatPkr(schedule.postPossessionAmountPkr)}
                  </td>
                </tr>
              )}

              <tr className="border-t border-line font-semibold">
                <td className="py-2.5 text-ink">Total Net Price</td>
                <td className="py-2.5 text-right font-bold text-ink tabular-nums">
                  {formatPkr(schedule.netPricePkr)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Expandable Full Schedule Preview Card */}
      <div className="min-w-0 overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-controls="full-schedule-preview-content"
          onClick={() => setIsExpanded((prev) => !prev)}
          className={cn(
            "flex min-h-[50px] w-full cursor-pointer items-center justify-between gap-3 px-5 py-3 text-left transition-colors duration-[var(--duration-hover)] hover:bg-subtle/40 focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none focus-visible:ring-inset",
            isExpanded && "border-b border-line",
          )}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[13.5px] font-semibold tracking-[-0.008em] text-ink">
                Full Schedule Preview
              </h3>
              <span className="shrink-0 rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted tabular-nums">
                {totalRowCount} {totalRowCount === 1 ? "entry" : "entries"}
              </span>
            </div>
            {breakdownSummaryHint && (
              <p className="mt-0.5 truncate text-[11.5px] font-normal text-muted">
                {breakdownSummaryHint}
              </p>
            )}
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-primary">
            <span>{isExpanded ? "Hide" : "View all"}</span>
            <CaretDown
              weight="light"
              className={cn(
                "size-4 transition-transform duration-200",
                isExpanded && "rotate-180",
              )}
              aria-hidden="true"
            />
          </span>
        </button>

        {isExpanded && (
          <div id="full-schedule-preview-content">
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-line bg-subtle/95 text-[11px] font-medium tracking-wide text-ink-muted uppercase backdrop-blur-xs">
                  <tr>
                    <th className="px-5 py-2 text-left font-medium">Payment</th>
                    <th className="px-2.5 py-2 text-left font-medium">Due Date</th>
                    <th className="px-5 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {hasDownPayment && (
                    <tr className="bg-primary-soft/15">
                      <td className="px-5 py-2 font-medium text-ink">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>Down Payment</span>
                          <Badge
                            tone="primary"
                            showDot={false}
                            className="h-[18px] px-1.5 text-[10px]"
                          >
                            Booking
                          </Badge>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 whitespace-nowrap text-ink-muted">
                        {bookingDateLabel ?? "On Booking"}
                      </td>
                      <td className="px-5 py-2 text-right font-semibold whitespace-nowrap text-primary tabular-nums">
                        {formatPkr(schedule.downPaymentPkr)}
                      </td>
                    </tr>
                  )}

                  {fullPreviewItems.map((inst) => {
                    const isBalloon = inst.type === "BALLOON";
                    const isPossession = inst.type === "POSSESSION";
                    const isPostPossession = inst.type === "POST_POSSESSION";

                    return (
                      <tr
                        key={`${inst.seq}-${inst.type}`}
                        className={cn(
                          "transition-colors",
                          isBalloon && "bg-[#FEF6EE]/60",
                          isPossession && "bg-primary-soft/20",
                          isPostPossession && "bg-primary-soft/15",
                          !isBalloon &&
                            !isPossession &&
                            !isPostPossession &&
                            "hover:bg-subtle/30",
                        )}
                      >
                        <td className="px-5 py-2 font-medium text-ink">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="tabular-nums">
                              {formatInstallmentLabel(inst)}
                            </span>
                            {isBalloon && (
                              <Badge
                                tone="warn"
                                showDot={false}
                                className="h-[18px] px-1.5 text-[10px]"
                              >
                                Balloon
                              </Badge>
                            )}
                            {isPossession && (
                              <Badge
                                tone="primary"
                                showDot={false}
                                className="h-[18px] px-1.5 text-[10px]"
                              >
                                Possession
                              </Badge>
                            )}
                            {isPostPossession && (
                              <Badge
                                tone="accent"
                                showDot={false}
                                className="h-[18px] px-1.5 text-[10px]"
                              >
                                Post-Possession
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-ink-muted tabular-nums">
                          {formatShortDate(inst.dueDate)}
                        </td>
                        <td className="px-5 py-2 text-right font-medium whitespace-nowrap text-ink tabular-nums">
                          {formatPkr(inst.amountPkr)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-line bg-subtle/40 px-5 py-2.5 text-[12.5px] font-semibold">
              <span className="text-ink">Total Net Price</span>
              <span className="font-bold text-ink tabular-nums">
                {formatPkr(schedule.netPricePkr)}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
