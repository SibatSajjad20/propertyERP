"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FilePdf, FileText, UploadSimple, X } from "@phosphor-icons/react";
import { toast } from "sonner";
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
import { cn } from "@/lib/cn";
import {
  SIGNED_AGREEMENT_ACCEPT,
  type SignedAgreementUploadTarget,
  uploadSignedAgreementFile,
  validateSignedAgreementFile,
} from "../upload-signed-agreement";

export interface UploadDialogAgreementOption {
  id: string;
  agreementNo: string;
  unitDisplay: string;
  clientName?: string;
  hasSignedCopy: boolean;
  signedFileName?: string | null;
}

export interface UploadDialogCandidateOption {
  kind: "BOOKING" | "SALE";
  id: string;
  refNo: string;
  unitDisplay: string;
  clientName?: string;
}

export interface UploadSignedAgreementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agreements: UploadDialogAgreementOption[];
  candidates?: UploadDialogCandidateOption[];
  initialAgreementId?: string | null;
  onUploaded?: (agreementId: string) => void;
}

function encodeTarget(target: SignedAgreementUploadTarget): string {
  if (target.kind === "AGREEMENT") return `AGREEMENT:${target.agreementId}`;
  if (target.kind === "BOOKING") return `BOOKING:${target.bookingId}`;
  return `SALE:${target.saleId}`;
}

