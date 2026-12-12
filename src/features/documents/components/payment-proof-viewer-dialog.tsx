"use client";

import * as React from "react";
import {
  ArrowSquareOut,
  FileText,
  Image as ImageIcon,
  SpinnerGap,
} from "@phosphor-icons/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getPaymentProofSignedUrl } from "../payment-proof-actions";

export interface PaymentProofViewerButtonProps {
  proofPath: string | null | undefined;
  proofMimeType?: string | null;
  signedUrl?: string | null;
  receiptNo?: string;
  paidAt?: string | Date | null;
  proofUploadedAt?: string | Date | null;
  compact?: boolean;
}

function formatDateTime(val: string | Date | null | undefined): string {
  if (!val) return "—";
  const d = typeof val === "string" ? new Date(val) : val;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PaymentProofViewerButton({
  proofPath,
  proofMimeType,
  signedUrl: initialUrl,
  receiptNo,
  paidAt,
  proofUploadedAt,
  compact = false,
}: PaymentProofViewerButtonProps) {
  const [open, setOpen] = React.useState(false);
  const [fetchedUrl, setFetchedUrl] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const url = fetchedUrl ?? initialUrl ?? null;

  if (!proofPath) {
    return compact ? (
      <span className="text-ink-soft text-[11px]">—</span>
    ) : (
      <span className="bg-surface-muted/50 inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-muted">
        No proof
      </span>
    );
  }

  async function handleOpen() {
    setOpen(true);
    if (url || !proofPath) return;
    setLoading(true);
    setError(null);
    const res = await getPaymentProofSignedUrl(proofPath);
    if (res.ok) {
      setFetchedUrl(res.url);
    } else {
      setError(res.error);
    }
    setLoading(false);
  }

  const isPdf =
    proofMimeType === "application/pdf" || proofPath.toLowerCase().endsWith(".pdf");

  return (
    <>
      <button
        type="button"
        onClick={() => void handleOpen()}
        className="inline-flex items-center gap-1 rounded-[6px] border border-line bg-surface px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
      >
        {isPdf ? (
          <FileText className="h-3.5 w-3.5" weight="light" />
        ) : (
          <ImageIcon className="h-3.5 w-3.5" weight="light" />
        )}
        {compact ? "Proof" : "View Proof"}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Payment Proof{receiptNo ? ` · ${receiptNo}` : ""}</DialogTitle>
            <DialogDescription>
              Payment Date: {formatDateTime(paidAt)} · Uploaded:{" "}
              {formatDateTime(proofUploadedAt)}
            </DialogDescription>
          </DialogHeader>

          <div className="bg-surface-muted/30 mt-2 min-h-[240px] rounded-[10px] border border-line p-3">
            {loading ? (
              <div className="flex h-[240px] items-center justify-center gap-2 text-[13px] text-ink-muted">
                <SpinnerGap
                  className="h-5 w-5 animate-spin text-primary"
                  weight="light"
                />
                Loading proof...
              </div>
            ) : error ? (
              <div className="text-danger flex h-[240px] items-center justify-center text-[13px]">
                {error}
              </div>
            ) : url ? (
              isPdf ? (
                <div className="space-y-3">
                  <iframe
                    src={url}
                    title="Payment proof PDF"
                    className="h-[420px] w-full rounded-[8px] border border-line bg-white"
                  />
                  <div className="flex justify-end">
                    <Button asChild variant="outline" size="sm">
                      <a href={url} target="_blank" rel="noreferrer">
                        <ArrowSquareOut className="h-3.5 w-3.5" weight="light" />
                        Open PDF in new tab
                      </a>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex max-h-[460px] items-center justify-center overflow-auto rounded-[8px] bg-surface">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`Payment proof ${receiptNo ?? ""}`}
                      className="max-h-[450px] w-auto object-contain"
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button asChild variant="outline" size="sm">
                      <a href={url} target="_blank" rel="noreferrer">
                        <ArrowSquareOut className="h-3.5 w-3.5" weight="light" />
                        Open full image
                      </a>
                    </Button>
                  </div>
                </div>
              )
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
