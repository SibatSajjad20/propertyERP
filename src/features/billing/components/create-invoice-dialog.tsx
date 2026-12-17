"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FileText, Receipt } from "@phosphor-icons/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Pill } from "@/components/ui/badge";
import { formatPkr, parseDecimal, formatDecimal } from "@/lib/money";
import { cn } from "@/lib/cn";
import { toast } from "sonner";
import { createInvoice } from "../actions";
import {
  VoucherPreviewDialog,
  type VoucherPreviewTarget,
} from "./voucher-preview-dialog";

export interface InvoiceableInstallment {
  id: string;
  seq: number;
  type?: string | null;
  label?: string | null;
  dueDate: Date | string;
  amount: string;
  paidAmount: string;
  status: string;
}

export interface CreateInvoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  bookingNo: string;
  unitCode: string;
  clientName: string;
  clientPhone?: string | null;
  downPaymentRequired?: string;
  paidTotal?: string;
  installments: InvoiceableInstallment[];
  /** Optional pre-selected mode or single installment id */
  initialMode?: "INSTALLMENTS" | "DOWN_PAYMENT" | "CONSOLIDATED_DUE";
  initialInstallmentId?: string | null;
  onCreated?: () => void;
  /**
   * Optional callback when an invoice is generated and ready for preview.
   * When provided, the parent owns the VoucherPreviewDialog (important when
   * the parent conditionally unmounts CreateInvoiceDialog on close).
   */
  onPreviewReady?: (target: VoucherPreviewTarget) => void;
}

function instDisplayLabel(inst: InvoiceableInstallment): string {
  if (inst.label) return inst.label;
  if (inst.type === "BALLOON") return `Balloon #${inst.seq}`;
  if (inst.type === "POSSESSION") return "Possession";
  if (inst.type === "POST_POSSESSION") return "Post-Possession";
  return `Installment #${inst.seq}`;
}

function toDateInputValue(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function defaultFutureDateStr(raw?: Date | string | null): string {
  const now = new Date();
  if (raw) {
    const parsed = raw instanceof Date ? raw : new Date(raw);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > now.getTime()) {
      return toDateInputValue(parsed);
    }
  }
  const plus7 = new Date(now);
  plus7.setDate(plus7.getDate() + 7);
  return toDateInputValue(plus7);
}

export function CreateInvoiceDialog(props: CreateInvoiceDialogProps) {
  const [previewTarget, setPreviewTarget] = React.useState<VoucherPreviewTarget | null>(
    null,
  );
  const handlePreviewReady = props.onPreviewReady ?? setPreviewTarget;

  return (
    <>
      {props.open ? (
        <CreateInvoiceDialogInner
          key={`${props.bookingId}-${props.initialMode ?? ""}-${props.initialInstallmentId ?? ""}`}
          {...props}
          onPreviewReady={handlePreviewReady}
        />
      ) : null}

      {!props.onPreviewReady && (
        <VoucherPreviewDialog
          open={Boolean(previewTarget)}
          onOpenChange={(isOpen) => {
            if (!isOpen) setPreviewTarget(null);
          }}
          target={previewTarget}
          defaultCopyMode="client"
        />
      )}
    </>
  );
}

