"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Eye, Plus, Trash } from "@phosphor-icons/react";
import { toast } from "sonner";
import type { PaymentMethod, UserRole, CommissionStatus } from "@/db/schema/enums";
import { Panel } from "@/components/ui/panel";
import { Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DefinitionList, DefinitionRow } from "@/components/ui/definition-list";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PaymentProofUpload,
  type PaymentProofValue,
} from "@/features/documents/components/payment-proof-upload";
import { getPaymentProofSignedUrl } from "@/features/documents/payment-proof-actions";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import { recordCommissionPayout, voidCommissionPayment } from "../actions";

export interface CommissionPayoutItem {
  id: string;
  commissionId: string;
  amount: string;
  method: PaymentMethod;
  receiptNo: string | null;
  chequeNo: string | null;
  bank: string | null;
  paidAt: Date | string;
  proofPath: string | null;
  proofMimeType: string | null;
  notes: string | null;
  isVoided: boolean;
  voidedReason: string | null;
  paidByName: string | null;
}

export interface CommissionDetailData {
  id: string;
  bookingId: string;
  unitId: string;
  brokerName: string;
  brokerCnic: string;
  brokerPhone: string;
  commissionType: "AMOUNT" | "PERCENT";
  commissionInputValue: string;
  commissionAmount: string;
  paidAmount: string;
  pendingAmount: string;
  recoveredAmount: string;
  status: CommissionStatus;
  notes: string | null;
  createdAt: Date | string;
  createdByName: string | null;
  payments: CommissionPayoutItem[];
}

function statusBadge(status: CommissionStatus): {
  label: string;
  tone: "available" | "reserved" | "muted" | "sold";
} {
  switch (status) {
    case "PAID":
      return { label: "Paid", tone: "available" };
    case "PARTIAL":
      return { label: "Partial", tone: "reserved" };
    case "RECOVERED":
      return { label: "Recovered on Buyback/Return", tone: "sold" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "muted" };
    default:
      return { label: "Pending", tone: "reserved" };
  }
}

