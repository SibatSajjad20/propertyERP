"use client";

import * as React from "react";
import {
  VoucherPreviewDialog,
  type VoucherPreviewTarget,
} from "@/features/billing/components/voucher-preview-dialog";

export interface PrintableReceiptData {
  id?: string;
  receiptNo: string;
  paidAt: Date | string;
  amountPkr: string;
  method: string;
  chequeNo?: string | null;
  bank?: string | null;
  notes?: string | null;
  clientName: string;
  clientCnic: string;
  clientPhone: string;
  bookingNo: string;
  unitCode: string;
  floorName: string;
  receivedByName?: string | null;
}

export function PaymentReceiptDialog({
  open,
  onOpenChange,
  receipt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt: PrintableReceiptData | null;
}) {
  const target: VoucherPreviewTarget | null = React.useMemo(() => {
    if (!receipt) return null;
    const id = receipt.id || receipt.receiptNo;
    if (!id) return null;
    return {
      kind: "RECEIPT",
      source: "payment",
      id,
      voucherNo: receipt.receiptNo,
      amountPkr: receipt.amountPkr,
      clientName: receipt.clientName,
      clientPhone: receipt.clientPhone,
      unitCode: receipt.unitCode,
    };
  }, [receipt]);

  return (
    <VoucherPreviewDialog
      open={open}
      onOpenChange={onOpenChange}
      target={target}
      defaultCopyMode="dual"
    />
  );
}
