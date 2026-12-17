"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { PaymentMethod, UserRole } from "@/db/schema/enums";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ClientForm } from "@/features/sales/components/client-form";
import { emptyClientDraft, emptyKinDraft } from "@/features/sales/buyer-draft";
import type { ClientInput, NextOfKinInput } from "@/features/sales/schema";
import {
  PaymentProofUpload,
  type PaymentProofValue,
} from "@/features/documents/components/payment-proof-upload";
import { can } from "@/lib/permissions";
import { formatPkr, parseDecimal } from "@/lib/money";
import { createTransferRequest } from "../actions";
import { DEFAULT_TRANSFER_FEE_PKR } from "../constants";
import type { TransferableUnit } from "../queries";
import { TransferProofUpload, type TransferProofValue } from "./transfer-proof-upload";

type AttorneyDraft = {
  name: string;
  relationPrefix: "S/O" | "D/O" | "W/O";
  relationName: string;
  cnic: string;
  address: string;
  proof: TransferProofValue | null;
};

function emptyAttorney(): AttorneyDraft {
  return {
    name: "",
    relationPrefix: "S/O",
    relationName: "",
    cnic: "",
    address: "",
    proof: null,
  };
}

export function TransferUnitDialog({
  open,
  onOpenChange,
  fromClientId,
  fromClientName,
  units,
  defaultFeePkr,
  role,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fromClientId: string;
  fromClientName: string;
  units: TransferableUnit[];
  defaultFeePkr: string;
  role: UserRole;
}) {
  const router = useRouter();
  const canWaive = can(role, "transfers.approve");
  const [step, setStep] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [unitId, setUnitId] = React.useState("");
  const selected = units.find((u) => u.unitId === unitId) ?? null;

  const [assignorPoa, setAssignorPoa] = React.useState<
    Record<string, { enabled: boolean; attorney: AttorneyDraft }>
  >({});
  const [buyer, setBuyer] = React.useState<ClientInput>(emptyClientDraft());
  const [buyerKin, setBuyerKin] = React.useState<NextOfKinInput>(emptyKinDraft());
  const [existingToClientId, setExistingToClientId] = React.useState<string | null>(null);
  const [toHasAttorney, setToHasAttorney] = React.useState(false);
  const [toAttorney, setToAttorney] = React.useState<AttorneyDraft>(emptyAttorney());
  const [feeAmountPkr, setFeeAmountPkr] = React.useState(
    defaultFeePkr || DEFAULT_TRANSFER_FEE_PKR,
  );
  const [feeWaiverReason, setFeeWaiverReason] = React.useState("");
  const [feeMethod, setFeeMethod] = React.useState<PaymentMethod>("CASH");
  const [feeChequeNo, setFeeChequeNo] = React.useState("");
  const [feeBank, setFeeBank] = React.useState("");
  const [feeProof, setFeeProof] = React.useState<PaymentProofValue | null>(null);

  const openResetKey = open
    ? `${defaultFeePkr}|${units.map((unit) => unit.unitId).join(",")}`
    : "closed";
  const [seenOpenKey, setSeenOpenKey] = React.useState(openResetKey);
  if (seenOpenKey !== openResetKey) {
    setSeenOpenKey(openResetKey);
    if (open) {
      setStep(0);
      setUnitId(units.length === 1 ? units[0]!.unitId : "");
      setAssignorPoa({});
      setBuyer(emptyClientDraft());
      setBuyerKin(emptyKinDraft());
      setExistingToClientId(null);
      setToHasAttorney(false);
      setToAttorney(emptyAttorney());
      setFeeAmountPkr(defaultFeePkr || DEFAULT_TRANSFER_FEE_PKR);
      setFeeWaiverReason("");
      setFeeMethod("CASH");
      setFeeChequeNo("");
      setFeeBank("");
      setFeeProof(null);
    }
  }

  let feePaisa = 0n;
  try {
    feePaisa = parseDecimal(feeAmountPkr || "0");
  } catch {
    feePaisa = 0n;
  }

  const steps = ["Unit", "Owners", "New buyer", "Fee"];

  async function handleSubmit() {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await createTransferRequest({
        fromClientId,
        unitId: selected.unitId,
        assignors: selected.parties.map((party) => {
          const poa = assignorPoa[party.clientId];
          return {
            clientId: party.clientId,
            hasAttorney: Boolean(poa?.enabled),
            attorney:
              poa?.enabled && poa.attorney.proof
                ? {
                    name: poa.attorney.name,
                    relationPrefix: poa.attorney.relationPrefix,
                    relationName: poa.attorney.relationName,
                    cnic: poa.attorney.cnic,
                    address: poa.attorney.address,
                    proofPath: poa.attorney.proof.storagePath,
                    proofMimeType: poa.attorney.proof.mimeType,
                    proofFileName: poa.attorney.proof.fileName ?? null,
                  }
                : null,
          };
        }),
        existingToClientId,
        newBuyer: existingToClientId ? null : buyer,
        newBuyerKin: existingToClientId ? null : buyerKin,
        toHasAttorney,
        toAttorney:
          toHasAttorney && toAttorney.proof
            ? {
                name: toAttorney.name,
                relationPrefix: toAttorney.relationPrefix,
                relationName: toAttorney.relationName,
                cnic: toAttorney.cnic,
                address: toAttorney.address,
                proofPath: toAttorney.proof.storagePath,
                proofMimeType: toAttorney.proof.mimeType,
                proofFileName: toAttorney.proof.fileName ?? null,
              }
            : null,
        feeAmountPkr,
        feeWaiverReason: feeWaiverReason || null,
        feeMethod,
        feeChequeNo: feeChequeNo || null,
        feeBank: feeBank || null,
        feeProofPath: feeProof?.storagePath ?? null,
        feeProofMimeType: feeProof?.mimeType ?? null,
      });
      toast.success(`Transfer ${result.transferNo} submitted for admin approval.`);
      onOpenChange(false);
      router.push(`/transfers/${result.id}` as never);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit transfer");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl rounded-[16px]">
        <DialogHeader>
          <DialogTitle>Transfer Unit</DialogTitle>
          <DialogDescription>
            Move booking rights from {fromClientName} to a new buyer. Admin approval,
            printed agreement, and a signed upload are required before the unit changes
            hands.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2 text-[12px] text-ink-muted">
          {steps.map((label, index) => (
            <span
              key={label}
              className={
                index === step
                  ? "font-medium text-primary"
                  : index < step
                    ? "text-ink"
                    : ""
              }
            >
              {index + 1}. {label}
            </span>
          ))}
        </div>

        {step === 0 && (
          <div className="space-y-2">
            {units.length === 0 ? (
              <p className="rounded-[10px] border border-border bg-subtle/40 px-3.5 py-3 text-[13px] text-ink-muted">
                This client has no booked or sold unit eligible for transfer.
              </p>
            ) : (
              units.map((unit) => (
                <button
                  key={unit.unitId}
                  type="button"
                  onClick={() => setUnitId(unit.unitId)}
                  className={`flex w-full items-center justify-between rounded-[10px] border px-3.5 py-2.5 text-left ${
                    unitId === unit.unitId
                      ? "border-primary bg-primary-soft"
                      : "border-border bg-surface"
                  }`}
                >
                  <div>
                    <p className="font-medium text-ink">
                      <span className="unit-code">{unit.unitCode}</span> ·{" "}
                      {unit.floorName}
                    </p>
                    <p className="text-[12px] text-ink-muted">
                      {unit.relationship}
                      {unit.openTransferNo ? ` · Open ${unit.openTransferNo}` : ""}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-[13px] font-semibold text-ink">
                      {formatPkr(unit.balance)}
                    </p>
                    <p className="text-[11px] text-ink-muted">Balance</p>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {step === 1 && selected && (
          <div className="space-y-4">
            {selected.parties.map((party) => {
              const poa = assignorPoa[party.clientId] ?? {
                enabled: false,
                attorney: emptyAttorney(),
              };
              return (
                <div
                  key={party.clientId}
                  className="space-y-3 rounded-[12px] border border-border p-4"
                >
                  <p className="text-[13px] font-medium text-ink">
                    {party.fullName} {party.relationPrefix} {party.relationName}
                  </p>
                  <p className="text-[12px] text-ink-muted">
                    CNIC {party.cnic} · {party.homeAddress}
                  </p>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`poa-${party.clientId}`}>
                      Owner is represented by power of attorney
                    </Label>
                    <Switch
                      id={`poa-${party.clientId}`}
                      checked={poa.enabled}
                      onCheckedChange={(checked) =>
                        setAssignorPoa((prev) => ({
                          ...prev,
                          [party.clientId]: { ...poa, enabled: checked },
                        }))
                      }
                    />
                  </div>
                  {poa.enabled && (
                    <AttorneyFields
                      value={poa.attorney}
                      onChange={(attorney) =>
                        setAssignorPoa((prev) => ({
                          ...prev,
                          [party.clientId]: { enabled: true, attorney },
                        }))
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <ClientForm
              client={buyer}
              nextOfKin={buyerKin}
              onChangeClient={(next) => {
                if (existingToClientId && next.cnic !== buyer.cnic) {
                  setExistingToClientId(null);
                }
                setBuyer(next);
              }}
              onChangeNextOfKin={setBuyerKin}
              onMatched={(match) => setExistingToClientId(match.clientId)}
              kinCnicRequired
            />
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="buyer-poa">
                New buyer is represented by power of attorney
              </Label>
              <Switch
                id="buyer-poa"
                checked={toHasAttorney}
                onCheckedChange={setToHasAttorney}
              />
            </div>
            {toHasAttorney && (
              <AttorneyFields value={toAttorney} onChange={setToAttorney} />
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Transfer fee</Label>
              <MoneyInput
                value={feeAmountPkr}
                onValueChange={setFeeAmountPkr}
                disabled={!canWaive}
              />
              <p className="text-[12px] text-ink-muted">
                Company default is {formatPkr(defaultFeePkr || DEFAULT_TRANSFER_FEE_PKR)}.
                This fee does not reduce the unit balance.
              </p>
            </div>
            {(!canWaive ||
              feePaisa !== parseDecimal(defaultFeePkr || DEFAULT_TRANSFER_FEE_PKR)) &&
              canWaive && (
                <div className="space-y-1.5">
                  <Label htmlFor="fee-reason">Reason for fee change</Label>
                  <Textarea
                    id="fee-reason"
                    value={feeWaiverReason}
                    onChange={(e) => setFeeWaiverReason(e.target.value)}
                  />
                </div>
              )}
            {feePaisa > 0n && (
              <>
                <div className="space-y-1.5">
                  <Label>Method</Label>
                  <Select
                    value={feeMethod}
                    onValueChange={(value) => setFeeMethod(value as PaymentMethod)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CASH">Cash</SelectItem>
                      <SelectItem value="CHEQUE">Cheque</SelectItem>
                      <SelectItem value="BANK_TRANSFER">Bank transfer</SelectItem>
                      <SelectItem value="PAY_ORDER">Pay order</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {feeMethod !== "CASH" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="fee-ref">Cheque / reference</Label>
                      <Input
                        id="fee-ref"
                        value={feeChequeNo}
                        onChange={(e) => setFeeChequeNo(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="fee-bank">Bank</Label>
                      <Input
                        id="fee-bank"
                        value={feeBank}
                        onChange={(e) => setFeeBank(e.target.value)}
                      />
                    </div>
                  </div>
                )}
                <PaymentProofUpload
                  value={feeProof}
                  onChange={setFeeProof}
                  label="Payment proof"
                  helperText="Required for a transfer fee above Rs 0"
                />
              </>
            )}
          </div>
        )}

        <DialogFooter>
          {step > 0 && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStep((s) => s - 1)}
            >
              Back
            </Button>
          )}
          {step < 3 ? (
            <Button
              type="button"
              disabled={
                (step === 0 && (!selected || Boolean(selected.openTransferId))) ||
                (step === 2 && !buyer.fullName && !existingToClientId)
              }
              onClick={() => setStep((s) => s + 1)}
            >
              Continue
            </Button>
          ) : (
            <Button
              type="button"
              disabled={busy || !selected}
              onClick={() => void handleSubmit()}
            >
              {busy ? "Submitting…" : "Submit for approval"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AttorneyFields({
  value,
  onChange,
}: {
  value: AttorneyDraft;
  onChange: (value: AttorneyDraft) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Attorney name</Label>
        <Input
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label>Relation</Label>
        <Select
          value={value.relationPrefix}
          onValueChange={(next) =>
            onChange({
              ...value,
              relationPrefix: next as AttorneyDraft["relationPrefix"],
            })
          }
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="S/O">S/O</SelectItem>
            <SelectItem value="D/O">D/O</SelectItem>
            <SelectItem value="W/O">W/O</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>Father / husband name</Label>
        <Input
          value={value.relationName}
          onChange={(e) => onChange({ ...value, relationName: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label>CNIC</Label>
        <Input
          value={value.cnic}
          onChange={(e) => onChange({ ...value, cnic: e.target.value })}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Address</Label>
        <Input
          value={value.address}
          onChange={(e) => onChange({ ...value, address: e.target.value })}
        />
      </div>
      <div className="sm:col-span-2">
        <TransferProofUpload
          label="Power of attorney scan"
          value={value.proof}
          onChange={(proof) => onChange({ ...value, proof })}
        />
      </div>
    </div>
  );
}
