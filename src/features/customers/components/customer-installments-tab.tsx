"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  CaretDown,
  CaretRight,
  CurrencyCircleDollar,
  FileText,
  Printer,
  Receipt,
} from "@phosphor-icons/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { CreateInvoiceDialog } from "@/features/billing/components/create-invoice-dialog";
import type { VoucherPreviewTarget } from "@/features/billing/components/voucher-preview-dialog";
import {
  mapInstallmentTypeToPaymentCategory,
  type InitialPaymentPreset,
} from "@/features/installments/payment-form-helpers";
import { cn } from "@/lib/cn";
import { formatKarachiDate } from "@/lib/datetime";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import type {
  CustomerBookingRow,
  CustomerInstallmentLinkedReceipt,
  CustomerInstallmentRow,
} from "../queries";

type StatusFilter = "all" | "overdue" | "upcoming" | "partial" | "paid";
type ViewMode = "grouped" | "chronological";

const GROUP_INITIAL_ROWS = 12;
const FLAT_INITIAL_ROWS = 24;

export interface CustomerInstallmentsTabProps {
  allInstallments: CustomerInstallmentRow[];
  bookings: CustomerBookingRow[];
  hasActiveBookings: boolean;
  clientName: string;
  clientPhone: string | null;
  canRecordPayment: boolean;
  canCreateInvoice: boolean;
  onRecordPayment: (bookingId?: string, preset?: InitialPaymentPreset) => void;
  onOpenVoucher: (target: VoucherPreviewTarget) => void;
}

function statusBadgeTone(
  status: string,
): "neutral" | "available" | "accent" | "bad" | "primary" {
  switch (status) {
    case "ACTIVE":
    case "PAID":
    case "COMPLETED":
      return "available";
    case "PARTIAL":
    case "PENDING":
      return "accent";
    case "OVERDUE":
    case "CANCELLED":
    case "RETURNED":
      return "bad";
    default:
      return "neutral";
  }
}

function matchesStatus(inst: CustomerInstallmentRow, filter: StatusFilter): boolean {
  switch (filter) {
    case "overdue":
      return inst.isOverdue;
    case "upcoming":
      return (
        inst.bookingStatus === "ACTIVE" &&
        !inst.isOverdue &&
        (inst.status === "PENDING" || inst.status === "PARTIAL") &&
        parseDecimal(inst.remainingAmount) > 0n
      );
    case "partial":
      return inst.status === "PARTIAL";
    case "paid":
      return inst.status === "PAID";
    default:
      return true;
  }
}

function installmentDisplayLabel(inst: CustomerInstallmentRow): string {
  if (inst.label) return inst.label;
  if (inst.type === "BALLOON") return `Balloon #${inst.seq}`;
  if (inst.type === "POSSESSION") return "Possession";
  if (inst.type === "POST_POSSESSION") return "Post-Possession";
  return `Installment #${inst.seq}`;
}

