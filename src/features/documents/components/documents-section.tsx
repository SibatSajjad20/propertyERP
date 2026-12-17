"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle,
  Fingerprint,
  ShieldCheck,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import type { DocumentType } from "@/db/schema/enums";
import type { UserRole } from "@/db/schema/enums";
import { Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  approveClientDocuments,
  enrollClientBiometric,
  getClientDocumentsBiometricStateAction,
  revokeClientBiometric,
} from "@/features/biometrics/actions";
import { BIOMETRIC_FINGER_LABELS } from "@/features/biometrics/constants";
import {
  BiometricVerifyGate,
  type BiometricGateState,
} from "@/features/biometrics/components/biometric-verify-gate";
import { FingerprintCaptureDialog } from "@/features/biometrics/components/fingerprint-capture-dialog";
import { can, type Action } from "@/lib/permissions";
import { getDocumentSignedUrls } from "../actions";
import {
  CLIENT_ALL_DOC_TYPES,
  CLIENT_REQUIRED_DOC_TYPES,
  KIN_ALL_DOC_TYPES,
  KIN_REQUIRED_DOC_TYPES,
} from "../constants";
import { flushPendingUploads } from "../upload-client";
import { DocumentUpload, type ExistingDocument } from "./document-upload";
import type { SignedDocumentUrls } from "../types";

export type DocumentListItem = {
  id: string;
  ownerType: "CLIENT" | "KIN";
  docType: DocumentType;
  mimeType: string;
  kinId?: string | null;
  clientId?: string | null;
};

export type DocumentParty = {
  clientId: string;
  kinId: string | null;
  buyerName: string;
  buyerCnic?: string | null;
  nomineeName?: string | null;
};

function belongsToClient(doc: DocumentListItem, clientId: string) {
  if (!doc.clientId) return true;
  return doc.clientId === clientId;
}

