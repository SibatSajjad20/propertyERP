"use client";

import * as React from "react";
import { Warning, Info } from "@phosphor-icons/react";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { formatDecimal, formatPkr, parseDecimal, summarizePricing } from "@/lib/money";
import { cn } from "@/lib/cn";
import type {
  PaymentPlan,
  DiscountType,
  PaymentMethod,
  UserRole,
} from "@/db/schema/enums";
import {
  calculateCommission,
  calculateDiscount,
  DEFAULT_BALLOON_PERCENT,
  DEFAULT_POST_POSSESSION_PERCENT,
  generateSchedule,
  MAX_SALES_DISCOUNT_PERCENT,
  type BalloonType,
  type InstallmentRoundingMode,
  type OptionalMilestoneMode,
  type PaymentSchedule,
} from "../calculator";
import { formatCnic } from "../schema";
import {
  PaymentProofUpload,
  type PaymentProofValue,
} from "@/features/documents/components/payment-proof-upload";

export type CommissionPayoutMode = "FULL" | "PARTIAL" | "PENDING";

export interface CommissionDraftState {
  enabled: boolean;
  brokerName: string;
  brokerCnic: string;
  brokerPhone: string;
  commissionType: DiscountType;
  commissionValue: string;
  payoutMode: CommissionPayoutMode;
  paidNowPkr: string;
  method: PaymentMethod;
  receiptNo: string;
  chequeNo: string;
  bank: string;
  proof: PaymentProofValue | null;
  notes: string;
}

export const DEFAULT_COMMISSION_DRAFT: CommissionDraftState = {
  enabled: false,
  brokerName: "",
  brokerCnic: "",
  brokerPhone: "",
  commissionType: "PERCENT",
  commissionValue: "",
  payoutMode: "FULL",
  paidNowPkr: "",
  method: "CASH",
  receiptNo: "",
  chequeNo: "",
  bank: "",
  proof: null,
  notes: "",
};

export interface PaymentPlanStateFields {
  discountType: DiscountType | "";
  discountValue: string;
  discountReason: string;
  downPaymentType: DiscountType;
  downPaymentValue: string;
  possessionType: DiscountType;
  possessionValue: string;
  optionalMilestoneMode: OptionalMilestoneMode;
  balloonType: BalloonType;
  balloonValue: string;
  postPossessionType: DiscountType;
  postPossessionValue: string;
  postPossessionDueDate: string;
  adjustTokenAmount: boolean;
  partialDownPayment?: boolean;
  amountReceivedNowPkr?: string;
  plan: PaymentPlan;
  installmentCount: number;
  installmentRounding: InstallmentRoundingMode;
  bookingDate: string;
  startDate: string;
  paymentMethod: PaymentMethod;
  chequeNo: string;
  bank: string;
  notes: string;
  proof?: PaymentProofValue | null;
  commission?: CommissionDraftState;
}

interface PaymentPlanPanelProps {
  listPricePkr: string;
  areaSqft?: string | null;
  ratePerSqftPkr?: string | null;
  role?: UserRole;
  discountType?: DiscountType | "";
  discountValue: string;
  discountReason: string;
  downPaymentType: DiscountType;
  downPaymentValue: string;
  possessionType: DiscountType;
  possessionValue: string;
  optionalMilestoneMode: OptionalMilestoneMode;
  balloonType: BalloonType;
  balloonValue: string;
  postPossessionType: DiscountType;
  postPossessionValue: string;
  postPossessionDueDate: string;
  reservationTokenAmount?: string;
  reservationTokenReceiptNo?: string;
  adjustTokenAmount?: boolean;
  partialDownPayment?: boolean;
  amountReceivedNowPkr?: string;
  plan: PaymentPlan;
  installmentCount: number;
  installmentRounding?: InstallmentRoundingMode;
  bookingDate?: string;
  startDate: string;
  paymentMethod: PaymentMethod;
  chequeNo?: string;
  bank?: string;
  notes?: string;
  proof?: PaymentProofValue | null;
  commission?: CommissionDraftState;
  onChange: (fields: Partial<PaymentPlanStateFields>) => void;
}

function defaultPostPossessionDateIso(possessionDueDate: Date): string {
  const d = new Date(possessionDueDate.getTime());
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
}