function CreateInvoiceDialogInner({
  open,
  onOpenChange,
  bookingId,
  bookingNo,
  unitCode,
  clientName,
  clientPhone,
  downPaymentRequired = "0",
  paidTotal = "0",
  installments,
  initialMode,
  initialInstallmentId,
  onCreated,
  onPreviewReady,
}: CreateInvoiceDialogProps & {
  onPreviewReady: (target: VoucherPreviewTarget) => void;
}) {
  const router = useRouter();
  const [mountNowMs] = React.useState(() => Date.now());

  const unpaidInstallments = React.useMemo(
    () => installments.filter((i) => i.status !== "PAID" && i.status !== "CANCELLED"),
    [installments],
  );

  const dpRemainingPaisa = React.useMemo(() => {
    const req = parseDecimal(downPaymentRequired || "0");
    const paid = parseDecimal(paidTotal || "0");
    return req > paid ? req - paid : 0n;
  }, [downPaymentRequired, paidTotal]);

  const hasDpBalance = dpRemainingPaisa > 0n;

  const [mode, setMode] = React.useState<
    "INSTALLMENTS" | "DOWN_PAYMENT" | "CONSOLIDATED_DUE"
  >(() => {
    if (initialInstallmentId) return "INSTALLMENTS";
    if (initialMode) return initialMode;
    if (hasDpBalance) return "DOWN_PAYMENT";
    if (unpaidInstallments.length > 0) return "INSTALLMENTS";
    return "CONSOLIDATED_DUE";
  });

  const [selectedIds, setSelectedIds] = React.useState<string[]>(() => {
    if (initialInstallmentId) return [initialInstallmentId];
    if (unpaidInstallments[0]) return [unpaidInstallments[0].id];
    return [];
  });

  const [includeSurcharge, setIncludeSurcharge] = React.useState(true);
  const [dueDate, setDueDate] = React.useState(() => {
    if (initialInstallmentId) {
      const found = unpaidInstallments.find((i) => i.id === initialInstallmentId);
      return defaultFutureDateStr(found?.dueDate);
    }
    if (!hasDpBalance && unpaidInstallments[0]) {
      return defaultFutureDateStr(unpaidInstallments[0].dueDate);
    }
    return defaultFutureDateStr(null);
  });
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  function toggleInstallment(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  const estimatedDuePaisa = React.useMemo(() => {
    if (mode === "DOWN_PAYMENT") return dpRemainingPaisa;
    const rows =
      mode === "INSTALLMENTS"
        ? unpaidInstallments.filter((i) => selectedIds.includes(i.id))
        : unpaidInstallments.filter(
            (i) =>
              i.status === "OVERDUE" ||
              i.status === "PARTIAL" ||
              new Date(i.dueDate).getTime() <= mountNowMs,
          );
    const effectiveRows =
      rows.length > 0
        ? rows
        : mode === "CONSOLIDATED_DUE" && unpaidInstallments[0]
          ? [unpaidInstallments[0]]
          : [];
    let total = mode === "CONSOLIDATED_DUE" ? dpRemainingPaisa : 0n;
    for (const r of effectiveRows) {
      const amt = parseDecimal(r.amount || "0");
      const paid = parseDecimal(r.paidAmount || "0");
      if (amt > paid) total += amt - paid;
    }
    return total;
  }, [mode, dpRemainingPaisa, unpaidInstallments, selectedIds, mountNowMs]);

  async function handleGenerate() {
    if (mode === "INSTALLMENTS" && selectedIds.length === 0) {
      toast.error("Please select at least one unpaid installment.");
      return;
    }
    setSubmitting(true);
    try {
      const created = await createInvoice({
        bookingId,
        mode,
        installmentIds: mode === "INSTALLMENTS" ? selectedIds : undefined,
        includeSurcharge,
        dueDate: dueDate ? new Date(`${dueDate}T23:59:59`).toISOString() : undefined,
        notes: notes.trim() || undefined,
      });

      toast.success(`Invoice ${created.invoiceNo} generated!`);
      onPreviewReady({
        kind: "INVOICE",
        id: created.id,
        voucherNo: created.invoiceNo,
        title: created.title,
        amountPkr: created.amountDue,
        clientName,
        clientPhone,
        unitCode,
        dueDate:
          created.dueDate instanceof Date
            ? created.dueDate.toISOString()
            : new Date(created.dueDate).toISOString(),
        stampLabel:
          created.status === "OVERDUE"
            ? "OVERDUE"
            : created.status === "PARTIAL"
              ? "PARTIALLY PAID"
              : "PAYMENT DUE",
        stampTone:
          created.status === "OVERDUE"
            ? "danger"
            : created.status === "PARTIAL"
              ? "warning"
              : "info",
      });
      onOpenChange(false);
      onCreated?.();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate invoice");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <FileText weight="light" className="size-4.5 text-primary" />
            Generate Payment Invoice
          </DialogTitle>
          <DialogDescription>
            Create a numbered payment reminder invoice for{" "}
            <strong className="text-ink">{clientName}</strong> · Unit{" "}
            <strong className="text-ink">{unitCode}</strong> ({bookingNo}).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Invoice Type Selector */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {hasDpBalance && (
              <button
                type="button"
                onClick={() => setMode("DOWN_PAYMENT")}
                className={cn(
                  "rounded-[8px] border px-3 py-2.5 text-left text-[12.5px] transition-colors",
                  mode === "DOWN_PAYMENT"
                    ? "border-primary bg-primary-soft/40 font-semibold text-primary"
                    : "border-line bg-surface text-ink hover:border-line-strong",
                )}
              >
                <div>Down Payment</div>
                <div className="mt-0.5 text-[11px] font-normal text-ink-muted tabular-nums">
                  Due: {formatPkr(formatDecimal(dpRemainingPaisa))}
                </div>
              </button>
            )}

            {unpaidInstallments.length > 0 && (
              <button
                type="button"
                onClick={() => setMode("INSTALLMENTS")}
                className={cn(
                  "rounded-[8px] border px-3 py-2.5 text-left text-[12.5px] transition-colors",
                  mode === "INSTALLMENTS"
                    ? "border-primary bg-primary-soft/40 font-semibold text-primary"
                    : "border-line bg-surface text-ink hover:border-line-strong",
                )}
              >
                <div>Specific Installment(s)</div>
                <div className="mt-0.5 text-[11px] font-normal text-ink-muted">
                  {unpaidInstallments.length} unpaid
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMode("CONSOLIDATED_DUE")}
              className={cn(
                "rounded-[8px] border px-3 py-2.5 text-left text-[12.5px] transition-colors",
                mode === "CONSOLIDATED_DUE"
                  ? "border-primary bg-primary-soft/40 font-semibold text-primary"
                  : "border-line bg-surface text-ink hover:border-line-strong",
              )}
            >
              <div>All Current Dues</div>
              <div className="mt-0.5 text-[11px] font-normal text-ink-muted">
                Overdue + current
              </div>
            </button>
          </div>

          {/* Installment picker when mode === INSTALLMENTS */}
          {mode === "INSTALLMENTS" && (
            <div className="space-y-1.5">
              <Label className="text-[12px]">Select Installment(s)</Label>
              <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-[8px] border border-line bg-subtle/30 p-2.5">
                {unpaidInstallments.map((inst) => {
                  const checked = selectedIds.includes(inst.id);
                  const amt = parseDecimal(inst.amount || "0");
                  const paid = parseDecimal(inst.paidAmount || "0");
                  const rem = amt > paid ? amt - paid : 0n;
                  return (
                    <label
                      key={inst.id}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-2 rounded-[6px] border px-2.5 py-2 text-[12.5px] transition-colors",
                        checked
                          ? "border-primary/50 bg-surface"
                          : "border-transparent hover:bg-surface/70",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleInstallment(inst.id)}
                        />
                        <div>
                          <div className="font-medium text-ink">
                            {instDisplayLabel(inst)}
                          </div>
                          <div className="text-[11px] text-ink-muted tabular-nums">
                            Due{" "}
                            {new Date(inst.dueDate).toLocaleDateString("en-GB", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {inst.status === "OVERDUE" ? (
                          <Pill tone="sold">Overdue</Pill>
                        ) : inst.status === "PARTIAL" ? (
                          <Pill tone="accent">Partial</Pill>
                        ) : null}
                        <span className="font-semibold text-ink tabular-nums">
                          {formatPkr(formatDecimal(rem))}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="invoice-due-date" className="mb-1 block text-[12px]">
                Payment Due Date
              </Label>
              <Input
                id="invoice-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-ink">
                <Checkbox
                  checked={includeSurcharge}
                  onCheckedChange={(v) => setIncludeSurcharge(Boolean(v))}
                />
                <span>Include accrued late surcharge (if applicable)</span>
              </label>
            </div>
          </div>

          <div>
            <Label htmlFor="invoice-notes" className="mb-1 block text-[12px]">
              Reminder Note (Optional)
            </Label>
            <Input
              id="invoice-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Kindly deposit before month-end to avoid late surcharge"
            />
          </div>

          {/* Estimated Amount Strip */}
          <div className="flex items-center justify-between rounded-[8px] border border-line bg-subtle/40 px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px] text-ink-muted">
              <Receipt weight="light" className="size-4 text-primary" />
              <span>Estimated Principal Due</span>
            </div>
            <span className="font-sans text-[15px] font-bold text-primary tabular-nums">
              {formatPkr(formatDecimal(estimatedDuePaisa))}
            </span>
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
            onClick={handleGenerate}
            disabled={submitting || estimatedDuePaisa <= 0n}
          >
            {submitting ? "Generating..." : "Generate & Preview Invoice"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