function decodeTarget(value: string): SignedAgreementUploadTarget | null {
  const [kind, id] = value.split(":");
  if (!id) return null;
  if (kind === "AGREEMENT") return { kind: "AGREEMENT", agreementId: id };
  if (kind === "BOOKING") return { kind: "BOOKING", bookingId: id };
  if (kind === "SALE") return { kind: "SALE", saleId: id };
  return null;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadSignedAgreementDialog({
  open,
  onOpenChange,
  agreements,
  candidates = [],
  initialAgreementId,
  onUploaded,
}: UploadSignedAgreementDialogProps) {
  const router = useRouter();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const defaultSelection = React.useMemo(() => {
    if (initialAgreementId && agreements.some((a) => a.id === initialAgreementId)) {
      return encodeTarget({ kind: "AGREEMENT", agreementId: initialAgreementId });
    }
    const firstUnsigned = agreements.find((a) => !a.hasSignedCopy);
    if (firstUnsigned) {
      return encodeTarget({ kind: "AGREEMENT", agreementId: firstUnsigned.id });
    }
    if (agreements[0]) {
      return encodeTarget({ kind: "AGREEMENT", agreementId: agreements[0].id });
    }
    if (candidates[0]) {
      return candidates[0].kind === "BOOKING"
        ? encodeTarget({ kind: "BOOKING", bookingId: candidates[0].id })
        : encodeTarget({ kind: "SALE", saleId: candidates[0].id });
    }
    return "";
  }, [agreements, candidates, initialAgreementId]);

  const [selectedTarget, setSelectedTarget] = React.useState(defaultSelection);
  const [file, setFile] = React.useState<File | null>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [wasOpen, setWasOpen] = React.useState(open);

  if (open && !wasOpen) {
    setWasOpen(true);
    setSelectedTarget(defaultSelection);
    setFile(null);
    setDragOver(false);
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const selectedAgreement = React.useMemo(() => {
    const decoded = decodeTarget(selectedTarget);
    if (decoded?.kind !== "AGREEMENT") return null;
    return agreements.find((a) => a.id === decoded.agreementId) ?? null;
  }, [selectedTarget, agreements]);

  const hasAnyTarget = agreements.length > 0 || candidates.length > 0;

  function handleSelectFile(nextFile: File | null) {
    if (!nextFile) return;
    const err = validateSignedAgreementFile(nextFile);
    if (err) {
      toast.error(err);
      return;
    }
    setFile(nextFile);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const target = decodeTarget(selectedTarget);
    if (!target) {
      toast.error("Please select an agreement or unit record.");
      return;
    }
    if (!file) {
      toast.error("Please choose a scanned signed agreement file.");
      return;
    }

    setUploading(true);
    try {
      const result = await uploadSignedAgreementFile(target, file);
      toast.success("Signed agreement uploaded successfully.");
      onOpenChange(false);
      onUploaded?.(result.agreementId);
      router.refresh();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to upload signed agreement",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !uploading && onOpenChange(next)}>
      <DialogContent className="max-w-lg rounded-[12px]">
        <DialogHeader>
          <DialogTitle>Upload Scanned Signed Agreement</DialogTitle>
          <DialogDescription>
            Upload the wet-signed and stamped Sale &amp; Purchase Agreement copy (PDF,
            JPG, PNG, or WEBP — max 5 MB).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="signed-agreement-target" className="text-[12px]">
              Agreement / Unit Record
            </Label>
            {hasAnyTarget ? (
              <select
                id="signed-agreement-target"
                value={selectedTarget}
                onChange={(e) => setSelectedTarget(e.target.value)}
                disabled={uploading}
                className="h-9 w-full rounded-[8px] border border-line bg-surface px-3 text-[13px] text-ink outline-none focus:border-primary"
              >
                {agreements.length > 0 && (
                  <optgroup label="Existing Agreements">
                    {agreements.map((a) => (
                      <option key={a.id} value={`AGREEMENT:${a.id}`}>
                        {a.agreementNo} — {a.unitDisplay}
                        {a.clientName ? ` · ${a.clientName}` : ""}
                        {a.hasSignedCopy ? " (Replace signed copy)" : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {candidates.length > 0 && (
                  <optgroup label="Bookings &amp; Sales (Creates agreement automatically)">
                    {candidates.map((c) => (
                      <option key={`${c.kind}-${c.id}`} value={`${c.kind}:${c.id}`}>
                        {c.refNo} — {c.unitDisplay}
                        {c.clientName ? ` · ${c.clientName}` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            ) : (
              <p className="rounded-[8px] border border-line bg-subtle/40 px-3 py-2 text-[12px] text-ink-muted">
                No agreements or active bookings/sales are available to link this upload.
              </p>
            )}

            {selectedAgreement?.hasSignedCopy && (
              <p className="text-[11.5px] text-amber-700">
                Current signed copy on file:{" "}
                <span className="font-medium">
                  {selectedAgreement.signedFileName || "Signed Agreement"}
                </span>
                . Uploading a new file will replace it.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-[12px]">Scanned Signed File</Label>
            <input
              ref={fileInputRef}
              type="file"
              accept={SIGNED_AGREEMENT_ACCEPT}
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                handleSelectFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />

            {file ? (
              <div className="flex items-center justify-between gap-3 rounded-[10px] border border-primary/30 bg-primary-soft/30 px-3.5 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {file.type === "application/pdf" ? (
                    <FilePdf weight="light" className="size-6 shrink-0 text-primary" />
                  ) : (
                    <FileText weight="light" className="size-6 shrink-0 text-primary" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-ink">
                      {file.name}
                    </p>
                    <p className="text-[11.5px] text-ink-muted tabular-nums">
                      {formatFileSize(file.size)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  disabled={uploading}
                  aria-label="Remove selected file"
                  className="cursor-pointer rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink"
                >
                  <X weight="light" className="size-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploading || !hasAnyTarget}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleSelectFile(e.dataTransfer.files?.[0] ?? null);
                }}
                className={cn(
                  "flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed px-4 py-7 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  dragOver
                    ? "border-primary bg-primary-soft/40"
                    : "border-line bg-subtle/30 hover:border-primary/50 hover:bg-subtle/60",
                )}
              >
                <UploadSimple weight="light" className="size-6 text-primary" />
                <p className="text-[13px] font-medium text-ink">
                  Click to choose file or drag &amp; drop
                </p>
                <p className="text-[11.5px] text-ink-muted">
                  PDF, JPG, PNG, or WEBP up to 5 MB
                </p>
              </button>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => onOpenChange(false)}
              disabled={uploading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={uploading || !file || !selectedTarget || !hasAnyTarget}
            >
              <UploadSimple weight="light" className="size-4" />
              {uploading ? "Uploading…" : "Upload Signed Agreement"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
