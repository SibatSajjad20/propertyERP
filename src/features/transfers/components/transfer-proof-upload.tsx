"use client";

import * as React from "react";
import { FileText, SpinnerGap, Trash, UploadSimple } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { createTransferProofUploadUrl } from "../actions";

export type TransferProofValue = {
  storagePath: string;
  mimeType: string;
  fileName?: string;
};

export function TransferProofUpload({
  value,
  onChange,
  label,
  kind = "POA",
  transferId,
  disabled,
}: {
  value: TransferProofValue | null;
  onChange: (value: TransferProofValue | null) => void;
  label: string;
  kind?: "POA" | "SIGNED_AGREEMENT";
  transferId?: string;
  disabled?: boolean;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "pdf").slice(0, 8);
      const signed = await createTransferProofUploadUrl({
        mimeType: file.type as
          "image/jpeg" | "image/png" | "image/webp" | "application/pdf",
        kind,
        transferId,
        fileExt: ext,
        sizeBytes: file.size,
      });
      const putRes = await fetch(signed.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": signed.mimeType },
        body: file,
      });
      if (!putRes.ok) throw new Error("Upload failed. Please try again.");
      onChange({
        storagePath: signed.storagePath,
        mimeType: signed.mimeType,
        fileName: file.name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload file");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[12px] font-medium text-ink">{label}</label>
        {value && !disabled && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-danger inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
          >
            <Trash className="size-3" weight="light" />
            Remove
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        disabled={disabled || uploading}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleFile(file);
        }}
      />
      {value ? (
        <div className="flex items-center justify-between gap-3 rounded-[10px] border border-line bg-surface px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="size-4 text-ink-muted" weight="light" />
            <p className="truncate text-[12px] font-medium text-ink">
              {value.fileName || "File attached"}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            Replace
          </Button>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-[10px] border border-dashed border-line-strong px-3 py-2.5 text-left",
            (disabled || uploading) && "cursor-not-allowed opacity-60",
          )}
        >
          {uploading ? (
            <SpinnerGap className="size-4 animate-spin text-primary" weight="light" />
          ) : (
            <UploadSimple className="size-4 text-ink-muted" weight="light" />
          )}
          <span className="text-[12px] text-ink-muted">
            {uploading ? "Uploading…" : "JPG, PNG, WebP or PDF (max 5 MB)"}
          </span>
        </button>
      )}
      {error && <p className="text-danger text-[11px]">{error}</p>}
    </div>
  );
}
