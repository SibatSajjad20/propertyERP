"use client";

import * as React from "react";
import {
  Check,
  Copy,
  DownloadSimple,
  Printer,
  ShareNetwork,
  WhatsappLogo,
} from "@phosphor-icons/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Pill } from "@/components/ui/badge";
import { formatPkr } from "@/lib/money";
import { toast } from "sonner";
import type { ReceiptSource } from "../queries";
import type { VoucherStampTone } from "../stamp-status";

export interface VoucherPreviewTarget {
  kind: "RECEIPT" | "INVOICE";
  /** For receipts: payment | token | down-payment | sale */
  source?: ReceiptSource;
  /** UUID (or receiptNo for payment) */
  id: string;
  voucherNo: string;
  title?: string;
  amountPkr?: string;
  clientName?: string;
  clientPhone?: string | null;
  unitCode?: string;
  dueDate?: string | null;
  stampLabel?: string;
  stampTone?: VoucherStampTone;
}

function normalizePakistanPhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("0092")) return digits.slice(2);
  if (digits.startsWith("92")) return digits;
  if (digits.startsWith("0") && digits.length === 11) return `92${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith("3")) return `92${digits}`;
  return digits;
}

function buildShareText(target: VoucherPreviewTarget): string {
  const amt = target.amountPkr ? formatPkr(target.amountPkr) : "";
  const unitPart = target.unitCode ? ` for Unit ${target.unitCode}` : "";
  if (target.kind === "RECEIPT") {
    return [
      `Dear ${target.clientName || "Valued Client"},`,
      `Thank you! Your payment${amt ? ` of ${amt}` : ""}${unitPart} has been received successfully at Sardar's Mall (ASSH Developers Pvt. Ltd).`,
      `Receipt No: ${target.voucherNo}${target.title ? ` (${target.title})` : ""}`,
      `Please find your official Payment Receipt attached.`,
    ].join("\n");
  }

  const duePart = target.dueDate
    ? ` on or before ${new Date(target.dueDate).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })}`
    : "";

  return [
    `Dear ${target.clientName || "Valued Client"},`,
    `This is a gentle payment reminder${amt ? ` for ${amt}` : ""}${unitPart} at Sardar's Mall (ASSH Developers Pvt. Ltd).`,
    `Invoice No: ${target.voucherNo}${target.title ? ` (${target.title})` : ""}`,
    `Kindly arrange payment${duePart}. Please find the Payment Invoice attached.`,
  ].join("\n");
}