function PartyDocuments({
  party,
  index,
  count,
  documents,
  urlById,
  canReplace,
  role,
}: {
  party: DocumentParty;
  index: number;
  count: number;
  documents: DocumentListItem[];
  urlById: Map<string, SignedDocumentUrls>;
  canReplace: boolean;
  role: UserRole;
}) {
  const queryClient = useQueryClient();
  const [clientOverrides, setClientOverrides] = React.useState<
    Partial<Record<DocumentType, ExistingDocument | null>>
  >({});
  const [kinOverrides, setKinOverrides] = React.useState<
    Partial<Record<DocumentType, ExistingDocument | null>>
  >({});
  const [enrollOpen, setEnrollOpen] = React.useState(false);
  const [enrollOwnerType, setEnrollOwnerType] = React.useState<"CLIENT" | "KIN">(
    "CLIENT",
  );
  const [approveOpen, setApproveOpen] = React.useState(false);
  const [approveNotes, setApproveNotes] = React.useState("");
  const [approving, setApproving] = React.useState(false);
  const [revokeTargetId, setRevokeTargetId] = React.useState<string | null>(null);
  const [revokeReason, setRevokeReason] = React.useState("");
  const [revoking, setRevoking] = React.useState(false);
  const [gateState, setGateState] = React.useState<BiometricGateState>({
    ready: false,
    requiresVerification: true,
    biometricVerificationId: null,
    biometricOverrideReason: null,
  });

  const canEnrollBiometric = can(role, "biometrics.enroll");
  const canRevokeBiometric = can(role, "biometrics.revoke");
  const canApproveDocs = can(role, "documents.approve");

  const { data: bioState } = useQuery({
    queryKey: ["biometrics-doc-state", party.clientId, party.kinId ?? "none"],
    queryFn: () =>
      getClientDocumentsBiometricStateAction({
        clientIds: [party.clientId],
        primaryClientId: party.clientId,
        kinId: party.kinId,
      }),
    staleTime: 30_000,
  });

  const clientBiometrics = React.useMemo(
    () => (bioState?.biometrics ?? []).filter((b) => b.ownerType === "CLIENT"),
    [bioState],
  );
  const kinBiometrics = React.useMemo(
    () =>
      (bioState?.biometrics ?? []).filter(
        (b) => b.ownerType === "KIN" && (!party.kinId || b.kinId === party.kinId),
      ),
    [bioState, party.kinId],
  );
  const approvalState = bioState?.approval ?? null;

  function invalidateBioState() {
    void queryClient.invalidateQueries({
      queryKey: ["biometrics-doc-state", party.clientId],
    });
  }

  function getEffectiveDoc(
    ownerType: "CLIENT" | "KIN",
    docType: DocumentType,
  ): ExistingDocument | null {
    const overrides = ownerType === "CLIENT" ? clientOverrides : kinOverrides;
    if (docType in overrides) return overrides[docType] ?? null;
    const doc = documents.find(
      (item) =>
        belongsToClient(item, party.clientId) &&
        item.ownerType === ownerType &&
        item.docType === docType &&
        (ownerType === "CLIENT" ||
          !party.kinId ||
          item.kinId === party.kinId ||
          !item.kinId),
    );
    if (!doc) return null;
    const signed = urlById.get(doc.id);
    return {
      id: doc.id,
      mimeType: doc.mimeType,
      previewUrl: signed?.previewUrl ?? null,
      fullUrl: signed?.fullUrl ?? null,
    };
  }

  async function flushSlot(
    ownerType: "CLIENT" | "KIN",
    docType: DocumentType,
    doc: ExistingDocument,
  ) {
    if (!doc.pendingFile) return;
    try {
      const saved = await flushPendingUploads({
        pending: [
          {
            ownerType,
            docType,
            file: doc.pendingFile,
            thumbFile: doc.pendingThumb,
            biometric: doc.pendingBiometric,
          },
        ],
        clientId: party.clientId,
        kinId: party.kinId,
      });
      const row = saved.documents[0];
      if (!row) return;
      const slot = {
        id: row.id,
        mimeType: row.mimeType,
        previewUrl: doc.previewUrl ?? null,
        fullUrl: doc.fullUrl ?? null,
      };
      if (ownerType === "CLIENT") {
        setClientOverrides((prev) => ({ ...prev, [docType]: slot }));
      } else {
        setKinOverrides((prev) => ({ ...prev, [docType]: slot }));
      }
      if (doc.pendingBiometric) {
        toast.success(
          `Saved ${DOC_TYPE_LABELS_FALLBACK(docType)} & enrolled biometric (${BIOMETRIC_FINGER_LABELS[doc.pendingBiometric.fingerPosition]}).`,
        );
      }
      invalidateBioState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save document");
    }
  }

  async function handleApproveDocuments() {
    if (!gateState.ready) {
      toast.error("Complete biometric verification or Admin override first.");
      return;
    }
    setApproving(true);
    try {
      await approveClientDocuments({
        clientId: party.clientId,
        kinId: party.kinId,
        notes: approveNotes.trim() || null,
        biometricVerificationId: gateState.biometricVerificationId,
        biometricOverrideReason: gateState.biometricOverrideReason,
      });
      toast.success("Documents approved and snapshot locked.");
      setApproveOpen(false);
      setApproveNotes("");
      invalidateBioState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Document approval failed");
    } finally {
      setApproving(false);
    }
  }

  async function handleRevokeBiometric() {
    if (!revokeTargetId || revokeReason.trim().length < 8) {
      toast.error("Enter a revocation reason of at least 8 characters.");
      return;
    }
    setRevoking(true);
    try {
      await revokeClientBiometric({
        biometricId: revokeTargetId,
        reason: revokeReason.trim(),
      });
      toast.success("Biometric template revoked.");
      setRevokeTargetId(null);
      setRevokeReason("");
      invalidateBioState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke biometric");
    } finally {
      setRevoking(false);
    }
  }

  const buyerRole = count > 1 ? `Buyer ${index + 1}` : "Buyer";
  const requiredSlots = [
    ...CLIENT_REQUIRED_DOC_TYPES.map((docType) => getEffectiveDoc("CLIENT", docType)),
    ...KIN_REQUIRED_DOC_TYPES.map((docType) => getEffectiveDoc("KIN", docType)),
  ];
  const missingRequired = requiredSlots.filter((slot) => !slot).length;

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-subtle/40 px-5 py-4">
        <div>
          <p className="text-[11px] font-medium tracking-wide text-ink-muted uppercase">
            {buyerRole}
            {count > 1 ? ` of ${count}` : ""}
          </p>
          <h3 className="mt-0.5 text-[15px] font-semibold text-ink">{party.buyerName}</h3>
          {party.buyerCnic ? (
            <p className="mt-0.5 text-[12px] text-ink-muted tabular-nums">
              {party.buyerCnic}
            </p>
          ) : null}
        </div>
        <p
          className={
            missingRequired > 0
              ? "text-[12px] font-medium text-bad"
              : "text-[12px] font-medium text-available"
          }
        >
          {missingRequired > 0
            ? `${missingRequired} required file${missingRequired === 1 ? "" : "s"} missing`
            : "Required files on file"}
        </p>
      </header>

      <div className="space-y-6 p-5">
        {/* Biometric Enrollment & Document Approval Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-line bg-subtle/30 p-3.5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                <Fingerprint weight="light" className="size-4 text-primary" />
                Biometrics &amp; Approval
              </span>
              {approvalState?.status === "APPROVED" ? (
                <Pill tone="available">
                  <CheckCircle weight="fill" className="mr-1 size-3" />
                  Documents Approved (
                  {approvalState.approvalMethod === "ADMIN_OVERRIDE"
                    ? "Admin Override"
                    : "Biometric"}
                  )
                </Pill>
              ) : approvalState?.status === "STALE" ? (
                <Pill tone="accent">
                  <WarningCircle weight="fill" className="mr-1 size-3" />
                  Re-approval Needed (Files Changed)
                </Pill>
              ) : (
                <Pill tone="neutral">Pending Document Approval</Pill>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-muted">
              {clientBiometrics.length === 0 && kinBiometrics.length === 0 ? (
                <span>
                  No fingerprint template enrolled yet. Scan thumbprint below or click
                  Enroll Finger.
                </span>
              ) : (
                <>
                  {clientBiometrics.map((bio) => (
                    <span
                      key={bio.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-medium text-ink"
                    >
                      <Fingerprint weight="light" className="size-3 text-available" />
                      Buyer {BIOMETRIC_FINGER_LABELS[bio.fingerPosition]} · Q
                      {bio.qualityScore} · NFIQ {bio.nfiq}
                      {canRevokeBiometric ? (
                        <button
                          type="button"
                          title="Revoke biometric template"
                          onClick={() => setRevokeTargetId(bio.id)}
                          className="ml-0.5 text-ink-muted hover:text-bad"
                        >
                          <Trash weight="light" className="size-3" />
                        </button>
                      ) : null}
                    </span>
                  ))}
                  {kinBiometrics.map((bio) => (
                    <span
                      key={bio.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-medium text-ink"
                    >
                      <Fingerprint weight="light" className="size-3 text-available" />
                      Nominee {BIOMETRIC_FINGER_LABELS[bio.fingerPosition]} · Q
                      {bio.qualityScore} · NFIQ {bio.nfiq}
                      {canRevokeBiometric ? (
                        <button
                          type="button"
                          title="Revoke nominee biometric template"
                          onClick={() => setRevokeTargetId(bio.id)}
                          className="ml-0.5 text-ink-muted hover:text-bad"
                        >
                          <Trash weight="light" className="size-3" />
                        </button>
                      ) : null}
                    </span>
                  ))}
                </>
              )}
            </div>
            {approvalState?.approvedAt ? (
              <p className="text-[11px] text-ink-muted">
                Last approved on{" "}
                {new Date(approvalState.approvedAt).toLocaleDateString("en-GB", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
                {approvalState.approvedByName
                  ? ` by ${approvalState.approvedByName}`
                  : ""}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEnrollBiometric ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEnrollOwnerType("CLIENT");
                    setEnrollOpen(true);
                  }}
                >
                  <Fingerprint weight="light" className="size-4" />
                  {clientBiometrics.length > 0
                    ? "Enroll Another Finger"
                    : "Enroll Finger"}
                </Button>
                {party.kinId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEnrollOwnerType("KIN");
                      setEnrollOpen(true);
                    }}
                  >
                    <Fingerprint weight="light" className="size-4" />
                    {kinBiometrics.length > 0
                      ? "Enroll Nominee Finger"
                      : "Enroll Nominee"}
                  </Button>
                ) : null}
              </>
            ) : null}
            {canApproveDocs ? (
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={missingRequired > 0}
                onClick={() => setApproveOpen(true)}
              >
                <ShieldCheck weight="light" className="size-4" />
                {approvalState?.status === "APPROVED"
                  ? "Re-verify Approval"
                  : "Approve Documents"}
              </Button>
            ) : null}
          </div>
        </div>

        <DocumentGroup
          title="Buyer documents"
          hint="Passport photo and both CNIC sides are required. Live photo and thumb impression are optional."
        >
          {CLIENT_ALL_DOC_TYPES.map((docType) => (
            <DocumentUpload
              key={`${party.clientId}-c-${docType}`}
              ownerType="CLIENT"
              docType={docType}
              clientId={party.clientId}
              bareLabel
              readOnly={!canReplace}
              existing={getEffectiveDoc("CLIENT", docType)}
              onUploaded={(doc) => {
                setClientOverrides((prev) => ({ ...prev, [docType]: doc }));
                void flushSlot("CLIENT", docType, doc);
              }}
              onCleared={() =>
                setClientOverrides((prev) => ({ ...prev, [docType]: null }))
              }
            />
          ))}
        </DocumentGroup>

        <DocumentGroup
          title={
            party.nomineeName ? `Nominee · ${party.nomineeName}` : "Nominee / next of kin"
          }
          hint="Separate from the buyer. Passport photo and both CNIC sides are required."
          divided
        >
          {KIN_ALL_DOC_TYPES.map((docType) => (
            <DocumentUpload
              key={`${party.clientId}-k-${docType}`}
              ownerType="KIN"
              docType={docType}
              clientId={party.clientId}
              kinId={party.kinId}
              bareLabel
              readOnly={!canReplace}
              existing={getEffectiveDoc("KIN", docType)}
              onUploaded={(doc) => {
                setKinOverrides((prev) => ({ ...prev, [docType]: doc }));
                void flushSlot("KIN", docType, doc);
              }}
              onCleared={() => setKinOverrides((prev) => ({ ...prev, [docType]: null }))}
            />
          ))}
        </DocumentGroup>
      </div>

      <FingerprintCaptureDialog
        open={enrollOpen}
        onOpenChange={setEnrollOpen}
        title={
          enrollOwnerType === "KIN"
            ? `Enroll Nominee Biometric · ${party.nomineeName ?? "Nominee"}`
            : `Enroll Biometric · ${party.buyerName}`
        }
        onCaptured={async (output) => {
          const isKin = enrollOwnerType === "KIN";
          const imageDocType = isKin ? "KIN_THUMB_IMPRESSION" : "THUMB_IMPRESSION";
          const existingThumb = getEffectiveDoc(isKin ? "KIN" : "CLIENT", imageDocType);
          let docId =
            existingThumb?.id && !existingThumb.id.startsWith("pending:")
              ? existingThumb.id
              : null;
          if (output.biometric.fingerPosition === "RIGHT_THUMB") {
            const saved = await flushPendingUploads({
              pending: [
                {
                  ownerType: isKin ? "KIN" : "CLIENT",
                  docType: imageDocType,
                  file: output.file,
                },
              ],
              clientId: party.clientId,
              kinId: party.kinId,
            });
            const row = saved.documents[0];
            if (row) {
              docId = row.id;
              const slot = {
                id: row.id,
                mimeType: row.mimeType,
                previewUrl: output.previewDataUrl,
                fullUrl: output.previewDataUrl,
              };
              if (isKin) {
                setKinOverrides((prev) => ({ ...prev, KIN_THUMB_IMPRESSION: slot }));
              } else {
                setClientOverrides((prev) => ({ ...prev, THUMB_IMPRESSION: slot }));
              }
            }
          }
          await enrollClientBiometric({
            ownerType: isKin ? "KIN" : "CLIENT",
            clientId: party.clientId,
            kinId: isKin ? party.kinId : null,
            fingerPosition: output.biometric.fingerPosition,
            templateFormat: "ISO_19794_2",
            templateBase64: output.biometric.templateBase64,
            qualityScore: output.biometric.qualityScore,
            nfiq: output.biometric.nfiq,
            imageWidth: output.biometric.imageWidth,
            imageHeight: output.biometric.imageHeight,
            deviceSerial: output.biometric.deviceSerial,
            documentId: docId,
          });
          toast.success(
            `${BIOMETRIC_FINGER_LABELS[output.biometric.fingerPosition]} enrolled for ${
              isKin ? (party.nomineeName ?? "nominee") : party.buyerName
            }.`,
          );
          invalidateBioState();
        }}
      />

      <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
        <DialogContent className="max-w-lg rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck weight="light" className="size-5 text-primary" />
              Approve Client Documents
            </DialogTitle>
            <DialogDescription>
              Lock and approve all uploaded identity documents for{" "}
              <strong className="text-ink">{party.buyerName}</strong> via live fingerprint
              verification.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <BiometricVerifyGate
              clientIds={[party.clientId]}
              purpose="DOCUMENT_APPROVAL"
              entityType="client_document"
              entityId={party.clientId}
              role={role}
              requireEvenIfUnenrolled
              resetKey={approveOpen}
              onChange={setGateState}
            />
            <div>
              <Label className="mb-1 block text-[12px]">Approval Notes (optional)</Label>
              <Textarea
                rows={2}
                value={approveNotes}
                onChange={(e) => setApproveNotes(e.target.value)}
                placeholder="e.g. Verified original CNIC & live thumbprint at sales counter"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setApproveOpen(false)}
              disabled={approving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => void handleApproveDocuments()}
              disabled={approving || !gateState.ready}
            >
              {approving ? "Approving…" : "Confirm Document Approval"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(revokeTargetId)}
        onOpenChange={(open) => {
          if (!open) {
            setRevokeTargetId(null);
            setRevokeReason("");
          }
        }}
      >
        <DialogContent className="max-w-md rounded-[16px]">
          <DialogHeader>
            <DialogTitle>Revoke Biometric Template</DialogTitle>
            <DialogDescription>
              Revoking removes this active template from future verifications while
              keeping the audit history intact.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <Label className="block text-[12px]">
              Revocation Reason <span className="text-bad">* (min 8 chars)</span>
            </Label>
            <Textarea
              rows={2}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="e.g. Poor initial scan quality; re-enrolling client thumbprint"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRevokeTargetId(null)}
              disabled={revoking}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="dangerSolid"
              onClick={() => void handleRevokeBiometric()}
              disabled={revoking || revokeReason.trim().length < 8}
            >
              {revoking ? "Revoking…" : "Revoke Template"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function DOC_TYPE_LABELS_FALLBACK(docType: DocumentType) {
  return docType === "KIN_THUMB_IMPRESSION"
    ? "Nominee thumb impression"
    : "Thumb impression";
}

function DocumentGroup({
  title,
  hint,
  divided,
  children,
}: {
  title: string;
  hint: string;
  divided?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={divided ? "border-t border-line pt-6" : undefined}>
      <h4 className="text-[13px] font-semibold text-ink">{title}</h4>
      <p className="mt-0.5 mb-3 text-[12px] text-ink-muted">{hint}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {children}
      </div>
    </div>
  );
}

export function DocumentsSection({
  clientId,
  kinId,
  documents,
  initialUrls,
  urlKey,
  role,
  replacePermission,
  parties,
  buyerName,
  nomineeName,
}: {
  clientId: string;
  kinId: string | null;
  documents: DocumentListItem[];
  initialUrls?: SignedDocumentUrls[];
  urlKey: string;
  role: UserRole;
  replacePermission: Action;
  parties?: DocumentParty[];
  buyerName?: string;
  nomineeName?: string | null;
  ensureOwner?: () => Promise<{ clientId: string; kinId: string | null }>;
}) {
  const canReplace = can(role, replacePermission);
  const people =
    parties && parties.length > 0
      ? parties
      : [
          {
            clientId,
            kinId,
            buyerName: buyerName || "Client",
            nomineeName: nomineeName ?? null,
          },
        ];
  const ids = documents.map((doc) => doc.id);
  const { data: urls = [] } = useQuery({
    queryKey: ["doc-urls", urlKey],
    queryFn: () => getDocumentSignedUrls({ documentIds: ids }),
    initialData: initialUrls && initialUrls.length > 0 ? initialUrls : undefined,
    staleTime: 4 * 60 * 1000,
    enabled: ids.length > 0,
  });
  const urlById = React.useMemo(() => new Map(urls.map((row) => [row.id, row])), [urls]);

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-muted">
        {people.length > 1
          ? "This is a joint booking. Each buyer has their own documents, and each nominee is listed under that buyer. A file already on file stays on its card, with Replace on the same card."
          : "Files already on file stay on the same card, with Replace beside the preview."}
      </p>
      {people.map((party, index) => (
        <PartyDocuments
          key={party.clientId}
          party={party}
          index={index}
          count={people.length}
          documents={documents}
          urlById={urlById}
          canReplace={canReplace}
          role={role}
        />
      ))}
    </div>
  );
}