export function CommissionPanel({
  commission,
  role,
}: {
  commission: CommissionDetailData | null | undefined;
  role: UserRole;
}) {
  const router = useRouter();
  const [payoutOpen, setPayoutOpen] = React.useState(false);
  const [payoutAmount, setPayoutAmount] = React.useState("");
  const [method, setMethod] = React.useState<PaymentMethod>("BANK_TRANSFER");
  const [receiptNo, setReceiptNo] = React.useState("");
  const [chequeNo, setChequeNo] = React.useState("");
  const [bank, setBank] = React.useState("");
  const [paidAt, setPaidAt] = React.useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = React.useState("");
  const [proof, setProof] = React.useState<PaymentProofValue | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [voidTarget, setVoidTarget] = React.useState<CommissionPayoutItem | null>(null);
  const [voidReason, setVoidReason] = React.useState("");
  const [voiding, setVoiding] = React.useState(false);

  if (!commission) return null;

  const badge = statusBadge(commission.status);
  const pendingPaisa = parseDecimal(commission.pendingAmount || "0");
  const canPayMore =
    pendingPaisa > 0n &&
    commission.status !== "CANCELLED" &&
    commission.status !== "RECOVERED";
  const isAdmin = role === "ADMIN";

  async function handleViewProof(storagePath: string) {
    const res = await getPaymentProofSignedUrl(storagePath);
    if (!res.ok) {
      toast.error(res.error || "Could not open payment proof");
      return;
    }
    window.open(res.url, "_blank", "noopener,noreferrer");
  }

  async function handleRecordPayout() {
    if (!commission) return;
    if (!payoutAmount || parseDecimal(payoutAmount || "0") <= 0n) {
      toast.error("Enter a valid payout amount greater than 0");
      return;
    }

    setSubmitting(true);
    try {
      await recordCommissionPayout({
        commissionId: commission.id,
        amountPkr: payoutAmount,
        method,
        receiptNo: receiptNo.trim() || undefined,
        chequeNo: chequeNo.trim() || undefined,
        bank: bank.trim() || undefined,
        paidAt,
        proofPath: proof?.storagePath ?? null,
        proofMimeType: proof?.mimeType ?? null,
        notes: notes.trim() || undefined,
      });
      toast.success("Commission payout recorded");
      setPayoutOpen(false);
      setPayoutAmount("");
      setReceiptNo("");
      setChequeNo("");
      setBank("");
      setNotes("");
      setProof(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record payout");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidPayout() {
    if (!voidTarget) return;
    if (voidReason.trim().length < 5) {
      toast.error("Please enter a void reason (min 5 characters)");
      return;
    }
    setVoiding(true);
    try {
      await voidCommissionPayment({
        paymentId: voidTarget.id,
        reason: voidReason.trim(),
      });
      toast.success("Commission payout voided");
      setVoidTarget(null);
      setVoidReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to void payout");
    } finally {
      setVoiding(false);
    }
  }

  return (
    <>
      <Panel
        title="Middleman Commission"
        hint="Internal company record only — never shown on client documents or receipts"
        actions={
          <div className="flex items-center gap-2">
            <Pill tone={badge.tone}>{badge.label}</Pill>
            {canPayMore && (
              <Button
                variant="secondary"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  setPayoutAmount(formatDecimal(pendingPaisa));
                  setPayoutOpen(true);
                }}
              >
                <Plus weight="light" className="size-3.5" />
                Record Payout
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          <DefinitionList>
            <DefinitionRow label="Middleman Name" value={commission.brokerName} />
            <DefinitionRow label="CNIC" value={commission.brokerCnic} />
            <DefinitionRow label="Phone Number" value={commission.brokerPhone} />
            <DefinitionRow
              label="Agreed Commission"
              value={
                <span className="font-semibold text-ink tabular-nums">
                  {formatPkr(commission.commissionAmount)}{" "}
                  {commission.commissionType === "PERCENT" && (
                    <span className="text-[12px] font-normal text-ink-muted">
                      ({commission.commissionInputValue}% of net price)
                    </span>
                  )}
                </span>
              }
            />
            <DefinitionRow
              label="Paid to Date"
              value={
                <span className="font-semibold text-available tabular-nums">
                  {formatPkr(commission.paidAmount)}
                </span>
              }
            />
            <DefinitionRow
              label="Pending Payable"
              value={
                <span className="font-semibold text-ink tabular-nums">
                  {formatPkr(commission.pendingAmount)}
                </span>
              }
            />
            {parseDecimal(commission.recoveredAmount || "0") > 0n && (
              <DefinitionRow
                label="Recovered (Buyback / Return)"
                value={
                  <span className="font-semibold text-bad tabular-nums">
                    {formatPkr(commission.recoveredAmount)}
                  </span>
                }
              />
            )}
            {commission.notes && <DefinitionRow label="Notes" value={commission.notes} />}
          </DefinitionList>

          {commission.payments.length > 0 && (
            <div className="overflow-hidden rounded-[8px] border border-line">
              <div className="border-b border-line bg-subtle/40 px-3 py-2 text-[11.5px] font-semibold text-ink-muted uppercase">
                Commission Payouts ({commission.payments.length})
              </div>
              <div className="divide-y divide-line text-[12.5px]">
                {commission.payments.map((p) => (
                  <div
                    key={p.id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 ${
                      p.isVoided ? "bg-subtle/30 line-through opacity-60" : ""
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink tabular-nums">
                          {formatPkr(p.amount)}
                        </span>
                        <span className="text-ink-muted">· {p.method}</span>
                        {p.receiptNo && (
                          <span className="text-ink-muted">· Ref #{p.receiptNo}</span>
                        )}
                        {p.chequeNo && (
                          <span className="text-ink-muted">· Cheque #{p.chequeNo}</span>
                        )}
                        {p.bank && <span className="text-ink-muted">· {p.bank}</span>}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {new Date(p.paidAt).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                        {p.paidByName ? ` · By ${p.paidByName}` : ""}
                        {p.isVoided && p.voidedReason
                          ? ` · Voided: ${p.voidedReason}`
                          : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {p.proofPath && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="h-7 gap-1 px-2 text-[11.5px]"
                          onClick={() => void handleViewProof(p.proofPath!)}
                        >
                          <Eye weight="light" className="size-3.5" />
                          Proof
                        </Button>
                      )}
                      {isAdmin && !p.isVoided && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-bad hover:bg-bad-soft/50"
                          onClick={() => setVoidTarget(p)}
                        >
                          <Trash weight="light" className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Record Commission Payout Dialog */}
      <Dialog open={payoutOpen} onOpenChange={setPayoutOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Record Commission Payout</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-[13px]">
            <div className="rounded-[8px] bg-subtle/50 p-3">
              <span className="block text-[11px] text-ink-muted uppercase">
                Pending Balance to {commission.brokerName}
              </span>
              <span className="text-[16px] font-bold text-ink tabular-nums">
                {formatPkr(commission.pendingAmount)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1 block text-[12px]">Amount (PKR) *</Label>
                <MoneyInput
                  value={payoutAmount}
                  onValueChange={setPayoutAmount}
                  placeholder="e.g. 5,00,000"
                />
              </div>
              <div>
                <Label className="mb-1 block text-[12px]">Payment Date</Label>
                <DatePicker value={paidAt} onChange={setPaidAt} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1 block text-[12px]">Payment Method</Label>
                <Select
                  value={method}
                  onValueChange={(v) => setMethod(v as PaymentMethod)}
                >
                  <SelectTrigger className="h-10">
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
                <Label className="mb-1 block text-[12px]">
                  Receipt / Transaction Ref (Optional)
                </Label>
                <Input
                  value={receiptNo}
                  onChange={(e) => setReceiptNo(e.target.value)}
                  placeholder="e.g. TXN-123456"
                  className="h-10"
                />
              </div>
            </div>

            {method !== "CASH" && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label className="mb-1 block text-[12px]">
                    Cheque / Instrument No (Optional)
                  </Label>
                  <Input
                    value={chequeNo}
                    onChange={(e) => setChequeNo(e.target.value)}
                    placeholder="e.g. CHQ-9988"
                    className="h-10"
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-[12px]">Bank Name (Optional)</Label>
                  <Input
                    value={bank}
                    onChange={(e) => setBank(e.target.value)}
                    placeholder="e.g. Meezan Bank"
                    className="h-10"
                  />
                </div>
              </div>
            )}

            <div>
              <Label className="mb-1 block text-[12px]">Notes (Optional)</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional payout note"
                className="h-10"
              />
            </div>

            <PaymentProofUpload
              value={proof}
              onChange={setProof}
              label="Proof of Commission Payment (optional)"
            />
          </div>

          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setPayoutOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button variant="primary" onClick={handleRecordPayout} disabled={submitting}>
              {submitting ? "Saving..." : "Save Payout"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Void Commission Payout Dialog */}
      <Dialog open={Boolean(voidTarget)} onOpenChange={(o) => !o && setVoidTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Void Commission Payout</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-[13px]">
            <p className="text-ink-muted">
              Voiding this payout of{" "}
              <strong className="text-ink">
                {voidTarget ? formatPkr(voidTarget.amount) : ""}
              </strong>{" "}
              will restore the pending commission balance.
            </p>
            <div>
              <Label className="mb-1 block text-[12px]">
                Reason <span className="text-bad">* (min 5 chars)</span>
              </Label>
              <Input
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Reason for voiding payout"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setVoidTarget(null)}
              disabled={voiding}
            >
              Cancel
            </Button>
            <Button
              variant="dangerSolid"
              onClick={handleVoidPayout}
              disabled={voiding || voidReason.trim().length < 5}
            >
              {voiding ? "Voiding..." : "Confirm Void"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