export function CustomerInstallmentsTab({
  allInstallments,
  bookings,
  hasActiveBookings,
  clientName,
  clientPhone,
  canRecordPayment,
  canCreateInvoice,
  onRecordPayment,
  onOpenVoucher,
}: CustomerInstallmentsTabProps) {
  const bookingById = React.useMemo(
    () => new Map(bookings.map((b) => [b.id, b])),
    [bookings],
  );

  // Build ordered list of bookings that have installments
  const unitBuckets = React.useMemo(() => {
    const byBooking = new Map<string, CustomerInstallmentRow[]>();
    for (const inst of allInstallments) {
      const list = byBooking.get(inst.bookingId);
      if (list) list.push(inst);
      else byBooking.set(inst.bookingId, [inst]);
    }

    const orderedBookingIds: string[] = [];
    for (const b of bookings) {
      if (byBooking.has(b.id)) orderedBookingIds.push(b.id);
    }
    for (const bId of byBooking.keys()) {
      if (!orderedBookingIds.includes(bId)) orderedBookingIds.push(bId);
    }

    return orderedBookingIds.map((bookingId) => {
      const rows = byBooking.get(bookingId) ?? [];
      const booking = bookingById.get(bookingId) ?? null;
      const first = rows[0];
      let scheduledPaisa = 0n;
      let paidPaisa = 0n;
      let remainingPaisa = 0n;
      let paidCount = 0;
      let overdueCount = 0;

      for (const r of rows) {
        scheduledPaisa += parseDecimal(r.amount);
        paidPaisa += parseDecimal(r.paidAmount);
        remainingPaisa += parseDecimal(r.remainingAmount);
        if (r.status === "PAID") paidCount += 1;
        if (r.isOverdue) overdueCount += 1;
      }

      const paidPercent =
        scheduledPaisa > 0n
          ? Math.min(100, Math.round((Number(paidPaisa) / Number(scheduledPaisa)) * 100))
          : 0;

      return {
        bookingId,
        booking,
        bookingNo: booking?.bookingNo ?? first?.bookingNo ?? "—",
        bookingStatus: booking?.status ?? first?.bookingStatus ?? "ACTIVE",
        unitCode: booking?.unitCode ?? first?.unitCode ?? "—",
        floorName: booking?.floorName ?? null,
        rows,
        totalCount: rows.length,
        paidCount,
        overdueCount,
        scheduled: formatDecimal(scheduledPaisa),
        paid: formatDecimal(paidPaisa),
        remaining: formatDecimal(remainingPaisa),
        paidPercent,
      };
    });
  }, [allInstallments, bookings, bookingById]);

  const hasMultipleUnits = unitBuckets.length > 1;

  const [selectedBookingId, setSelectedBookingId] = React.useState<string>("all");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");
  const [viewMode, setViewMode] = React.useState<ViewMode>(() =>
    hasMultipleUnits ? "grouped" : "chronological",
  );
  const [collapsedBookings, setCollapsedBookings] = React.useState<
    Record<string, boolean>
  >({});
  const [expandedLists, setExpandedLists] = React.useState<Record<string, boolean>>({});
  const [invoiceDialog, setInvoiceDialog] = React.useState<{
    booking: CustomerBookingRow;
    installmentId: string | null;
  } | null>(null);

  // Installments scoped to the selected unit (before status filter)
  const unitScopedInstallments = React.useMemo(() => {
    if (selectedBookingId === "all") return allInstallments;
    return allInstallments.filter((i) => i.bookingId === selectedBookingId);
  }, [allInstallments, selectedBookingId]);

  const statusCounts = React.useMemo(() => {
    let overdue = 0;
    let upcoming = 0;
    let partial = 0;
    let paid = 0;
    for (const inst of unitScopedInstallments) {
      if (inst.isOverdue) overdue += 1;
      if (matchesStatus(inst, "upcoming")) upcoming += 1;
      if (inst.status === "PARTIAL") partial += 1;
      if (inst.status === "PAID") paid += 1;
    }
    return {
      all: unitScopedInstallments.length,
      overdue,
      upcoming,
      partial,
      paid,
    };
  }, [unitScopedInstallments]);

  const filteredInstallments = React.useMemo(
    () => unitScopedInstallments.filter((i) => matchesStatus(i, statusFilter)),
    [unitScopedInstallments, statusFilter],
  );

  const filteredTotals = React.useMemo(() => {
    let scheduled = 0n;
    let paid = 0n;
    let remaining = 0n;
    for (const inst of filteredInstallments) {
      scheduled += parseDecimal(inst.amount);
      paid += parseDecimal(inst.paidAmount);
      remaining += parseDecimal(inst.remainingAmount);
    }
    return {
      scheduled: formatDecimal(scheduled),
      paid: formatDecimal(paid),
      remaining: formatDecimal(remaining),
    };
  }, [filteredInstallments]);

  const selectedBucket = React.useMemo(
    () =>
      selectedBookingId === "all"
        ? unitBuckets.length === 1
          ? unitBuckets[0]!
          : null
        : (unitBuckets.find((b) => b.bookingId === selectedBookingId) ?? null),
    [selectedBookingId, unitBuckets],
  );

  const downPaymentEntries = React.useMemo(() => {
    const scopedBookings =
      selectedBookingId === "all"
        ? bookings
        : bookings.filter((b) => b.id === selectedBookingId);

    return scopedBookings
      .map((b) => {
        const dpPaisa = parseDecimal(b.downPayment || "0");
        if (dpPaisa <= 0n) return null;
        const paidTotalPaisa = parseDecimal(b.paidTotal || "0");
        const dpPaidPaisa = paidTotalPaisa > dpPaisa ? dpPaisa : paidTotalPaisa;
        const dpRemainingPaisa = dpPaisa > dpPaidPaisa ? dpPaisa - dpPaidPaisa : 0n;
        const status: "PAID" | "PARTIAL" | "PENDING" =
          dpRemainingPaisa === 0n ? "PAID" : dpPaidPaisa > 0n ? "PARTIAL" : "PENDING";

        return {
          bookingId: b.id,
          bookingNo: b.bookingNo,
          bookingStatus: b.status,
          unitCode: b.unitCode,
          amount: formatDecimal(dpPaisa),
          paid: formatDecimal(dpPaidPaisa),
          remaining: formatDecimal(dpRemainingPaisa),
          remainingPaisa: dpRemainingPaisa,
          status,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => {
        if (!entry) return false;
        if (statusFilter === "all") return true;
        if (statusFilter === "paid") return entry.status === "PAID";
        if (statusFilter === "partial") return entry.status === "PARTIAL";
        if (statusFilter === "upcoming") {
          return (
            entry.bookingStatus === "ACTIVE" &&
            (entry.status === "PENDING" || entry.status === "PARTIAL")
          );
        }
        return false;
      });
  }, [bookings, selectedBookingId, statusFilter]);

  const invoiceDialogInstallments = React.useMemo(() => {
    if (!invoiceDialog) return [];
    return allInstallments
      .filter((i) => i.bookingId === invoiceDialog.booking.id)
      .map((i) => ({
        id: i.id,
        seq: i.seq,
        type: i.type,
        label: i.label,
        dueDate: i.dueDate,
        amount: i.amount,
        paidAmount: i.paidAmount,
        status: i.status,
      }));
  }, [invoiceDialog, allInstallments]);

  function openReceiptVoucher(
    inst: CustomerInstallmentRow,
    rec: CustomerInstallmentLinkedReceipt,
  ) {
    onOpenVoucher({
      kind: "RECEIPT",
      source: rec.source,
      id: rec.id,
      voucherNo: rec.receiptNo,
      title: installmentDisplayLabel(inst),
      amountPkr: rec.amount,
      clientName,
      clientPhone,
      unitCode: inst.unitCode,
    });
  }

  function handleInvoiceAction(inst: CustomerInstallmentRow) {
    if (inst.linkedInvoice) {
      const inv = inst.linkedInvoice;
      onOpenVoucher({
        kind: "INVOICE",
        id: inv.id,
        voucherNo: inv.invoiceNo,
        title: inv.title,
        amountPkr: inv.amountDue,
        clientName,
        clientPhone,
        unitCode: inst.unitCode,
        dueDate: new Date(inv.dueDate).toISOString(),
      });
      return;
    }

    const booking = bookingById.get(inst.bookingId);
    if (!booking) return;
    setInvoiceDialog({ booking, installmentId: inst.id });
  }

  function renderRowActions(inst: CustomerInstallmentRow) {
    const isPaid = inst.status === "PAID";
    const isOpen =
      inst.status === "PENDING" || inst.status === "PARTIAL" || inst.status === "OVERDUE";
    const isActiveBooking = inst.bookingStatus === "ACTIVE";
    const hasReceipts = inst.linkedReceipts.length > 0;
    const hasInvoice = Boolean(inst.linkedInvoice);
    const showInvoiceBtn =
      isOpen && (hasInvoice || (canCreateInvoice && isActiveBooking));
    const showPayBtn = isOpen && canRecordPayment && isActiveBooking;

    if (!hasReceipts && !showInvoiceBtn && !showPayBtn) {
      return <span className="text-[12px] text-ink-muted">—</span>;
    }

    return (
      <div className="inline-flex items-center justify-end gap-1">
        {/* Receipt button (single receipt opens directly; multiple opens picker) */}
        {hasReceipts && inst.linkedReceipts.length === 1 ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px]"
            title={`Print receipt ${inst.linkedReceipts[0]!.receiptNo}`}
            onClick={() => openReceiptVoucher(inst, inst.linkedReceipts[0]!)}
          >
            <Receipt weight="light" className="size-3.5" />
            Receipt
          </Button>
        ) : null}

        {hasReceipts && inst.linkedReceipts.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 gap-1 px-2 text-[11.5px]"
                title="Multiple receipts settled this installment"
              >
                <Receipt weight="light" className="size-3.5" />
                Receipts ({inst.linkedReceipts.length})
                <CaretDown weight="light" className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[220px]">
              {inst.linkedReceipts.map((rec) => (
                <DropdownMenuItem
                  key={`${rec.source}:${rec.id}:${rec.receiptNo}`}
                  onClick={() => openReceiptVoucher(inst, rec)}
                  className="flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink tabular-nums">{rec.receiptNo}</p>
                    <p className="text-[11px] text-ink-muted">
                      {formatKarachiDate(rec.paidAt)}
                    </p>
                  </div>
                  <span className="shrink-0 text-[12px] font-medium text-ink tabular-nums">
                    {formatPkr(rec.amount)}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        {/* Invoice button (opens existing invoice or pre-fills CreateInvoiceDialog) */}
        {showInvoiceBtn ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px]"
            title={
              inst.linkedInvoice
                ? `Print invoice ${inst.linkedInvoice.invoiceNo}`
                : "Generate invoice for this installment"
            }
            onClick={() => handleInvoiceAction(inst)}
          >
            {inst.linkedInvoice ? (
              <Printer weight="light" className="size-3.5" />
            ) : (
              <FileText weight="light" className="size-3.5" />
            )}
            Invoice
          </Button>
        ) : null}

        {/* Quick Pay button for open installments */}
        {showPayBtn && !isPaid ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px] text-primary hover:bg-primary-soft hover:text-primary"
            title={`Record payment for ${inst.unitCode} (${inst.bookingNo})`}
            onClick={() =>
              onRecordPayment(inst.bookingId, {
                installmentId: inst.id,
                installmentLabel: installmentDisplayLabel(inst),
                amountPkr: inst.remainingAmount,
                category: mapInstallmentTypeToPaymentCategory(inst.type),
              })
            }
          >
            <CurrencyCircleDollar weight="light" className="size-3.5" />
            Pay
          </Button>
        ) : null}
      </div>
    );
  }

  function renderInstallmentsTable(
    rows: CustomerInstallmentRow[],
    options: { showUnitColumns: boolean; expandKey: string; initialLimit: number },
  ) {
    const isExpanded = Boolean(expandedLists[options.expandKey]);
    const visibleRows = isExpanded ? rows : rows.slice(0, options.initialLimit);
    const hiddenCount = rows.length - visibleRows.length;

    return (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
              {options.showUnitColumns ? (
                <>
                  <th className="px-3 py-2.5">Unit</th>
                  <th className="px-3 py-2.5">Booking</th>
                </>
              ) : null}
              <th className="px-3 py-2.5">Installment</th>
              <th className="px-3 py-2.5">Due Date</th>
              <th className="px-3 py-2.5 text-right">Amount</th>
              <th className="px-3 py-2.5 text-right">Paid</th>
              <th className="px-3 py-2.5 text-right">Remaining</th>
              <th className="px-3 py-2.5 text-right">Status</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visibleRows.map((inst) => {
              const isPaidRow = inst.status === "PAID";
              return (
                <tr
                  key={inst.id}
                  className={cn(
                    "transition-colors hover:bg-subtle/50",
                    isPaidRow && "bg-subtle/20",
                  )}
                >
                  {options.showUnitColumns ? (
                    <>
                      <td className="unit-code px-3 py-2.5 font-medium text-ink">
                        {inst.unitCode}
                      </td>
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/bookings/${inst.bookingId}` as Route}
                          className="font-medium text-primary hover:underline"
                        >
                          {inst.bookingNo}
                        </Link>
                      </td>
                    </>
                  ) : null}
                  <td className="px-3 py-2.5">
                    <p
                      className={cn(
                        "font-medium",
                        isPaidRow ? "text-ink-muted" : "text-ink",
                      )}
                    >
                      {installmentDisplayLabel(inst)}
                    </p>
                    {inst.linkedReceipts.length > 0 || inst.linkedInvoice ? (
                      <p className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                        {inst.linkedReceipts.length > 0
                          ? `RCP: ${inst.linkedReceipts.map((r) => r.receiptNo).join(", ")}`
                          : null}
                        {inst.linkedReceipts.length > 0 && inst.linkedInvoice
                          ? " · "
                          : null}
                        {inst.linkedInvoice
                          ? `INV: ${inst.linkedInvoice.invoiceNo}`
                          : null}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-ink-muted tabular-nums">
                    {formatKarachiDate(inst.dueDate)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2.5 text-right tabular-nums",
                      isPaidRow ? "text-ink-muted" : "text-ink",
                    )}
                  >
                    {formatPkr(inst.amount)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-ink-muted tabular-nums">
                    {formatPkr(inst.paidAmount)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2.5 text-right font-medium tabular-nums",
                      inst.isOverdue
                        ? "text-danger"
                        : isPaidRow
                          ? "text-ink-muted"
                          : "text-ink",
                    )}
                  >
                    {formatPkr(inst.remainingAmount)}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Badge tone={statusBadgeTone(inst.status)}>
                      {inst.isOverdue ? `Overdue (${inst.daysOverdue}d)` : inst.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-right">{renderRowActions(inst)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {hiddenCount > 0 ? (
          <div className="flex items-center justify-center border-t border-line bg-subtle/20 py-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-[12px] text-primary hover:bg-primary-soft hover:text-primary"
              onClick={() =>
                setExpandedLists((prev) => ({ ...prev, [options.expandKey]: true }))
              }
            >
              Show all {rows.length} installments (+{hiddenCount} more)
            </Button>
          </div>
        ) : rows.length > options.initialLimit && isExpanded ? (
          <div className="flex items-center justify-center border-t border-line bg-subtle/20 py-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-[12px] text-ink-muted hover:text-ink"
              onClick={() =>
                setExpandedLists((prev) => ({ ...prev, [options.expandKey]: false }))
              }
            >
              Show fewer
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  const statusTabs: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: statusCounts.all },
    { id: "overdue", label: "Overdue", count: statusCounts.overdue },
    { id: "upcoming", label: "Upcoming", count: statusCounts.upcoming },
    ...(statusCounts.partial > 0
      ? [{ id: "partial" as const, label: "Partial", count: statusCounts.partial }]
      : []),
    { id: "paid", label: "Paid", count: statusCounts.paid },
  ];

  const showGrouped =
    hasMultipleUnits && selectedBookingId === "all" && viewMode === "grouped";

  return (
    <div className="space-y-3.5">
      {/* Row 1: Unit selector pills (when multiple bookings) + View toggle / Primary actions */}
      {hasMultipleUnits ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedBookingId("all")}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-colors",
                selectedBookingId === "all"
                  ? "border-primary bg-primary text-white"
                  : "border-border bg-surface text-ink-muted hover:text-ink",
              )}
            >
              <span>All Units</span>
              <span
                className={cn(
                  "py-0.2 rounded-full px-1.5 text-[11px] tabular-nums",
                  selectedBookingId === "all"
                    ? "bg-white/20 text-white"
                    : "bg-subtle text-ink-muted",
                )}
              >
                {allInstallments.length}
              </span>
            </button>

            {unitBuckets.map((bucket) => {
              const active = selectedBookingId === bucket.bookingId;
              return (
                <button
                  key={bucket.bookingId}
                  type="button"
                  onClick={() => setSelectedBookingId(bucket.bookingId)}
                  title={`${bucket.unitCode} · ${bucket.bookingNo} (${bucket.paidCount}/${bucket.totalCount} paid)`}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface text-ink hover:border-ink-muted/40",
                  )}
                >
                  <span className="unit-code">{bucket.unitCode}</span>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      active ? "text-white/80" : "text-ink-muted",
                    )}
                  >
                    {bucket.paidCount}/{bucket.totalCount}
                  </span>
                  {bucket.overdueCount > 0 ? (
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        active ? "bg-white" : "bg-danger",
                      )}
                      aria-label={`${bucket.overdueCount} overdue`}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedBookingId === "all" ? (
              <SegmentedControl
                size="sm"
                value={viewMode}
                onValueChange={setViewMode}
                options={[
                  { value: "grouped", label: "By Unit" },
                  { value: "chronological", label: "Timeline" },
                ]}
              />
            ) : null}

            {selectedBucket ? (
              <Button asChild variant="secondary" size="sm">
                <a
                  href={`/api/documents/installments/booking/${selectedBucket.bookingId}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Printer weight="light" className="size-4" />
                  Print Schedule
                </a>
              </Button>
            ) : null}

            {canRecordPayment &&
            (selectedBucket
              ? selectedBucket.bookingStatus === "ACTIVE"
              : hasActiveBookings) ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onRecordPayment(selectedBucket?.bookingId)}
              >
                <CurrencyCircleDollar weight="light" className="size-4" />
                Record Payment
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Row 2: Status filter pills with counts + Single-unit actions (if only 1 booking) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {statusTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-surface text-ink-muted hover:text-ink",
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "text-[11px] tabular-nums",
                    active ? "text-white/80" : "text-ink-muted",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hasMultipleUnits && selectedBucket ? (
            <Button asChild variant="secondary" size="sm">
              <a
                href={`/api/documents/installments/booking/${selectedBucket.bookingId}/pdf`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Printer weight="light" className="size-4" />
                Print Schedule
              </a>
            </Button>
          ) : null}

          {!hasMultipleUnits && canRecordPayment && hasActiveBookings ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onRecordPayment(selectedBucket?.bookingId)}
            >
              <CurrencyCircleDollar weight="light" className="size-4" />
              Record Payment
            </Button>
          ) : null}
        </div>
      </div>

      {/* Row 3: Filtered totals strip */}
      {filteredInstallments.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 rounded-[8px] border border-line bg-subtle/40 px-3.5 py-2 text-[12px]">
          <span className="font-medium text-ink-muted tabular-nums">
            Showing <strong className="text-ink">{filteredInstallments.length}</strong>{" "}
            {filteredInstallments.length === 1 ? "installment" : "installments"}
            {selectedBucket ? (
              <>
                {" "}
                for{" "}
                <span className="unit-code font-semibold text-ink">
                  {selectedBucket.unitCode}
                </span>{" "}
                (
                <Link
                  href={`/bookings/${selectedBucket.bookingId}` as Route}
                  className="text-primary hover:underline"
                >
                  {selectedBucket.bookingNo}
                </Link>
                )
              </>
            ) : null}
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="text-ink-muted">
              Scheduled:{" "}
              <strong className="font-medium text-ink">
                {formatPkr(filteredTotals.scheduled)}
              </strong>
            </span>
            <span className="text-ink-muted">
              Paid:{" "}
              <strong className="font-medium text-available">
                {formatPkr(filteredTotals.paid)}
              </strong>
            </span>
            <span className="text-ink-muted">
              Remaining:{" "}
              <strong className="font-semibold text-ink">
                {formatPkr(filteredTotals.remaining)}
              </strong>
            </span>
          </div>
        </div>
      ) : null}

      {/* Down Payment summary strip(s) — stored on booking, settled before installments */}
      {downPaymentEntries.length > 0 ? (
        <div className="space-y-2">
          {downPaymentEntries.map((dp) => (
            <div
              key={dp.bookingId}
              className={cn(
                "flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-[12.5px]",
                dp.remainingPaisa > 0n
                  ? "border-primary/25 bg-primary-soft/35"
                  : "border-line bg-subtle/30",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">Down Payment</span>
                {hasMultipleUnits ? (
                  <span className="unit-code rounded bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-ink">
                    {dp.unitCode}
                  </span>
                ) : null}
                <Badge tone={statusBadgeTone(dp.status)}>{dp.status}</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                <span className="text-ink-muted">
                  Amount:{" "}
                  <strong className="font-medium text-ink">{formatPkr(dp.amount)}</strong>
                </span>
                <span className="text-ink-muted">
                  Paid:{" "}
                  <strong className="font-medium text-available">
                    {formatPkr(dp.paid)}
                  </strong>
                </span>
                <span className="text-ink-muted">
                  Remaining:{" "}
                  <strong className="font-semibold text-ink">
                    {formatPkr(dp.remaining)}
                  </strong>
                </span>
                {dp.remainingPaisa > 0n &&
                canRecordPayment &&
                dp.bookingStatus === "ACTIVE" ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-7 gap-1 px-2.5 text-[11.5px] text-primary hover:bg-primary-soft hover:text-primary"
                    onClick={() =>
                      onRecordPayment(dp.bookingId, {
                        installmentLabel: "Down Payment",
                        amountPkr: dp.remaining,
                        category: "DOWN_PAYMENT",
                      })
                    }
                  >
                    <CurrencyCircleDollar weight="light" className="size-3.5" />
                    Pay Down Payment
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* Content: Empty, Grouped by Unit, or Flat Table */}
      {filteredInstallments.length === 0 ? (
        <EmptyState
          title="No installments in this view"
          description="Try switching the status or unit filter to see other installments."
        />
      ) : showGrouped ? (
        <div className="space-y-4">
          {unitBuckets.map((bucket) => {
            const bucketRows = bucket.rows.filter((r) => matchesStatus(r, statusFilter));
            if (bucketRows.length === 0) return null;
            const isCollapsed = Boolean(collapsedBookings[bucket.bookingId]);

            return (
              <div
                key={bucket.bookingId}
                className="overflow-hidden rounded-[10px] border border-border bg-surface"
              >
                {/* Unit Group Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle/40 px-4 py-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedBookings((prev) => ({
                          ...prev,
                          [bucket.bookingId]: !prev[bucket.bookingId],
                        }))
                      }
                      className="inline-flex size-6 cursor-pointer items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-surface hover:text-ink"
                      aria-label={
                        isCollapsed ? "Expand unit schedule" : "Collapse unit schedule"
                      }
                    >
                      {isCollapsed ? (
                        <CaretRight weight="light" className="size-4" />
                      ) : (
                        <CaretDown weight="light" className="size-4" />
                      )}
                    </button>

                    <span className="unit-code text-[14px] font-semibold text-ink">
                      {bucket.unitCode}
                    </span>

                    <Link
                      href={`/bookings/${bucket.bookingId}` as Route}
                      className="text-[12.5px] font-medium text-primary hover:underline"
                    >
                      {bucket.bookingNo}
                    </Link>

                    <Badge tone={statusBadgeTone(bucket.bookingStatus)}>
                      {bucket.bookingStatus}
                    </Badge>

                    {bucket.overdueCount > 0 ? (
                      <Badge tone="bad">{bucket.overdueCount} Overdue</Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="hidden items-center gap-3 text-[12px] tabular-nums sm:flex">
                      <span className="text-ink-muted">
                        {bucket.paidCount}/{bucket.totalCount} paid ({bucket.paidPercent}
                        %)
                      </span>
                      <span className="text-ink-muted">
                        Paid:{" "}
                        <strong className="font-medium text-ink">
                          {formatPkr(bucket.paid)}
                        </strong>
                      </span>
                      <span className="text-ink-muted">
                        Balance:{" "}
                        <strong className="font-semibold text-ink">
                          {formatPkr(bucket.remaining)}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        asChild
                        variant="secondary"
                        size="sm"
                        className="h-7 gap-1 px-2 text-[11.5px]"
                      >
                        <a
                          href={`/api/documents/installments/booking/${bucket.bookingId}/pdf`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Printer weight="light" className="size-3.5" />
                          Schedule
                        </a>
                      </Button>

                      {canRecordPayment && bucket.bookingStatus === "ACTIVE" ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="h-7 gap-1 px-2 text-[11.5px]"
                          onClick={() => onRecordPayment(bucket.bookingId)}
                        >
                          <CurrencyCircleDollar weight="light" className="size-3.5" />
                          Pay
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Unit Group Table */}
                {!isCollapsed
                  ? renderInstallmentsTable(bucketRows, {
                      showUnitColumns: false,
                      expandKey: `group:${bucket.bookingId}:${statusFilter}`,
                      initialLimit: GROUP_INITIAL_ROWS,
                    })
                  : null}
              </div>
            );
          })}
        </div>
      ) : (
        renderInstallmentsTable(filteredInstallments, {
          showUnitColumns: selectedBookingId === "all" && hasMultipleUnits,
          expandKey: `flat:${selectedBookingId}:${statusFilter}`,
          initialLimit: FLAT_INITIAL_ROWS,
        })
      )}

      {/* Generate Invoice Dialog (for Pending / Overdue / Partial installments without an invoice) */}
      {invoiceDialog ? (
        <CreateInvoiceDialog
          open={Boolean(invoiceDialog)}
          onOpenChange={(open) => {
            if (!open) setInvoiceDialog(null);
          }}
          bookingId={invoiceDialog.booking.id}
          bookingNo={invoiceDialog.booking.bookingNo}
          unitCode={invoiceDialog.booking.unitCode}
          clientName={clientName}
          clientPhone={clientPhone}
          downPaymentRequired={invoiceDialog.booking.downPayment}
          paidTotal={invoiceDialog.booking.paidTotal}
          installments={invoiceDialogInstallments}
          initialMode="INSTALLMENTS"
          initialInstallmentId={invoiceDialog.installmentId}
          onPreviewReady={onOpenVoucher}
        />
      ) : null}
    </div>
  );
}
