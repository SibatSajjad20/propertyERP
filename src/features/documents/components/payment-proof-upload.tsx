"use client";

import * as React from "react";
import imageCompression from "browser-image-compression";
import {
  FileText,
  Image as ImageIcon,
  SpinnerGap,
  Trash,
  UploadSimple,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { MAX_DOCUMENT_BYTES } from "../constants";
import { createPaymentProofUploadUrl } from "../payment-proof-actions";

export interface PaymentProofValue {
  storagePath: string;
  mimeType: string;
  previewUrl?: string | null;
  fileName?: string;
}

export interface PaymentProofUploadProps {
  value: PaymentProofValue | null;
  onChange: (value: PaymentProofValue | null) => void;
  label?: string;
  helperText?: string;
  disabled?: boolean;
  className?: string;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

async function compressIfImage(file: File): Promise<File> {
  if (file.size > MAX_DOCUMENT_BYTES && !file.type.startsWith("image/")) {
    throw new Error("File must be 5 MB or smaller");
  }
  if (!file.type.startsWith("image/")) return file;
  const compressed = await imageCompression(file, {
    maxWidthOrHeight: 1600,
    initialQuality: 0.82,
    fileType: "image/jpeg",
    useWebWorker: true,
  });
  return new File([compressed], file.name.replace(/\.[^.]+$/, ".jpg"), {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
}

export function PaymentProofUpload({
  value,
  onChange,
  label = "Receipt / Cheque Image (optional)",
  helperText = "JPG, PNG, WebP or PDF (max 5 MB)",
  disabled = false,
  className,
}: PaymentProofUploadProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [dragOver, setDragOver] = React.useState(false);

  async function handleFile(rawFile: File) {
    setError(null);
    if (!ACCEPTED_TYPES.includes(rawFile.type)) {
      setError("Please select a JPG, PNG, WebP image or PDF file.");
      return;
    }

    setUploading(true);
    try {
      const prepared = await compressIfImage(rawFile);
      if (prepared.size > MAX_DOCUMENT_BYTES) {
        throw new Error("File must be 5 MB or smaller");
      }

      const ext = (prepared.name.split(".").pop() || "jpg").slice(0, 8);
      const signResult = await createPaymentProofUploadUrl({
        mimeType: prepared.type,
        fileExt: ext,
        sizeBytes: prepared.size,
      });

      if (!signResult.ok) {
        throw new Error(signResult.error || "Could not prepare upload");
      }

      const putRes = await fetch(signResult.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": signResult.mimeType },
        body: prepared,
      });

      if (!putRes.ok) {
        throw new Error("Upload failed. Please try again.");
      }

      const previewUrl = prepared.type.startsWith("image/")
        ? URL.createObjectURL(prepared)
        : null;

      onChange({
        storagePath: signResult.storagePath,
        mimeType: signResult.mimeType,
        previewUrl,
        fileName: rawFile.name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload proof");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className={cn("w-full min-w-0 space-y-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <label className="text-[12px] font-medium text-ink">{label}</label>
        {value && !disabled && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-danger inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
          >
            <Trash className="h-3 w-3" weight="light" />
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
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void handleFile(f);
        }}
      />

      {value ? (
        <div className="bg-surface-muted/40 flex min-w-0 items-center justify-between gap-3 rounded-[10px] border border-line p-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {value.previewUrl && value.mimeType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={value.previewUrl}
                alt="Payment proof preview"
                className="h-11 w-14 shrink-0 rounded-[6px] border border-line bg-surface object-cover"
              />
            ) : (
              <div className="flex h-11 w-14 shrink-0 items-center justify-center rounded-[6px] border border-line bg-surface text-ink-muted">
                {value.mimeType === "application/pdf" ? (
                  <FileText className="h-5 w-5" weight="light" />
                ) : (
                  <ImageIcon className="h-5 w-5" weight="light" />
                )}
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-[12px] font-medium text-ink">
                {value.fileName || "Payment proof attached"}
              </p>
              <p className="text-[11px] text-ink-muted">
                {value.mimeType === "application/pdf" ? "PDF Document" : "Image attached"}
              </p>
            </div>
          </div>

          {!disabled && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              {uploading ? (
                <SpinnerGap className="h-3.5 w-3.5 animate-spin" weight="light" />
              ) : (
                "Replace"
              )}
            </Button>
          )}
        </div>
      ) : (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          onClick={() => {
            if (!disabled && !uploading) inputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !disabled && !uploading) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (disabled || uploading) return;
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
          className={cn(
            "flex w-full min-w-0 cursor-pointer items-center justify-between gap-3 overflow-hidden rounded-[10px] border border-dashed px-3 py-2.5 text-left transition-colors",
            dragOver
              ? "border-primary bg-primary/5"
              : "bg-surface-muted/30 hover:bg-surface-muted/60 border-line-strong hover:border-primary/60",
            (disabled || uploading) && "cursor-not-allowed opacity-60",
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-line bg-surface text-ink-muted">
              {uploading ? (
                <SpinnerGap
                  className="h-4 w-4 animate-spin text-primary"
                  weight="light"
                />
              ) : (
                <UploadSimple className="h-4 w-4" weight="light" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-medium text-ink">
                {uploading ? "Uploading proof..." : "Upload receipt or cheque image"}
              </p>
              <p className="truncate text-[11px] text-ink-muted">{helperText}</p>
            </div>
          </div>
          <span className="shrink-0 rounded-[6px] border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink">
            Browse
          </span>
        </div>
      )}

      {error && <p className="text-danger text-[11px]">{error}</p>}
    </div>
  );
}