function pillTone(tone?: VoucherStampTone) {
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

export function buildVoucherPdfUrl(
  target: Pick<VoucherPreviewTarget, "kind" | "source" | "id">,
  options?: { copy?: "dual" | "client"; download?: boolean },
): string {
  const copy = options?.copy ?? "dual";
  const dl = options?.download ? "1" : "0";
  if (target.kind === "INVOICE") {
    return `/api/documents/invoice/${encodeURIComponent(target.id)}/pdf?copy=${copy}&download=${dl}`;
  }
  const src = target.source ?? "payment";
  return `/api/documents/receipt/${src}/${encodeURIComponent(target.id)}/pdf?copy=${copy}&download=${dl}`;
}

export function VoucherPreviewDialog({
  open,
  onOpenChange,
  target,
  defaultCopyMode = "dual",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: VoucherPreviewTarget | null;
  defaultCopyMode?: "dual" | "client";
}) {
  const [override, setOverride] = React.useState<{
    key: string;
    copyMode: "dual" | "client";
  } | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  if (!target) return null;

  const targetKey = `${target.kind}:${target.source ?? ""}:${target.id}`;
  const copyMode =
    override && override.key === targetKey ? override.copyMode : defaultCopyMode;
  const copied = copiedKey === targetKey;

  const inlineUrl = buildVoucherPdfUrl(target, { copy: copyMode, download: false });
  const downloadUrl = buildVoucherPdfUrl(target, { copy: copyMode, download: true });
  const clientSharePdfUrl = buildVoucherPdfUrl(target, {
    copy: "client",
    download: true,
  });

  function handlePrint() {
    window.open(inlineUrl, "_blank", "noopener,noreferrer");
  }

  async function handleCopyMessage() {
    if (!target) return;
    try {
      await navigator.clipboard.writeText(buildShareText(target));
      setCopiedKey(targetKey);
      toast.success("Message copied to clipboard");
      setTimeout(() => {
        setCopiedKey((prev) => (prev === targetKey ? null : prev));
      }, 2000);
    } catch {
      toast.error("Could not copy message");
    }
  }

  function handleWhatsAppShare() {
    if (!target) return;
    const phone = normalizePakistanPhone(target.clientPhone);
    const text = encodeURIComponent(buildShareText(target));
    const waUrl = phone
      ? `https://wa.me/${phone}?text=${text}`
      : `https://wa.me/?text=${text}`;

    // Trigger Client Copy PDF download so the staff can immediately attach it in WhatsApp
    const a = document.createElement("a");
    a.href = clientSharePdfUrl;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();

    window.open(waUrl, "_blank", "noopener,noreferrer");
    toast.success("Client Copy PDF downloaded — attach it in the WhatsApp chat.");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="flex h-[90vh] max-w-4xl flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="shrink-0 border-b border-line bg-subtle/40 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <DialogTitle className="text-[15px] font-semibold text-ink">
                  {target.kind === "RECEIPT" ? "Payment Receipt" : "Payment Invoice"}
                </DialogTitle>
                <span className="font-sans text-[12.5px] font-semibold text-primary tabular-nums">
                  {target.voucherNo}
                </span>
                {target.stampLabel ? (
                  <Pill tone={pillTone(target.stampTone)}>{target.stampLabel}</Pill>
                ) : null}
              </div>
              <DialogDescription className="mt-0.5 text-[12px] text-ink-muted">
                {[
                  target.clientName,
                  target.unitCode ? `Unit ${target.unitCode}` : null,
                  target.amountPkr ? formatPkr(target.amountPkr) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </DialogDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                value={copyMode}
                onValueChange={(v) =>
                  setOverride({
                    key: targetKey,
                    copyMode: v as "dual" | "client",
                  })
                }
                options={[
                  { value: "dual", label: "Dual Copy" },
                  { value: "client", label: "Client Only" },
                ]}
              />

              <Button variant="secondary" size="sm" onClick={handleCopyMessage}>
                {copied ? (
                  <Check weight="light" className="size-4 text-available" />
                ) : (
                  <Copy weight="light" className="size-4" />
                )}
                <span>{copied ? "Copied" : "Copy Text"}</span>
              </Button>

              <Button variant="secondary" size="sm" onClick={handleWhatsAppShare}>
                <WhatsappLogo weight="light" className="size-4 text-available" />
                <span>WhatsApp</span>
              </Button>

              <Button variant="secondary" size="sm" asChild>
                <a href={downloadUrl} download>
                  <DownloadSimple weight="light" className="size-4" />
                  <span>PDF</span>
                </a>
              </Button>

              <Button variant="primary" size="sm" onClick={handlePrint}>
                <Printer weight="light" className="size-4" />
                <span>Print</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenChange(false)}
                aria-label="Close"
              >
                Close
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Live PDF Preview */}
        <div className="relative flex-1 bg-[#E2E8F0]/60">
          <iframe
            key={inlineUrl}
            src={inlineUrl}
            title={`${target.kind} ${target.voucherNo}`}
            className="h-full w-full border-0"
          />
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-line bg-surface px-5 py-2.5 text-[11.5px] text-ink-muted">
          <span className="flex items-center gap-1.5">
            <ShareNetwork weight="light" className="size-3.5" />
            <span>
              {copyMode === "dual"
                ? target.kind === "INVOICE"
                  ? "Dual Copy includes full-page Client Copy and Developer / Office Copy (2 A4 pages) for printing & filing."
                  : "Dual Copy puts Client Copy + Developer Copy on one A4 page for printing & filing."
                : "Client Copy Only removes the Developer Copy — ideal for sharing on WhatsApp or email."}
            </span>
          </span>
          <span className="tabular-nums">{target.voucherNo}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
