"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, MagnifyingGlass, Printer, XCircle } from "@phosphor-icons/react";
import { PageHeader } from "@/components/page-header";
import { StatStrip, StatCell } from "@/components/ui/stat-strip";
import { Panel } from "@/components/ui/panel";
import { Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import { formatPkr, formatDecimal, parseDecimal } from "@/lib/money";
import type { UserRole } from "@/db/schema/enums";
import { toast } from "sonner";
import type { BillingInvoiceListItem, BillingReceiptListItem } from "../queries";
import type { VoucherStampTone } from "../stamp-status";
import { cancelInvoice } from "../actions";
import {
  VoucherPreviewDialog,
  type VoucherPreviewTarget,
} from "./voucher-preview-dialog";

function stampToPillTone(tone: VoucherStampTone) {
  switch (tone) {
    case "success":
      return "available" as const;
    case "warning":
      return "accent" as const;
    case "danger":
      return "sold" as const;
    case "info":
      return "primary" as const;
    default:
      return "muted" as const;
  }
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function BillingScreen({
  receipts,
  invoices,
  role,
  initialTab = "receipts",
}: {
  receipts: BillingReceiptListItem[];
  invoices: BillingInvoiceListItem[];
  role: UserRole;
  initialTab?: string;
}) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"receipts" | "invoices">(
    initialTab === "invoices" ? "invoices" : "receipts",
  );
  const [query, setQuery] = React.useState("");
  const [receiptSourceFilter, setReceiptSourceFilter] = React.useState<string>("ALL");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = React.useState<string>("ALL");
  const [previewTarget, setPreviewTarget] = React.useState<VoucherPreviewTarget | null>(
    null,
  );
  const [cancelTarget, setCancelTarget] = React.useState<BillingInvoiceListItem | null>(
    null,
  );
  const [cancelReason, setCancelReason] = React.useState("");
  const [isCancelling, setIsCancelling] = React.useState(false);

  const canCancelInvoice = role === "ADMIN" || role === "INVENTORY_MANAGER";

  const stats = React.useMemo(() => {
    let totalCollectedPaisa = 0n;
    let activeReceiptsCount = 0;
    for (const r of receipts) {
      if (!r.isVoided) {
        activeReceiptsCount++;
        totalCollectedPaisa += parseDecimal(r.amountPkr || "0");
      }
    }

    let openInvoicesCount = 0;
    let overdueInvoicesCount = 0;
    let openInvoicesPaisa = 0n;
    for (const inv of invoices) {
      if (inv.stamp.code !== "PAID" && inv.stamp.code !== "CANCELLED") {
        openInvoicesCount++;
        openInvoicesPaisa += parseDecimal(inv.amountDuePkr || "0");
        if (inv.stamp.code === "OVERDUE") {
          overdueInvoicesCount++;
        }
      }
    }

    return {
      activeReceiptsCount,
      totalCollectedPkr: formatDecimal(totalCollectedPaisa),
      openInvoicesCount,
      overdueInvoicesCount,
      openInvoicesPkr: formatDecimal(openInvoicesPaisa),
    };
  }, [receipts, invoices]);

  const filteredReceipts = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return receipts.filter((r) => {
      if (receiptSourceFilter !== "ALL" && r.source !== receiptSourceFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.receiptNo.toLowerCase().includes(q) ||
        r.clientName.toLowerCase().includes(q) ||
        r.clientCnic.toLowerCase().includes(q) ||
        r.unitCode.toLowerCase().includes(q) ||
        r.paymentTypeLabel.toLowerCase().includes(q) ||
        (r.bookingNo?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [receipts, query, receiptSourceFilter]);

  const filteredInvoices = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (invoiceStatusFilter !== "ALL") {
        if (invoiceStatusFilter === "OPEN") {
          if (inv.stamp.code === "PAID" || inv.stamp.code === "CANCELLED") return false;
        } else if (inv.stamp.code !== invoiceStatusFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        inv.invoiceNo.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        inv.clientCnic.toLowerCase().includes(q) ||
        inv.unitCode.toLowerCase().includes(q) ||
        inv.title.toLowerCase().includes(q) ||
        (inv.bookingNo?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [invoices, query, invoiceStatusFilter]);

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 3) {
      toast.error("Please enter a cancellation reason (min 3 characters).");
      return;
    }
    setIsCancelling(true);
    try {
      await cancelInvoice({
        invoiceId: cancelTarget.id,
        reason: cancelReason.trim(),
      });
      toast.success(`Invoice ${cancelTarget.invoiceNo} cancelled.`);
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel invoice");
    } finally {
      setIsCancelling(false);
    }
  }

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Receipts & Invoices"
        meta={[
          `${stats.activeReceiptsCount} receipts issued`,
          `${stats.openInvoicesCount} open invoices`,
        ]}
        actions={
          <SegmentedControl
            value={tab}
            onValueChange={(v) => setTab(v as "receipts" | "invoices")}
            options={[
              { value: "receipts", label: `Receipts (${receipts.length})` },
              { value: "invoices", label: `Invoices (${invoices.length})` },
            ]}
          />
        }
      />

      <StatStrip columns={4}>
        <StatCell
          label="Receipts Issued"
          value={String(stats.activeReceiptsCount)}
          subLine="Tokens, down payments, installments & sales"
        />
        <StatCell
          label="Total Receipted"
          value={formatPkr(stats.totalCollectedPkr)}
          subLine="Across active non-voided receipts"
          valueClassName="text-available"
        />
        <StatCell
          label="Open Invoices"
          value={String(stats.openInvoicesCount)}
          subLine={
            stats.overdueInvoicesCount > 0
              ? `${stats.overdueInvoicesCount} overdue`
              : "All current"
          }
          valueClassName={stats.overdueInvoicesCount > 0 ? "text-sold" : "text-primary"}
        />
        <StatCell
          label="Invoiced Receivable"
          value={formatPkr(stats.openInvoicesPkr)}
          subLine="Total across open reminder invoices"
        />
      </StatStrip>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <MagnifyingGlass
            weight="light"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              tab === "receipts"
                ? "Search receipt #, client, CNIC, unit..."
                : "Search invoice #, client, CNIC, unit..."
            }
            className="pl-9"
          />
        </div>

        {tab === "receipts" ? (
          <SegmentedControl
            value={receiptSourceFilter}
            onValueChange={setReceiptSourceFilter}
            options={[
              { value: "ALL", label: "All" },
              { value: "payment", label: "Installments & DP" },
              { value: "token", label: "Tokens" },
              { value: "sale", label: "Direct Sales" },
            ]}
          />
        ) : (
          <SegmentedControl
            value={invoiceStatusFilter}
            onValueChange={setInvoiceStatusFilter}
            options={[
              { value: "ALL", label: "All" },
              { value: "OPEN", label: "Open" },
              { value: "OVERDUE", label: "Overdue" },
              { value: "PAID", label: "Paid" },
              { value: "CANCELLED", label: "Cancelled" },
            ]}
          />
        )}
      </div>

      {/* Receipts Table */}
      {tab === "receipts" ? (
        <Panel
          title="Payment Receipts"
          hint="Official stamped proof of payment — Dual Copy (Print) or Client Copy (WhatsApp Share)"
          bodyClassName="p-0"
        >
          {filteredReceipts.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title="No matching receipts"
                description="Receipts are generated automatically whenever a token, down payment, installment, or direct sale is recorded."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-subtle/40 text-[11.5px] font-medium tracking-wider text-ink-muted uppercase">
                    <th className="px-4 py-3">Receipt #</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Client &amp; Unit</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Stamp</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredReceipts.map((r) => (
                    <tr key={r.id} className="transition-colors hover:bg-subtle/30">
                      <td className="px-4 py-3 font-medium text-primary tabular-nums">
                        {r.receiptNo}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-ink-muted tabular-nums">
                        {fmtDate(r.paidAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink">{r.clientName}</div>
                        <div className="text-[11.5px] text-ink-muted tabular-nums">
                          {r.unitCode} · {r.floorName}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-ink">{r.paymentTypeLabel}</td>
                      <td className="px-4 py-3 text-ink-muted">
                        <div>{r.method.replaceAll("_", " ")}</div>
                        {r.bank ? (
                          <div className="text-[11px] text-ink-faint">{r.bank}</div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-ink tabular-nums">
                        {formatPkr(r.amountPkr)}
                      </td>
                      <td className="px-4 py-3">
                        <Pill tone={stampToPillTone(r.stamp.tone)}>{r.stamp.label}</Pill>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setPreviewTarget({
                                kind: "RECEIPT",
                                source: r.source,
                                id: r.sourceId,
                                voucherNo: r.receiptNo,
                                title: r.paymentTypeLabel,
                                amountPkr: r.amountPkr,
                                clientName: r.clientName,
                                clientPhone: r.clientPhone,
                                unitCode: r.unitCode,
                                stampLabel: r.stamp.label,
                                stampTone: r.stamp.tone,
                              })
                            }
                          >
                            <Printer weight="light" className="size-3.5" />
                            <span>Receipt</span>
                          </Button>
                          {r.bookingId ? (
                            <Button variant="ghost" size="sm" asChild>
                              <Link href={`/bookings/${r.bookingId}` as never}>
                                Booking
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : (
        /* Invoices Table */
        <Panel
          title="Payment Invoices"
          hint="Generated payment reminders — statuses sync automatically as payments are recorded"
          bodyClassName="p-0"
        >
          {filteredInvoices.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title="No invoices found"
                description="Generate an invoice from any Booking, Installment schedule, or Client Ledger to send a payment reminder."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-subtle/40 text-[11.5px] font-medium tracking-wider text-ink-muted uppercase">
                    <th className="px-4 py-3">Invoice #</th>
                    <th className="px-4 py-3">Issued / Due</th>
                    <th className="px-4 py-3">Client &amp; Unit</th>
                    <th className="px-4 py-3">For</th>
                    <th className="px-4 py-3 text-right">Amount Due</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredInvoices.map((inv) => {
                    const isOpen =
                      inv.stamp.code !== "PAID" && inv.stamp.code !== "CANCELLED";
                    return (
                      <tr key={inv.id} className="transition-colors hover:bg-subtle/30">
                        <td className="px-4 py-3 font-medium text-primary tabular-nums">
                          {inv.invoiceNo}
                        </td>
                        <td className="px-4 py-3 text-[12px] whitespace-nowrap tabular-nums">
                          <div className="text-ink-muted">{fmtDate(inv.issueDate)}</div>
                          <div
                            className={
                              inv.stamp.code === "OVERDUE"
                                ? "font-medium text-sold"
                                : "text-ink"
                            }
                          >
                            Due {fmtDate(inv.dueDate)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-ink">{inv.clientName}</div>
                          <div className="text-[11.5px] text-ink-muted tabular-nums">
                            {inv.unitCode} · {inv.floorName}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-ink">
                          <div>{inv.title}</div>
                          {inv.bookingNo ? (
                            <div className="text-[11px] text-ink-muted tabular-nums">
                              {inv.bookingNo}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-ink tabular-nums">
                          {formatPkr(inv.amountDuePkr)}
                        </td>
                        <td className="px-4 py-3">
                          <Pill tone={stampToPillTone(inv.stamp.tone)}>
                            {inv.stamp.label}
                          </Pill>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                setPreviewTarget({
                                  kind: "INVOICE",
                                  id: inv.id,
                                  voucherNo: inv.invoiceNo,
                                  title: inv.title,
                                  amountPkr: inv.amountDuePkr,
                                  clientName: inv.clientName,
                                  clientPhone: inv.clientPhone,
                                  unitCode: inv.unitCode,
                                  dueDate: inv.dueDate,
                                  stampLabel: inv.stamp.label,
                                  stampTone: inv.stamp.tone,
                                })
                              }
                            >
                              <FileText weight="light" className="size-3.5" />
                              <span>View / Share</span>
                            </Button>

                            {isOpen && canCancelInvoice ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setCancelTarget(inv);
                                  setCancelReason("");
                                }}
                                title="Cancel Invoice"
                              >
                                <XCircle weight="light" className="size-4 text-sold" />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      <VoucherPreviewDialog
        open={Boolean(previewTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPreviewTarget(null);
        }}
        target={previewTarget}
        defaultCopyMode={previewTarget?.kind === "INVOICE" ? "client" : "dual"}
      />

      {/* Cancel Invoice Modal */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setCancelTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel Invoice {cancelTarget?.invoiceNo}</DialogTitle>
            <DialogDescription>
              This marks the invoice as cancelled for audit purposes. It will not affect
              the underlying booking schedule.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Label htmlFor="cancel-inv-reason" className="mb-1 block text-[12px]">
              Cancellation Reason <span className="text-bad">*</span>
            </Label>
            <Input
              id="cancel-inv-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Superseded by consolidated invoice"
            />
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setCancelTarget(null)}
              disabled={isCancelling}
            >
              Keep Invoice
            </Button>
            <Button
              variant="danger"
              onClick={handleConfirmCancel}
              disabled={isCancelling}
            >
              {isCancelling ? "Cancelling..." : "Confirm Cancel"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
