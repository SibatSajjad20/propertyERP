"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ArrowSquareOut, DownloadSimple, Printer } from "@phosphor-icons/react";
import { toast } from "sonner";
import type { UserRole } from "@/db/schema/enums";
import { BreadcrumbSet } from "@/components/app-shell/breadcrumb-set";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/ui/panel";
import { Pill } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { can } from "@/lib/permissions";
import { formatPkr } from "@/lib/money";
import {
  approveTransfer,
  cancelTransfer,
  completeSignedTransferUpload,
  completeTransfer,
  getTransferProofSignedUrl,
  rejectTransfer,
} from "../actions";
import type { TransferDetail } from "../queries";
import { TransferProofUpload } from "./transfer-proof-upload";
import {
  BiometricVerifyGate,
  type BiometricGateState,
} from "@/features/biometrics/components/biometric-verify-gate";

export function TransferDetailScreen({
  data,
  role,
}: {
  data: TransferDetail;
  role: UserRole;
}) {
  const router = useRouter();
  const { transfer, assignors, fromClient, toClient, openInvoiceCount } = data;
  const isAdmin = can(role, "transfers.approve");
  const netPricePkr = transfer.frozenNetPricePkr ?? data.previewNetPricePkr;
  const paidTotalPkr = transfer.frozenPaidTotalPkr ?? data.previewPaidTotalPkr;
  const balancePkr = transfer.frozenBalancePkr ?? data.previewBalancePkr;
  const [agreementDate, setAgreementDate] = React.useState(
    (transfer.agreementDate ?? new Date()).toISOString().slice(0, 10),
  );
  const [witness1Name, setWitness1Name] = React.useState(transfer.witness1Name ?? "");
  const [witness2Name, setWitness2Name] = React.useState(transfer.witness2Name ?? "");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const assignorClientIds = React.useMemo(() => {
    if (assignors.length === 0) return [fromClient.id];
    return assignors.map((a) => a.clientId);
  }, [assignors, fromClient.id]);
  const assignorsHaveAttorney =
    assignors.length > 0 ? assignors.every((a) => a.hasAttorney) : false;

  const [approveBioGate, setApproveBioGate] = React.useState<BiometricGateState>({
    ready: false,
    requiresVerification: true,
    biometricVerificationId: null,
    biometricOverrideReason: null,
  });
  const [completeBioGate, setCompleteBioGate] = React.useState<BiometricGateState>({
    ready: false,
    requiresVerification: true,
    biometricVerificationId: null,
    biometricOverrideReason: null,
  });

  const pdfHref = `/api/documents/transfer/${transfer.id}/pdf`;

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      toast.success(label);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <BreadcrumbSet parent={["Sales", "Transfers"]} current={transfer.transferNo} />
      <PageHeader
        title={transfer.transferNo}
        description={`${transfer.unitCodeSnapshot} · ${transfer.floorNameSnapshot}`}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Pill>{transfer.status.replaceAll("_", " ")}</Pill>
        {transfer.agreementNo && <Pill>{transfer.agreementNo}</Pill>}
        {transfer.status === "APPROVED" ||
        transfer.status === "SIGNED_UPLOADED" ||
        transfer.status === "COMPLETED" ? (
          <>
            <Button size="sm" variant="secondary" asChild>
              <a href={`${pdfHref}?download=1`}>
                <DownloadSimple className="size-4" weight="light" />
                Download
              </a>
            </Button>
            <Button size="sm" variant="secondary" asChild>
              <a href={pdfHref} target="_blank" rel="noopener noreferrer">
                <Printer className="size-4" weight="light" />
                Print
              </a>
            </Button>
          </>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <h2 className="mb-3 text-[14px] font-semibold text-ink">Current owners</h2>
          <div className="space-y-3 text-[13px]">
            {assignors.map((assignor) => (
              <div key={assignor.id} className="rounded-[10px] border border-border p-3">
                <p className="font-medium">
                  {assignor.fullName} {assignor.relationPrefix} {assignor.relationName}
                </p>
                <p className="text-ink-muted">
                  CNIC {assignor.cnic} · {assignor.address}
                </p>
                {assignor.hasAttorney && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
                    <span>
                      Attorney: {assignor.attorneyName} · CNIC {assignor.attorneyCnic}
                    </span>
                    <TransferDocLink path={assignor.attorneyProofPath} label="View POA" />
                  </div>
                )}
              </div>
            ))}
            <p className="text-[12px] text-ink-muted">
              Started from{" "}
              <Link href={`/clients/${fromClient.id}` as Route} className="text-primary">
                {fromClient.fullName}
              </Link>
            </p>
          </div>
        </Panel>
        <Panel>
          <h2 className="mb-3 text-[14px] font-semibold text-ink">New buyer</h2>
          <p className="text-[13px] font-medium">
            {transfer.toFullName} {transfer.toRelationPrefix} {transfer.toRelationName}
          </p>
          <p className="text-[13px] text-ink-muted">
            CNIC {transfer.toCnic} · {transfer.toAddress}
          </p>
          {transfer.toHasAttorney && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
              <span>
                Attorney: {transfer.toAttorneyName} · CNIC {transfer.toAttorneyCnic}
              </span>
              <TransferDocLink path={transfer.toAttorneyProofPath} label="View POA" />
            </div>
          )}
          <p className="mt-2 text-[12px] text-ink-muted">
            Client record{" "}
            <Link href={`/clients/${toClient.id}` as Route} className="text-primary">
              {toClient.fullName}
            </Link>
          </p>
        </Panel>
      </div>

      <Panel>
        <h2 className="mb-3 text-[14px] font-semibold text-ink">Money snapshot</h2>
        <div className="grid gap-3 text-[13px] sm:grid-cols-4">
          <div>
            <p className="text-[12px] text-ink-muted">Net price</p>
            <p className="font-medium tabular-nums">{formatPkr(netPricePkr)}</p>
          </div>
          <div>
            <p className="text-[12px] text-ink-muted">Already paid</p>
            <p className="font-medium tabular-nums">{formatPkr(paidTotalPkr)}</p>
          </div>
          <div>
            <p className="text-[12px] text-ink-muted">Remaining</p>
            <p className="font-medium tabular-nums">{formatPkr(balancePkr)}</p>
          </div>
          <div>
            <p className="text-[12px] text-ink-muted">Transfer fee</p>
            <p className="font-medium tabular-nums">{formatPkr(transfer.feeAmountPkr)}</p>
            {transfer.feeReceiptNo && (
              <p className="text-[12px] text-ink-muted">{transfer.feeReceiptNo}</p>
            )}
            <TransferDocLink path={transfer.feeProofPath} label="View proof" />
          </div>
        </div>
        {openInvoiceCount > 0 && (
          <p className="text-danger mt-3 text-[13px]">
            {openInvoiceCount} open invoice{openInvoiceCount === 1 ? "" : "s"} must be
            paid or cancelled before approval.
          </p>
        )}
      </Panel>

      {isAdmin && transfer.status === "PENDING_APPROVAL" && (
        <Panel>
          <h2 className="mb-3 text-[14px] font-semibold text-ink">Admin review</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Agreement date</Label>
              <DatePicker value={agreementDate} onChange={setAgreementDate} />
            </div>
            <div className="space-y-1.5">
              <Label>Witness 1</Label>
              <Input
                value={witness1Name}
                onChange={(e) => setWitness1Name(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Witness 2</Label>
              <Input
                value={witness2Name}
                onChange={(e) => setWitness2Name(e.target.value)}
              />
            </div>
          </div>
          <div className="mt-4 space-y-1.5">
            <Label>Reject / notes</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="mt-4">
            {assignorsHaveAttorney ? (
              <p className="mb-2 text-[12px] text-ink-muted">
                Assignors are marked as acting through Power of Attorney. Live fingerprint
                is still required unless an Admin records a written override.
              </p>
            ) : null}
            <BiometricVerifyGate
              clientIds={assignorClientIds}
              purpose="TRANSFER_APPROVAL"
              entityType="unit_transfer"
              entityId={transfer.id}
              role={role}
              requireEvenIfUnenrolled
              resetKey={transfer.status}
              onChange={setApproveBioGate}
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              disabled={busy || !approveBioGate.ready}
              onClick={() =>
                void run("Transfer approved. Print the agreement next.", () =>
                  approveTransfer({
                    transferId: transfer.id,
                    agreementDate,
                    witness1Name,
                    witness2Name,
                    biometricVerificationId: approveBioGate.biometricVerificationId,
                    biometricOverrideReason: approveBioGate.biometricOverrideReason,
                  }),
                )
              }
            >
              Approve and generate agreement
            </Button>
            <Button
              variant="secondary"
              disabled={busy || reason.trim().length < 8}
              onClick={() =>
                void run("Transfer rejected.", () =>
                  rejectTransfer({ transferId: transfer.id, reason }),
                )
              }
            >
              Reject
            </Button>
          </div>
        </Panel>
      )}

      {(transfer.status === "APPROVED" || transfer.status === "SIGNED_UPLOADED") && (
        <Panel>
          <h2 className="mb-3 text-[14px] font-semibold text-ink">Signed agreement</h2>
          <p className="mb-3 text-[13px] text-ink-muted">
            Print the generated agreement, collect wet signatures, then upload the scan.
            Uploading does not move the unit until an admin confirms.
          </p>
          <TransferProofUpload
            kind="SIGNED_AGREEMENT"
            transferId={transfer.id}
            label="Signed transfer agreement"
            value={
              transfer.signedStoragePath
                ? {
                    storagePath: transfer.signedStoragePath,
                    mimeType: transfer.signedMimeType ?? "application/pdf",
                    fileName: transfer.signedFileName ?? undefined,
                  }
                : null
            }
            onChange={(value) => {
              if (!value) return;
              void run("Signed agreement uploaded.", () =>
                completeSignedTransferUpload({
                  transferId: transfer.id,
                  storagePath: value.storagePath,
                  mimeType: value.mimeType,
                  fileName: value.fileName ?? null,
                }),
              );
            }}
          />
          {isAdmin && transfer.status === "SIGNED_UPLOADED" && (
            <div className="mt-4 space-y-3">
              {transfer.toHasAttorney ? (
                <p className="text-[12px] text-ink-muted">
                  New buyer is marked as acting through Power of Attorney. Live
                  fingerprint is still required unless an Admin records a written
                  override.
                </p>
              ) : null}
              <BiometricVerifyGate
                clientIds={[transfer.toClientId]}
                purpose="TRANSFER_COMPLETION"
                entityType="unit_transfer"
                entityId={transfer.id}
                role={role}
                requireEvenIfUnenrolled
                resetKey={transfer.status}
                onChange={setCompleteBioGate}
              />
              <Button
                disabled={busy || !completeBioGate.ready}
                onClick={() =>
                  void run(
                    "Transfer completed. The unit now belongs to the new buyer.",
                    () =>
                      completeTransfer({
                        transferId: transfer.id,
                        biometricVerificationId: completeBioGate.biometricVerificationId,
                        biometricOverrideReason: completeBioGate.biometricOverrideReason,
                      }),
                  )
                }
              >
                Confirm signed agreement and complete transfer
              </Button>
            </div>
          )}
          {isAdmin && (
            <div className="mt-4 space-y-1.5">
              <Label>Cancel reason</Label>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button
                variant="secondary"
                disabled={busy || reason.trim().length < 8}
                onClick={() =>
                  void run("Transfer cancelled.", () =>
                    cancelTransfer({ transferId: transfer.id, reason }),
                  )
                }
              >
                Cancel transfer
              </Button>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

function TransferDocLink({
  path,
  label,
}: {
  path: string | null | undefined;
  label: string;
}) {
  const [busy, setBusy] = React.useState(false);
  if (!path) return null;
  return (
    <button
      type="button"
      disabled={busy}
      className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
      onClick={() => {
        setBusy(true);
        void getTransferProofSignedUrl(path)
          .then((res) => window.open(res.url, "_blank", "noopener,noreferrer"))
          .catch((err) => {
            toast.error(err instanceof Error ? err.message : "Could not open document");
          })
          .finally(() => setBusy(false));
      }}
    >
      <ArrowSquareOut className="size-3.5" weight="light" />
      {busy ? "Opening…" : label}
    </button>
  );
}