export function PaymentPlanPanel({
  listPricePkr,
  areaSqft,
  ratePerSqftPkr,
  role = "SALES",
  discountType,
  discountValue,
  discountReason,
  downPaymentType,
  downPaymentValue,
  possessionType,
  possessionValue,
  optionalMilestoneMode,
  balloonType,
  balloonValue,
  postPossessionType,
  postPossessionValue,
  postPossessionDueDate,
  reservationTokenAmount = "0",
  reservationTokenReceiptNo,
  adjustTokenAmount = true,
  partialDownPayment = false,
  amountReceivedNowPkr = "",
  plan,
  installmentCount,
  installmentRounding = "NEAREST_100",
  bookingDate = "",
  startDate,
  paymentMethod,
  chequeNo = "",
  bank = "",
  notes = "",
  proof = null,
  commission = DEFAULT_COMMISSION_DRAFT,
  onChange,
}: PaymentPlanPanelProps) {
  const hasReservationToken = React.useMemo(() => {
    try {
      return parseDecimal(reservationTokenAmount || "0") > 0n;
    } catch {
      return false;
    }
  }, [reservationTokenAmount]);

  // Live schedule computation
  const schedule: PaymentSchedule = React.useMemo(() => {
    return generateSchedule({
      listPricePkr,
      discountType: discountType || null,
      discountValue: discountValue || null,
      downPaymentType,
      downPaymentValue: downPaymentValue || "0",
      possessionType,
      possessionValue: possessionValue || "0",
      balloonType: optionalMilestoneMode === "BALLOON" ? balloonType : null,
      balloonValue: optionalMilestoneMode === "BALLOON" ? balloonValue || "0" : "0",
      postPossessionType:
        optionalMilestoneMode === "POST_POSSESSION" ? postPossessionType : null,
      postPossessionValue:
        optionalMilestoneMode === "POST_POSSESSION" ? postPossessionValue || "0" : "0",
      postPossessionDueDate:
        optionalMilestoneMode === "POST_POSSESSION"
          ? postPossessionDueDate || null
          : null,
      tokenAdjustedPkr:
        hasReservationToken && adjustTokenAmount ? reservationTokenAmount : "0",
      plan,
      installmentCount: installmentCount || 1,
      installmentRounding,
      startDate: startDate ? new Date(startDate) : new Date(),
    });
  }, [
    listPricePkr,
    discountType,
    discountValue,
    downPaymentType,
    downPaymentValue,
    possessionType,
    possessionValue,
    optionalMilestoneMode,
    balloonType,
    balloonValue,
    postPossessionType,
    postPossessionValue,
    postPossessionDueDate,
    hasReservationToken,
    adjustTokenAmount,
    reservationTokenAmount,
    plan,
    installmentCount,
    installmentRounding,
    startDate,
  ]);

  const discountCalc = React.useMemo(() => {
    return calculateDiscount(listPricePkr, discountType || null, discountValue || null);
  }, [listPricePkr, discountType, discountValue]);

  const commissionCalc = React.useMemo(() => {
    return calculateCommission(
      schedule.netPricePkr,
      commission.commissionType,
      commission.commissionValue,
    );
  }, [schedule.netPricePkr, commission.commissionType, commission.commissionValue]);

  function updateCommission(patch: Partial<CommissionDraftState>) {
    onChange({
      commission: {
        ...commission,
        ...patch,
      },
    });
  }

  const pricingSummary = React.useMemo(
    () =>
      summarizePricing({
        listPricePkr,
        netPricePkr: discountCalc.netPricePkr,
        areaSqft,
        listRatePerSqftPkr: ratePerSqftPkr,
      }),
    [listPricePkr, discountCalc.netPricePkr, areaSqft, ratePerSqftPkr],
  );

  const isAdmin = role === "ADMIN";

  // Pre-calculate installment amount preview for each frequency option
  const frequencyOptions = React.useMemo(() => {
    const plans: Array<{
      id: PaymentPlan;
      label: string;
      defaultCount: number;
      intervalLabel: string;
    }> = [
      { id: "MONTHLY", label: "Monthly", defaultCount: 36, intervalLabel: "month" },
      { id: "QUARTERLY", label: "Quarterly", defaultCount: 12, intervalLabel: "quarter" },
      { id: "SEMI_ANNUAL", label: "Semi-Annual", defaultCount: 6, intervalLabel: "6 mo" },
    ];

    return plans.map((p) => {
      try {
        const preview = generateSchedule({
          listPricePkr,
          discountType: discountType || null,
          discountValue: discountValue || null,
          downPaymentType,
          downPaymentValue: downPaymentValue || "0",
          possessionType,
          possessionValue: possessionValue || "0",
          balloonType: optionalMilestoneMode === "BALLOON" ? balloonType : null,
          balloonValue: optionalMilestoneMode === "BALLOON" ? balloonValue || "0" : "0",
          postPossessionType:
            optionalMilestoneMode === "POST_POSSESSION" ? postPossessionType : null,
          postPossessionValue:
            optionalMilestoneMode === "POST_POSSESSION"
              ? postPossessionValue || "0"
              : "0",
          postPossessionDueDate:
            optionalMilestoneMode === "POST_POSSESSION"
              ? postPossessionDueDate || null
              : null,
          tokenAdjustedPkr:
            hasReservationToken && adjustTokenAmount ? reservationTokenAmount : "0",
          plan: p.id,
          installmentCount: plan === p.id ? installmentCount : p.defaultCount,
          installmentRounding,
          startDate: startDate ? new Date(startDate) : new Date(),
        });
        const reg = preview.installments.find((i) => i.type === "REGULAR");
        return {
          ...p,
          count: plan === p.id ? installmentCount : p.defaultCount,
          amountStr: reg ? formatPkr(reg.amountPkr) : "—",
        };
      } catch {
        return {
          ...p,
          count: p.defaultCount,
          amountStr: "—",
        };
      }
    });
  }, [
    listPricePkr,
    discountType,
    discountValue,
    downPaymentType,
    downPaymentValue,
    possessionType,
    possessionValue,
    optionalMilestoneMode,
    balloonType,
    balloonValue,
    postPossessionType,
    postPossessionValue,
    postPossessionDueDate,
    hasReservationToken,
    adjustTokenAmount,
    reservationTokenAmount,
    plan,
    installmentCount,
    installmentRounding,
    startDate,
  ]);

  const roundingOptions = React.useMemo(() => {
    const intervalLabel =
      plan === "QUARTERLY" ? "quarter" : plan === "SEMI_ANNUAL" ? "6 mo" : "month";
    const modes: Array<{
      id: InstallmentRoundingMode;
      label: string;
      desc: string;
    }> = [
      {
        id: "NEAREST_100",
        label: "Round to Nearest Rs 100",
        desc: "Clean Rs 100 multiples, remainder on last installment",
      },
      {
        id: "EXACT",
        label: "No Rounding (Exact Rupee)",
        desc: "Exact whole-rupee split, remainder on last installment",
      },
    ];

    return modes.map((mode) => {
      try {
        const preview = generateSchedule({
          listPricePkr,
          discountType: discountType || null,
          discountValue: discountValue || null,
          downPaymentType,
          downPaymentValue: downPaymentValue || "0",
          possessionType,
          possessionValue: possessionValue || "0",
          balloonType: optionalMilestoneMode === "BALLOON" ? balloonType : null,
          balloonValue: optionalMilestoneMode === "BALLOON" ? balloonValue || "0" : "0",
          postPossessionType:
            optionalMilestoneMode === "POST_POSSESSION" ? postPossessionType : null,
          postPossessionValue:
            optionalMilestoneMode === "POST_POSSESSION"
              ? postPossessionValue || "0"
              : "0",
          postPossessionDueDate:
            optionalMilestoneMode === "POST_POSSESSION"
              ? postPossessionDueDate || null
              : null,
          tokenAdjustedPkr:
            hasReservationToken && adjustTokenAmount ? reservationTokenAmount : "0",
          plan,
          installmentCount: installmentCount || 1,
          installmentRounding: mode.id,
          startDate: startDate ? new Date(startDate) : new Date(),
        });
        const regulars = preview.installments.filter((i) => i.type === "REGULAR");
        const first = regulars[0];
        const last = regulars[regulars.length - 1];
        const hasDistinctLast =
          Boolean(first && last) && first!.amountPkr !== last!.amountPkr;
        return {
          ...mode,
          previewText: first
            ? `${formatPkr(first.amountPkr)} / ${intervalLabel}${
                hasDistinctLast ? ` · Final ${formatPkr(last!.amountPkr)}` : ""
              }`
            : null,
        };
      } catch {
        return {
          ...mode,
          previewText: null,
        };
      }
    });
  }, [
    listPricePkr,
    discountType,
    discountValue,
    downPaymentType,
    downPaymentValue,
    possessionType,
    possessionValue,
    optionalMilestoneMode,
    balloonType,
    balloonValue,
    postPossessionType,
    postPossessionValue,
    postPossessionDueDate,
    hasReservationToken,
    adjustTokenAmount,
    reservationTokenAmount,
    plan,
    installmentCount,
    startDate,
  ]);

  return (
    <div className="space-y-6">
      {/* 1. Pricing & Discount Section */}
      <Panel
        title="Pricing & Discount"
        hint="Base list price and applicable promotional discount"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label className="mb-1.5 block text-[12px] font-medium text-ink-muted">
                List Price
              </Label>
              <div className="flex h-10 items-center rounded-[8px] border border-line bg-subtle/50 px-3 font-sans text-[13.5px] font-semibold text-ink tabular-nums">
                {formatPkr(listPricePkr)}
              </div>
            </div>

            <div>
              <Label
                htmlFor="discount-type"
                className="mb-1.5 block text-[12px] font-medium text-ink"
              >
                Discount Type
              </Label>
              <Select
                value={discountType || "NONE"}
                onValueChange={(val) =>
                  onChange({
                    discountType: val === "NONE" ? "" : (val as DiscountType),
                    discountValue: val === "NONE" ? "" : discountValue,
                  })
                }
              >
                <SelectTrigger id="discount-type" className="h-10">
                  <SelectValue placeholder="No discount" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">No discount</SelectItem>
                  <SelectItem value="PERCENT">Percentage (%)</SelectItem>
                  <SelectItem value="AMOUNT">Fixed Amount (PKR)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label
                htmlFor="discount-val"
                className="mb-1.5 block text-[12px] font-medium text-ink"
              >
                Discount Value
              </Label>
              {discountType === "AMOUNT" ? (
                <MoneyInput
                  id="discount-val"
                  disabled={!discountType}
                  value={discountValue}
                  onValueChange={(v) => onChange({ discountValue: v })}
                  placeholder="e.g. 50,000"
                  className="h-10 tabular-nums"
                />
              ) : (
                <Input
                  id="discount-val"
                  disabled={!discountType}
                  value={discountValue}
                  onChange={(e) => onChange({ discountValue: e.target.value })}
                  placeholder={
                    discountType === "PERCENT" ? "e.g. 5.00" : "Select type first"
                  }
                  className="h-10 tabular-nums"
                />
              )}
            </div>
          </div>

          {pricingSummary.hasDiscount && (
            <div className="grid grid-cols-1 gap-3 rounded-[8px] border border-primary/20 bg-primary-soft/20 px-3.5 py-2.5 sm:grid-cols-3">
              <div>
                <span className="block text-[11px] font-medium text-ink-muted">
                  Discount Given ({pricingSummary.discountPercent}%)
                </span>
                <span className="text-[13.5px] font-semibold text-available tabular-nums">
                  - {formatPkr(pricingSummary.discountAmountPkr)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-medium text-ink-muted">
                  Price After Discount
                </span>
                <span className="text-[14px] font-bold text-primary tabular-nums">
                  {formatPkr(pricingSummary.netPricePkr)}
                </span>
              </div>
              {pricingSummary.discountedRatePerSqftPkr && (
                <div>
                  <span className="block text-[11px] font-medium text-ink-muted">
                    Discounted Rate / sq ft
                  </span>
                  <span className="text-[13.5px] font-semibold text-ink tabular-nums">
                    {formatPkr(pricingSummary.discountedRatePerSqftPkr)}
                  </span>
                  {pricingSummary.baseRatePerSqftPkr && (
                    <span className="ml-1.5 text-[11px] text-ink-muted tabular-nums line-through">
                      {formatPkr(pricingSummary.baseRatePerSqftPkr)}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {discountCalc.requiresAdmin && (
            <div className="rounded-[8px] border border-amber-200 bg-amber-50 p-3.5 text-amber-900">
              <div className="flex items-center gap-2 text-[13px] font-medium">
                <Warning weight="light" className="size-4 shrink-0 text-amber-600" />
                <span>
                  High Discount Warning: {discountCalc.effectivePercent}% discount exceeds
                  the {MAX_SALES_DISCOUNT_PERCENT}% sales limit.
                  {!isAdmin &&
                    " This booking will wait for Administrator approval before it becomes active."}
                </span>
              </div>
              <div className="mt-2.5">
                <Label
                  htmlFor="discount-reason"
                  className="text-[12px] font-medium text-amber-950"
                >
                  Discount Approval Reason <span className="text-bad">*</span>
                </Label>
                <Input
                  id="discount-reason"
                  value={discountReason}
                  onChange={(e) => onChange({ discountReason: e.target.value })}
                  placeholder="Explain reason for special concession or approval"
                  className="mt-1 h-10 bg-white"
                />
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Reservation Token Deduction Notice */}
      {hasReservationToken && (
        <div className="rounded-[10px] border border-primary/20 bg-primary-soft/30 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-[13px] font-semibold text-primary">
                Reservation Token Recorded
              </h4>
              <p className="text-[12px] text-ink-muted">
                Token of{" "}
                <strong className="text-ink tabular-nums">
                  {formatPkr(reservationTokenAmount)}
                </strong>{" "}
                {reservationTokenReceiptNo
                  ? `(Receipt ${reservationTokenReceiptNo})`
                  : ""}{" "}
                was collected on reservation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-line bg-surface px-3 py-1.5 text-[12px] font-medium text-ink shadow-xs">
                <Checkbox
                  checked={adjustTokenAmount}
                  onCheckedChange={(v) => onChange({ adjustTokenAmount: Boolean(v) })}
                />
                <span>Deduct Token from Down Payment</span>
              </label>
              {adjustTokenAmount &&
                parseDecimal(schedule.payableDownPaymentNowPkr || "0") > 0n &&
                role === "ADMIN" && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      onChange({
                        downPaymentType: "AMOUNT",
                        downPaymentValue: reservationTokenAmount,
                        partialDownPayment: false,
                        amountReceivedNowPkr: "",
                      })
                    }
                  >
                    Roll {formatPkr(schedule.payableDownPaymentNowPkr)} into Installments
                  </Button>
                )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Payment Structure Section */}
      <Panel
        title="Payment Structure"
        hint="Down payment & possession (mandatory), plus an optional balloon or post-possession milestone"
      >
        <div className="space-y-4">
          {/* Down Payment */}
          <div className="rounded-[10px] border border-line bg-subtle/30 p-4">
            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <Label
                  htmlFor="down-type"
                  className="mb-1.5 block text-[12px] font-medium text-ink"
                >
                  Down Payment Type <span className="text-bad">*</span>
                </Label>
                <Select
                  value={downPaymentType}
                  onValueChange={(val) =>
                    onChange({
                      downPaymentType: val as DiscountType,
                      downPaymentValue:
                        val === "PERCENT"
                          ? String(schedule.downPaymentPercent || 25)
                          : schedule.downPaymentPkr,
                    })
                  }
                >
                  <SelectTrigger id="down-type" className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERCENT">Percentage (%)</SelectItem>
                    <SelectItem value="AMOUNT">Fixed Amount (PKR)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-4">
                <Label
                  htmlFor="down-val"
                  className="mb-1.5 block text-[12px] font-medium text-ink"
                >
                  Down Payment {downPaymentType === "PERCENT" ? "(%)" : "(PKR)"}{" "}
                  <span className="text-bad">*</span>
                </Label>
                {downPaymentType === "AMOUNT" ? (
                  <MoneyInput
                    id="down-val"
                    value={downPaymentValue}
                    onValueChange={(v) => onChange({ downPaymentValue: v })}
                    placeholder="e.g. 25,00,000"
                    className="h-10 tabular-nums"
                  />
                ) : (
                  <Input
                    id="down-val"
                    value={downPaymentValue}
                    onChange={(e) => onChange({ downPaymentValue: e.target.value })}
                    placeholder="e.g. 25"
                    className="h-10 tabular-nums"
                  />
                )}
              </div>

              <div className="sm:col-span-4">
                <div className="flex h-[60px] flex-col justify-center rounded-[8px] border border-line/60 bg-surface px-3.5 py-2">
                  <span className="text-[11px] font-medium text-ink-muted">
                    Computed Down Payment
                  </span>
                  <span className="text-[14px] font-bold text-primary tabular-nums">
                    {formatPkr(schedule.downPaymentPkr)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Possession Payment */}
          <div className="rounded-[10px] border border-line bg-subtle/30 p-4">
            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <Label
                  htmlFor="poss-type"
                  className="mb-1.5 block text-[12px] font-medium text-ink"
                >
                  Possession Payment Type <span className="text-bad">*</span>
                </Label>
                <Select
                  value={possessionType}
                  onValueChange={(val) =>
                    onChange({
                      possessionType: val as DiscountType,
                      possessionValue:
                        val === "PERCENT"
                          ? String(schedule.possessionPercent || 15)
                          : schedule.possessionAmountPkr,
                    })
                  }
                >
                  <SelectTrigger id="poss-type" className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERCENT">Percentage (%)</SelectItem>
                    <SelectItem value="AMOUNT">Fixed Amount (PKR)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-4">
                <Label
                  htmlFor="poss-val"
                  className="mb-1.5 block text-[12px] font-medium text-ink"
                >
                  Possession {possessionType === "PERCENT" ? "(%)" : "(PKR)"}{" "}
                  <span className="text-bad">*</span>
                </Label>
                {possessionType === "AMOUNT" ? (
                  <MoneyInput
                    id="poss-val"
                    value={possessionValue}
                    onValueChange={(v) => onChange({ possessionValue: v })}
                    placeholder="e.g. 15,00,000"
                    className="h-10 tabular-nums"
                  />
                ) : (
                  <Input
                    id="poss-val"
                    value={possessionValue}
                    onChange={(e) => onChange({ possessionValue: e.target.value })}
                    placeholder="e.g. 15"
                    className="h-10 tabular-nums"
                  />
                )}
              </div>

              <div className="sm:col-span-4">
                <div className="flex h-[60px] flex-col justify-center rounded-[8px] border border-line/60 bg-surface px-3.5 py-2">
                  <span className="text-[11px] font-medium text-ink-muted">
                    Computed Possession
                  </span>
                  <span className="text-[14px] font-bold text-ink tabular-nums">
                    {formatPkr(schedule.possessionAmountPkr)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Optional 3rd Milestone Selector */}
          <div className="rounded-[10px] border border-dashed border-line-strong/80 bg-surface p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <Label className="text-[12px] font-medium text-ink">
                Additional Milestone{" "}
                <span className="font-normal text-ink-muted">(Optional)</span>
              </Label>
              <span className="text-[11px] text-ink-muted">
                Choose either Balloon Payment or Post-Possession Amount, or leave None
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: "NONE" as const,
                    label: "None",
                    desc: "Regular installments only",
                  },
                  {
                    id: "BALLOON" as const,
                    label: "Balloon Payment",
                    desc: "Annual lump-sum milestones",
                  },
                  {
                    id: "POST_POSSESSION" as const,
                    label: "Post Possession Amount",
                    desc: "Single milestone after handover",
                  },
                ] as const
              ).map((opt) => {
                const isSelected = optionalMilestoneMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (opt.id === "NONE") {
                        onChange({
                          optionalMilestoneMode: "NONE",
                          balloonValue: "0",
                          postPossessionValue: "0",
                        });
                      } else if (opt.id === "BALLOON") {
                        const existing = parseFloat(balloonValue || "0");
                        onChange({
                          optionalMilestoneMode: "BALLOON",
                          balloonType: balloonType || "PERCENT",
                          balloonValue:
                            existing > 0 ? balloonValue : DEFAULT_BALLOON_PERCENT,
                          postPossessionValue: "0",
                        });
                      } else {
                        const existing = parseFloat(postPossessionValue || "0");
                        onChange({
                          optionalMilestoneMode: "POST_POSSESSION",
                          postPossessionType: postPossessionType || "PERCENT",
                          postPossessionValue:
                            existing > 0
                              ? postPossessionValue
                              : DEFAULT_POST_POSSESSION_PERCENT,
                          postPossessionDueDate:
                            postPossessionDueDate ||
                            defaultPostPossessionDateIso(schedule.possessionDueDate),
                          balloonValue: "0",
                        });
                      }
                    }}
                    className={cn(
                      "flex flex-col items-start gap-0.5 rounded-[8px] border px-3 py-2.5 text-left transition-all",
                      isSelected
                        ? "border-primary bg-primary-soft/30 shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-line bg-subtle/30 hover:border-line-strong hover:bg-subtle/60",
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">
                        {opt.label}
                      </span>
                      <span
                        className={cn(
                          "size-3.5 shrink-0 rounded-full border transition-colors",
                          isSelected
                            ? "border-[4px] border-primary bg-surface"
                            : "border-line-strong bg-surface",
                        )}
                      />
                    </div>
                    <span className="text-[11px] text-ink-muted">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3rd Field: Balloon Payment (when BALLOON selected) */}
          {optionalMilestoneMode === "BALLOON" && (
            <div className="rounded-[10px] border border-line bg-subtle/30 p-4">
              <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <Label
                    htmlFor="balloon-type"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Balloon Payment Type
                  </Label>
                  <Select
                    value={balloonType}
                    onValueChange={(val) => {
                      const nextType = val as BalloonType;
                      const nextValue =
                        nextType === "PERCENT"
                          ? String(schedule.balloonPercent || 10)
                          : nextType === "REMAINING_PERCENT"
                            ? String(schedule.balloonRemainingPercent || 10)
                            : schedule.balloonTotalAmountPkr;
                      onChange({
                        balloonType: nextType,
                        balloonValue: nextValue,
                      });
                    }}
                  >
                    <SelectTrigger id="balloon-type" className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PERCENT">Percentage (%)</SelectItem>
                      <SelectItem value="REMAINING_PERCENT">
                        Remaining Balance (%)
                      </SelectItem>
                      <SelectItem value="AMOUNT">Fixed Amount (PKR)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="sm:col-span-4">
                  <Label
                    htmlFor="balloon-val"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    {balloonType === "AMOUNT"
                      ? "Balloon Payment (PKR)"
                      : balloonType === "REMAINING_PERCENT"
                        ? "Balloon (% of Remaining)"
                        : "Balloon Payment (%)"}
                  </Label>
                  {balloonType === "AMOUNT" ? (
                    <MoneyInput
                      id="balloon-val"
                      value={balloonValue}
                      onValueChange={(v) => onChange({ balloonValue: v })}
                      placeholder="e.g. 18,00,000"
                      className="h-10 tabular-nums"
                    />
                  ) : (
                    <Input
                      id="balloon-val"
                      value={balloonValue}
                      onChange={(e) => onChange({ balloonValue: e.target.value })}
                      placeholder="e.g. 10"
                      className="h-10 tabular-nums"
                    />
                  )}
                </div>

                <div className="sm:col-span-4">
                  <div className="flex h-[60px] flex-col justify-center rounded-[8px] border border-line/60 bg-surface px-3.5 py-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-ink-muted">
                        Computed Balloon
                      </span>
                      <TooltipProvider delayDuration={150}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label="Balloon details"
                              className="inline-flex cursor-pointer items-center justify-center text-ink-muted hover:text-ink focus:outline-none"
                            >
                              <Info className="size-3.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="flex flex-col items-start gap-1 p-2.5 text-[11.5px] leading-snug">
                            <span className="font-medium text-white/90">
                              Divided Annually ({schedule.balloonCount} ×{" "}
                              {formatPkr(schedule.balloonAmountPerYearPkr)})
                            </span>
                            <span className="font-bold text-white tabular-nums">
                              {formatPkr(schedule.balloonTotalAmountPkr)}
                            </span>
                            <span className="text-white/80 tabular-nums">
                              {balloonType === "REMAINING_PERCENT"
                                ? `${schedule.balloonRemainingPercent}% of remaining (${schedule.balloonPercent}% of total)`
                                : `${schedule.balloonPercent}% of total price (${schedule.balloonPercentPerYear}% / yr)`}
                            </span>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                    <span className="text-[14px] font-bold text-ink tabular-nums">
                      {formatPkr(schedule.balloonTotalAmountPkr)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3rd Field: Post Possession Payment (when POST_POSSESSION selected) */}
          {optionalMilestoneMode === "POST_POSSESSION" && (
            <div className="space-y-4 rounded-[10px] border border-line bg-subtle/30 p-4">
              <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <Label
                    htmlFor="post-poss-type"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Post Possession Type
                  </Label>
                  <Select
                    value={postPossessionType}
                    onValueChange={(val) =>
                      onChange({
                        postPossessionType: val as DiscountType,
                        postPossessionValue:
                          val === "PERCENT"
                            ? String(schedule.postPossessionPercent || 10)
                            : schedule.postPossessionAmountPkr,
                      })
                    }
                  >
                    <SelectTrigger id="post-poss-type" className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PERCENT">Percentage (%)</SelectItem>
                      <SelectItem value="AMOUNT">Fixed Amount (PKR)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="sm:col-span-4">
                  <Label
                    htmlFor="post-poss-val"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Post Possession {postPossessionType === "PERCENT" ? "(%)" : "(PKR)"}
                  </Label>
                  {postPossessionType === "AMOUNT" ? (
                    <MoneyInput
                      id="post-poss-val"
                      value={postPossessionValue}
                      onValueChange={(v) => onChange({ postPossessionValue: v })}
                      placeholder="e.g. 10,00,000"
                      className="h-10 tabular-nums"
                    />
                  ) : (
                    <Input
                      id="post-poss-val"
                      value={postPossessionValue}
                      onChange={(e) => onChange({ postPossessionValue: e.target.value })}
                      placeholder="e.g. 10"
                      className="h-10 tabular-nums"
                    />
                  )}
                </div>

                <div className="sm:col-span-4">
                  <div className="flex h-[60px] flex-col justify-center rounded-[8px] border border-line/60 bg-surface px-3.5 py-2">
                    <span className="text-[11px] font-medium text-ink-muted">
                      Computed Post Possession
                    </span>
                    <span className="text-[14px] font-bold text-ink tabular-nums">
                      {formatPkr(schedule.postPossessionAmountPkr)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 items-end gap-4 border-t border-line/60 pt-3 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <Label
                    htmlFor="post-poss-due-date"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Post Possession Due Date <span className="text-bad">*</span>
                  </Label>
                  <DatePicker
                    id="post-poss-due-date"
                    value={postPossessionDueDate}
                    onChange={(val) => onChange({ postPossessionDueDate: val })}
                    triggerClassName="h-10"
                  />
                </div>
                <div className="sm:col-span-6">
                  <p className="pb-2 text-[11.5px] leading-snug text-ink-muted">
                    Possession is scheduled for{" "}
                    <span className="font-medium text-ink tabular-nums">
                      {schedule.possessionDueDate.toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                    . Select the due date for this post-possession milestone.
                  </p>
                </div>
              </div>
            </div>
          )}

          {!schedule.isValid && schedule.validationError && (
            <div className="flex items-center gap-2 rounded-[8px] border border-bad/30 bg-bad-soft p-3 text-[12px] font-medium text-bad">
              <Warning weight="light" className="size-4 shrink-0" />
              <span>{schedule.validationError}</span>
            </div>
          )}
        </div>
      </Panel>

      {/* 3. Payment Frequency & Schedule Section */}
      <Panel
        title="Payment Frequency & Schedule"
        hint="Choose regular installment intervals and count"
      >
        <div className="space-y-4">
          {/* Radio Cards for Frequency */}
          <div>
            <Label className="mb-2 block text-[12px] font-medium text-ink-muted">
              Select Schedule Frequency
            </Label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {frequencyOptions.map((opt) => {
                const isSelected = plan === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onChange({
                        plan: opt.id,
                        installmentCount: opt.defaultCount,
                      })
                    }
                    className={cn(
                      "radio relative flex flex-col items-start gap-1 rounded-[10px] border p-3.5 text-left transition-all",
                      isSelected
                        ? "border-primary bg-primary-soft/30 shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-line bg-surface hover:border-line-strong",
                    )}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="text-[13px] font-semibold text-ink">
                        {opt.label}
                      </span>
                      <span
                        className={cn(
                          "size-4 rounded-full border transition-colors",
                          isSelected
                            ? "border-[4.5px] border-primary bg-surface"
                            : "border-line-strong bg-surface",
                        )}
                      />
                    </div>
                    <span className="text-[13px] font-semibold text-primary tabular-nums">
                      {opt.count} × {opt.amountStr}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      Per {opt.intervalLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Booking date, installment count, and first due date */}
          <div className="grid grid-cols-1 gap-4 border-t border-line/60 pt-3 sm:grid-cols-3">
            <div>
              <Label
                htmlFor="booking-date"
                className="mb-1.5 block text-[12px] font-medium text-ink"
              >
                Booking Date
              </Label>
              <DatePicker
                id="booking-date"
                value={bookingDate}
                onChange={(val) => onChange({ bookingDate: val })}
                triggerClassName="h-10"
              />
              <p className="mt-1 text-[11px] text-ink-muted">
                Select today or a past date for backdated bookings
              </p>
            </div>

            <div>
              <Label
                htmlFor="installment-count"
                className="mb-1.5 block text-[12px] font-medium text-ink"
              >
                Number of Regular Installments
              </Label>
              <Select
                value={installmentCount.toString()}
                onValueChange={(val) => onChange({ installmentCount: Number(val) })}
              >
                <SelectTrigger id="installment-count" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[3, 6, 12, 18, 24, 30, 36, 48, 60].map((n) => (
                    <SelectItem key={n} value={n.toString()}>
                      {n} installments
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label
                htmlFor="start-date"
                className="mb-1.5 block text-[12px] font-medium text-ink"
              >
                First Due Date
              </Label>
              <DatePicker
                id="start-date"
                value={startDate}
                onChange={(val) => onChange({ startDate: val })}
                triggerClassName="h-10"
              />
            </div>
          </div>

          {/* Installment Rounding Option */}
          <div className="border-t border-line/60 pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <Label className="text-[12px] font-medium text-ink">
                Installment Rounding
              </Label>
              <span className="text-[11px] text-ink-muted">
                Choose whether regular installments round to Rs 100 or use exact rupees
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {roundingOptions.map((opt) => {
                const isSelected = installmentRounding === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onChange({ installmentRounding: opt.id })}
                    className={cn(
                      "flex flex-col items-start gap-1 rounded-[8px] border px-3.5 py-2.5 text-left transition-all",
                      isSelected
                        ? "border-primary bg-primary-soft/30 shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-line bg-subtle/30 hover:border-line-strong hover:bg-subtle/60",
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">
                        {opt.label}
                      </span>
                      <span
                        className={cn(
                          "size-3.5 shrink-0 rounded-full border transition-colors",
                          isSelected
                            ? "border-[4px] border-primary bg-surface"
                            : "border-line-strong bg-surface",
                        )}
                      />
                    </div>
                    {opt.previewText && (
                      <span className="text-[12px] font-semibold text-primary tabular-nums">
                        {opt.previewText}
                      </span>
                    )}
                    <span className="text-[11px] text-ink-muted">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Panel>

      {/* 4. Down Payment Receipt & Instrument Section */}
      <Panel
        title="Down Payment Collection"
        hint="Payment mode and bank instrument for initial deposit"
      >
        <div className="space-y-4">
          {parseDecimal(schedule.payableDownPaymentNowPkr || "0") > 0n && (
            <div className="rounded-[8px] border border-line bg-subtle/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-ink">
                  <Checkbox
                    checked={partialDownPayment}
                    onCheckedChange={(v) => {
                      const next = Boolean(v);
                      onChange({
                        partialDownPayment: next,
                        amountReceivedNowPkr: next ? amountReceivedNowPkr : "",
                      });
                    }}
                  />
                  <span>Client is paying partial down payment today</span>
                </label>
                <span className="text-[12px] text-ink-muted tabular-nums">
                  Full payable today:{" "}
                  <strong className="text-ink">
                    {formatPkr(schedule.payableDownPaymentNowPkr)}
                  </strong>
                </span>
              </div>

              {partialDownPayment && (
                <div className="mt-3 grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                  <div>
                    <Label
                      htmlFor="amount-received-now"
                      className="mb-1 block text-[12px]"
                    >
                      Amount Received Today (PKR)
                    </Label>
                    <MoneyInput
                      id="amount-received-now"
                      value={amountReceivedNowPkr}
                      onValueChange={(val) => onChange({ amountReceivedNowPkr: val })}
                      placeholder="e.g. 1,00,00,000"
                    />
                  </div>
                  <div className="rounded-[6px] border border-line bg-surface px-3 py-2 text-[12px]">
                    <span className="text-ink-muted">Remaining DP Shortfall: </span>
                    <strong className="text-bad tabular-nums">
                      {(() => {
                        try {
                          const payable = parseDecimal(
                            schedule.payableDownPaymentNowPkr || "0",
                          );
                          const rec = amountReceivedNowPkr.trim()
                            ? parseDecimal(amountReceivedNowPkr)
                            : 0n;
                          const rem = payable > rec ? payable - rec : 0n;
                          return formatPkr(formatDecimal(rem));
                        } catch {
                          return "—";
                        }
                      })()}
                    </strong>
                    <p className="mt-0.5 text-[11px] text-ink-muted">
                      Receipt stamps PARTIALLY PAID; collect remaining payments or move
                      balance to installments later.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label
                htmlFor="pay-method"
                className="mb-1.5 block text-[12px] font-medium text-ink"
              >
                Payment Method
              </Label>
              <Select
                value={paymentMethod}
                onValueChange={(val) => onChange({ paymentMethod: val as PaymentMethod })}
              >
                <SelectTrigger id="pay-method" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">Cash</SelectItem>
                  <SelectItem value="CHEQUE">Cheque</SelectItem>
                  <SelectItem value="BANK_TRANSFER">Bank Transfer</SelectItem>
                  <SelectItem value="PAY_ORDER">Pay Order</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {(paymentMethod === "CHEQUE" ||
              paymentMethod === "BANK_TRANSFER" ||
              paymentMethod === "PAY_ORDER") && (
              <>
                <div>
                  <Label
                    htmlFor="cheque-no"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Instrument / Cheque No
                  </Label>
                  <Input
                    id="cheque-no"
                    value={chequeNo}
                    onChange={(e) => onChange({ chequeNo: e.target.value })}
                    placeholder="e.g. CHQ-987654"
                    className="h-10"
                  />
                </div>

                <div>
                  <Label
                    htmlFor="bank-name"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Bank Name &amp; Branch
                  </Label>
                  <Input
                    id="bank-name"
                    value={bank}
                    onChange={(e) => onChange({ bank: e.target.value })}
                    placeholder="e.g. Meezan Bank"
                    className="h-10"
                  />
                </div>
              </>
            )}
          </div>

          <div>
            <Label
              htmlFor="booking-notes"
              className="mb-1.5 block text-[12px] font-medium text-ink"
            >
              Notes / Remarks (Optional)
            </Label>
            <Input
              id="booking-notes"
              value={notes}
              onChange={(e) => onChange({ notes: e.target.value })}
              placeholder="e.g. Client requested payment reminders via SMS"
              className="h-10"
            />
          </div>

          <PaymentProofUpload
            value={proof}
            onChange={(next) => onChange({ proof: next })}
          />
        </div>
      </Panel>

      {/* 5. Commission Section (Internal Only) */}
      <Panel title="Commission" hint="Internal only — hidden from client">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line bg-subtle/40 px-3.5 py-2.5">
            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-ink">
              <Checkbox
                checked={commission.enabled}
                onCheckedChange={(v) => updateCommission({ enabled: Boolean(v) })}
              />
              <span>Add commission</span>
            </label>
            {commission.enabled && (
              <span className="text-[12px] text-ink-muted tabular-nums">
                Total:{" "}
                <strong className="text-ink">
                  {formatPkr(commissionCalc.commissionAmountPkr)}
                </strong>
                {commissionCalc.effectivePercent > 0
                  ? ` (${commissionCalc.effectivePercent}%)`
                  : ""}
              </span>
            )}
          </div>

          {commission.enabled && (
            <div className="space-y-4">
              {/* Rate / Amount */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <Label
                    htmlFor="comm-type"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Type
                  </Label>
                  <Select
                    value={commission.commissionType}
                    onValueChange={(val) =>
                      updateCommission({
                        commissionType: val as DiscountType,
                        commissionValue: "",
                      })
                    }
                  >
                    <SelectTrigger id="comm-type" className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PERCENT">Percentage (%)</SelectItem>
                      <SelectItem value="AMOUNT">Fixed Amount (PKR)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label
                    htmlFor="comm-value"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Value <span className="text-bad">*</span>
                  </Label>
                  {commission.commissionType === "AMOUNT" ? (
                    <MoneyInput
                      id="comm-value"
                      value={commission.commissionValue}
                      onValueChange={(v) => updateCommission({ commissionValue: v })}
                      placeholder="e.g. 20,00,000"
                      className="h-10 tabular-nums"
                    />
                  ) : (
                    <Input
                      id="comm-value"
                      value={commission.commissionValue}
                      onChange={(e) =>
                        updateCommission({ commissionValue: e.target.value })
                      }
                      placeholder="e.g. 20"
                      className="h-10 tabular-nums"
                    />
                  )}
                </div>

                <div>
                  <Label className="mb-1.5 block text-[12px] font-medium text-ink-muted">
                    Amount
                  </Label>
                  <div className="flex h-10 items-center rounded-[8px] border border-line bg-subtle/50 px-3 font-sans text-[13.5px] font-semibold text-ink tabular-nums">
                    {formatPkr(commissionCalc.commissionAmountPkr)}
                  </div>
                </div>
              </div>

              {/* Middleman Identity */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <Label
                    htmlFor="comm-broker-name"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Full Name <span className="text-bad">*</span>
                  </Label>
                  <Input
                    id="comm-broker-name"
                    value={commission.brokerName}
                    onChange={(e) => updateCommission({ brokerName: e.target.value })}
                    placeholder="e.g. Tariq Mahmood"
                    className="h-10"
                  />
                </div>

                <div>
                  <Label
                    htmlFor="comm-broker-cnic"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    CNIC <span className="text-bad">*</span>
                  </Label>
                  <Input
                    id="comm-broker-cnic"
                    value={commission.brokerCnic}
                    onChange={(e) =>
                      updateCommission({ brokerCnic: formatCnic(e.target.value) })
                    }
                    placeholder="35201-1234567-1"
                    className="h-10 tabular-nums"
                  />
                </div>

                <div>
                  <Label
                    htmlFor="comm-broker-phone"
                    className="mb-1.5 block text-[12px] font-medium text-ink"
                  >
                    Phone <span className="text-bad">*</span>
                  </Label>
                  <Input
                    id="comm-broker-phone"
                    value={commission.brokerPhone}
                    onChange={(e) => updateCommission({ brokerPhone: e.target.value })}
                    placeholder="0300-1234567"
                    className="h-10 tabular-nums"
                  />
                </div>
              </div>

              {/* Payout */}
              <div className="space-y-4 border-t border-line pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-ink">Payout</span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: "FULL", label: "Paid Full" },
                        { id: "PARTIAL", label: "Partial" },
                        { id: "PENDING", label: "Pending" },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={commission.payoutMode === mode.id}
                        onClick={() => updateCommission({ payoutMode: mode.id })}
                        className={cn(
                          "rounded-[6px] border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                          commission.payoutMode === mode.id
                            ? "border-primary bg-primary-soft/50 text-primary"
                            : "border-line bg-surface text-ink-muted hover:text-ink",
                        )}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {commission.payoutMode === "PENDING" ? (
                  <p className="text-[12px] text-ink-muted">
                    Saved as pending payable (
                    {formatPkr(commissionCalc.commissionAmountPkr)}
                    ). You can record payout later on the booking page.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {commission.payoutMode === "PARTIAL" && (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <Label
                            htmlFor="comm-paid-now"
                            className="mb-1.5 block text-[12px] font-medium text-ink"
                          >
                            Paid Today (PKR)
                          </Label>
                          <MoneyInput
                            id="comm-paid-now"
                            value={commission.paidNowPkr}
                            onValueChange={(v) => updateCommission({ paidNowPkr: v })}
                            placeholder="e.g. 10,00,000"
                            className="h-10 tabular-nums"
                          />
                        </div>
                        <div>
                          <Label className="mb-1.5 block text-[12px] font-medium text-ink-muted">
                            Remaining
                          </Label>
                          <div className="flex h-10 items-center rounded-[8px] border border-line bg-subtle/50 px-3 font-sans text-[13.5px] font-semibold text-ink tabular-nums">
                            {(() => {
                              try {
                                const total = parseDecimal(
                                  commissionCalc.commissionAmountPkr || "0",
                                );
                                const paid = commission.paidNowPkr.trim()
                                  ? parseDecimal(commission.paidNowPkr)
                                  : 0n;
                                const rem = total > paid ? total - paid : 0n;
                                return formatPkr(formatDecimal(rem));
                              } catch {
                                return "—";
                              }
                            })()}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <Label
                          htmlFor="comm-method"
                          className="mb-1.5 block text-[12px] font-medium text-ink"
                        >
                          Payment Method
                        </Label>
                        <Select
                          value={commission.method}
                          onValueChange={(val) =>
                            updateCommission({ method: val as PaymentMethod })
                          }
                        >
                          <SelectTrigger id="comm-method" className="h-10">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="CASH">Cash</SelectItem>
                            <SelectItem value="BANK_TRANSFER">Bank Transfer</SelectItem>
                            <SelectItem value="CHEQUE">Cheque</SelectItem>
                            <SelectItem value="PAY_ORDER">Pay Order</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div>
                        <Label
                          htmlFor="comm-receipt-no"
                          className="mb-1.5 block text-[12px] font-medium text-ink"
                        >
                          Receipt / Ref No
                        </Label>
                        <Input
                          id="comm-receipt-no"
                          value={commission.receiptNo}
                          onChange={(e) =>
                            updateCommission({ receiptNo: e.target.value })
                          }
                          placeholder="Optional (e.g. TXN-44219)"
                          className="h-10"
                        />
                      </div>
                    </div>

                    {commission.method !== "CASH" && (
                      <div
                        className={cn(
                          "grid grid-cols-1 gap-4",
                          commission.method === "CHEQUE" ? "sm:grid-cols-2" : "",
                        )}
                      >
                        <div>
                          <Label
                            htmlFor="comm-bank"
                            className="mb-1.5 block text-[12px] font-medium text-ink"
                          >
                            Bank Name
                          </Label>
                          <Input
                            id="comm-bank"
                            value={commission.bank}
                            onChange={(e) => updateCommission({ bank: e.target.value })}
                            placeholder="Optional (e.g. Meezan Bank)"
                            className="h-10"
                          />
                        </div>

                        {commission.method === "CHEQUE" && (
                          <div>
                            <Label
                              htmlFor="comm-cheque-no"
                              className="mb-1.5 block text-[12px] font-medium text-ink"
                            >
                              Cheque No
                            </Label>
                            <Input
                              id="comm-cheque-no"
                              value={commission.chequeNo}
                              onChange={(e) =>
                                updateCommission({ chequeNo: e.target.value })
                              }
                              placeholder="Optional (e.g. CHQ-123456)"
                              className="h-10"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <PaymentProofUpload
                      value={commission.proof}
                      onChange={(next) => updateCommission({ proof: next })}
                      label="Payment Proof (optional)"
                    />
                  </div>
                )}
              </div>

              <div>
                <Label
                  htmlFor="comm-notes"
                  className="mb-1.5 block text-[12px] font-medium text-ink"
                >
                  Notes
                </Label>
                <Input
                  id="comm-notes"
                  value={commission.notes}
                  onChange={(e) => updateCommission({ notes: e.target.value })}
                  placeholder="Optional internal note"
                  className="h-10"
                />
              </div>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
