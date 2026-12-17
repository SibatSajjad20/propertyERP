/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle,
  ClockCountdown,
  FileText,
  Hourglass,
  Plus,
  Printer,
  Prohibit,
  Receipt,
  XCircle,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import {
  PaymentProofUpload,
  type PaymentProofValue,
} from "@/features/documents/components/payment-proof-upload";
import { PaymentProofViewerButton } from "@/features/documents/components/payment-proof-viewer-dialog";
import { PageHeader } from "@/components/page-header";
import { StatStrip, StatCell } from "@/components/ui/stat-strip";
import { Panel } from "@/components/ui/panel";
import { DefinitionList } from "@/components/ui/definition-list";
import { ActivityList, type ActivityItem } from "@/components/ui/activity-list";
import { Badge, Pill } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { effectivePricingArea, formatUnitDisplayCode } from "@/lib/area";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import { cn } from "@/lib/cn";
import { toast } from "sonner";
import type { PaymentMethod, ReservationPaymentType, UserRole } from "@/db/schema/enums";
import {
  cancelReservation,
  extendReservation,
  recordReservationTokenPayment,
  voidReservationTokenPayment,
} from "../actions";
import { createInvoice } from "@/features/billing/actions";
import { formatCountdown } from "./reservations-screen";
import {
  VoucherPreviewDialog,
  type VoucherPreviewTarget,
} from "@/features/billing/components/voucher-preview-dialog";
import {
  BiometricVerifyGate,
  type BiometricGateState,
} from "@/features/biometrics/components/biometric-verify-gate";

interface ReservationDetailScreenProps {
  data: any;
  role: UserRole;
}

export function ReservationDetailScreen({ data, role }: ReservationDetailScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { reservation, nextOfKin, tokenPayments = [] } = data;

  const [extendOpen, setExtendOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [voucherTarget, setVoucherTarget] = React.useState<VoucherPreviewTarget | null>(
    null,
  );
  const [trancheOpen, setTrancheOpen] = React.useState(false);
  const [tranchePaymentType, setTranchePaymentType] =
    React.useState<ReservationPaymentType>("TOKEN");
  const [trancheAmount, setTrancheAmount] = React.useState("");
  const [trancheMethod, setTrancheMethod] = React.useState<PaymentMethod>("CASH");
  const [trancheBank, setTrancheBank] = React.useState("");
  const [trancheChequeNo, setTrancheChequeNo] = React.useState("");
  const [trancheReference, setTrancheReference] = React.useState("");
  const [trancheNotes, setTrancheNotes] = React.useState("");
  const [trancheProof, setTrancheProof] = React.useState<PaymentProofValue | null>(null);
  const [trancheExtendHold, setTrancheExtendHold] = React.useState(true);
  const [trancheExtendDays, setTrancheExtendDays] = React.useState(7);
  const [voidTarget, setVoidTarget] = React.useState<any>(null);
  const [voidReason, setVoidReason] = React.useState("");
  const [sendingInvoice, setSendingInvoice] = React.useState(false);
  const [extendDays, setExtendDays] = React.useState(7);
  const [cancelReason, setCancelReason] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [cancelBioGate, setCancelBioGate] = React.useState<BiometricGateState>({
    ready: false,
    requiresVerification: false,
    biometricVerificationId: null,
    biometricOverrideReason: null,
  });

  const countdown = formatCountdown(reservation.expiresAt, reservation.durationDays);
  const isDbActive = reservation.status === "ACTIVE";
  const tokenPaisa = parseDecimal(reservation.tokenAmount ?? "0");
  const targetDpPaisa = parseDecimal(reservation.targetDownPayment ?? "0");
  const hasToken = tokenPaisa > 0n;
  const hasTargetDp = targetDpPaisa > 0n;
  const remainingTargetPaisa =
    targetDpPaisa > tokenPaisa ? targetDpPaisa - tokenPaisa : 0n;
  const targetProgressPct =
    targetDpPaisa > 0n
      ? Math.min(100, Math.round(Number((tokenPaisa * 100n) / targetDpPaisa)))
      : 0;
  const isOverdueActive = isDbActive && countdown.isExpired;
  const isActive = isDbActive && !countdown.isExpired;
  const canCancel = role === "ADMIN" || role === "INVENTORY_MANAGER";
  const isAdmin = role === "ADMIN";
  const unitDisplay = formatUnitDisplayCode(
    reservation.unitCode,
    reservation.categoryName || "",
  );

  async function handleRecordTranche() {
    if (!trancheAmount.trim() || Number(trancheAmount.replace(/,/g, "")) <= 0) {
      toast.error("Please enter a valid payment amount greater than 0.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await recordReservationTokenPayment({
        reservationId: reservation.id,
        amountPkr: trancheAmount,
        paymentType: tranchePaymentType,
        method: trancheMethod,
        bank: trancheBank || undefined,
        chequeNo: trancheChequeNo || undefined,
        reference: trancheReference || undefined,
        proofPath: trancheProof?.storagePath ?? null,
        proofMimeType: trancheProof?.mimeType ?? null,
        notes: trancheNotes || undefined,
        extendHold: trancheExtendHold,
        extendDays: trancheExtendDays,
      });
      const isDownPayment = res.payment.paymentType === "DOWN_PAYMENT";
      toast.success(
        `${isDownPayment ? "Partial down payment" : "Token payment"} ${res.payment.receiptNo} recorded!`,
      );
      setTrancheOpen(false);
      setTranchePaymentType("TOKEN");
      setTrancheAmount("");
      setTrancheBank("");
      setTrancheChequeNo("");
      setTrancheReference("");
      setTrancheNotes("");
      setTrancheProof(null);
      router.refresh();
      const newTotalPaisa = tokenPaisa + parseDecimal(res.payment.amount || "0");
      const isDpSettled = hasTargetDp && newTotalPaisa >= targetDpPaisa;
      setVoucherTarget({
        kind: "RECEIPT",
        source: "token",
        id: res.payment.id,
        voucherNo: res.payment.receiptNo,
        title: isDownPayment ? "Partial Down Payment" : "Token Payment",
        amountPkr: res.payment.amount,
        clientName: reservation.clientName,
        clientPhone: reservation.clientPhone,
        unitCode: unitDisplay,
        stampLabel: isDownPayment
          ? isDpSettled
            ? "PAID"
            : "PARTIALLY PAID"
          : "TOKEN RECEIVED",
        stampTone: isDownPayment ? (isDpSettled ? "success" : "warning") : "info",
      });
    } catch (err: any) {
      toast.error(err?.message || "Failed to record token payment");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleVoidTranche() {
    if (!voidTarget || voidReason.trim().length < 5) {
      toast.error("Please provide a reason of at least 5 characters.");
      return;
    }
    setIsSubmitting(true);
    try {
      await voidReservationTokenPayment({
        paymentId: voidTarget.id,
        reason: voidReason.trim(),
      });
      toast.success(`Token receipt ${voidTarget.receiptNo} voided.`);
      setVoidTarget(null);
      setVoidReason("");
      router.refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to void token payment");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSendBalanceInvoice() {
    setSendingInvoice(true);
    try {
      const inv = await createInvoice({
        reservationId: reservation.id,
        mode: "RESERVATION_TOKEN",
      });
      toast.success(`Balance Invoice ${inv.invoiceNo} generated!`);
      router.refresh();
      setVoucherTarget({
        kind: "INVOICE",
        id: inv.id,
        voucherNo: inv.invoiceNo,
        title: inv.title,
        amountPkr: inv.amountDue,
        clientName: reservation.clientName,
        clientPhone: reservation.clientPhone,
        unitCode: unitDisplay,
        dueDate: inv.dueDate.toISOString(),
        stampLabel: inv.status === "OVERDUE" ? "OVERDUE" : "PARTIALLY PAID",
        stampTone: inv.status === "OVERDUE" ? "danger" : "warning",
      });
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate balance invoice");
    } finally {
      setSendingInvoice(false);
    }
  }

  async function handleExtend() {
    setIsSubmitting(true);
    try {
      await extendReservation({
        reservationId: reservation.id,
        additionalDays: extendDays,
      });
      toast.success(`Reservation extended by ${extendDays} days.`);
      setExtendOpen(false);
      router.refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to extend reservation");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCancel() {
    if (!cancelReason || cancelReason.trim().length < 5) {
      toast.error("Please provide a reason of at least 5 characters.");
      return;
    }
    setIsSubmitting(true);
    try {
      await cancelReservation({
        reservationId: reservation.id,
        reason: cancelReason,
        biometricVerificationId: cancelBioGate.biometricVerificationId,
        biometricOverrideReason: cancelBioGate.biometricOverrideReason,
      });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["unit-detail", reservation.unitId] });
      toast.success("Reservation cancelled. Unit released back to Available.");
      setCancelOpen(false);
      router.refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to cancel reservation");
    } finally {
      setIsSubmitting(false);
    }
  }

  // Reservation history activity items
  const historyItems: ActivityItem[] = React.useMemo(() => {
    const items: ActivityItem[] = [];

    if (reservation.createdAt) {
      items.push({
        id: `created-${reservation.id}`,
        title: "Reservation Created",
        subLine: `Held for ${reservation.clientName} (${reservation.durationDays} days)`,
        time: new Date(reservation.createdAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        active: true,
      });
    }

    if (reservation.cancelledAt) {
      items.push({
        id: `cancelled-${reservation.id}`,
        title: "Reservation Cancelled",
        subLine: reservation.cancelledReason || "Cancelled by manager",
        time: new Date(reservation.cancelledAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
      });
    }

    if (reservation.status === "EXPIRED") {
      items.push({
        id: `expired-${reservation.id}`,
        title: "Reservation Expired",
        subLine: "Hold expired automatically — unit released back to Available",
        time: new Date(reservation.expiresAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
      });
    }

    if (reservation.status === "CONVERTED") {
      items.push({
        id: `converted-${reservation.id}`,
        title: "Converted to Booking",
        subLine: "Booking agreement created and registered",
        time: new Date(reservation.expiresAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        active: true,
      });
    }

    return items;
  }, [reservation]);

  // Conversion checklist items
  const checklist = [
    {
      label: "Client full legal name",
      ok: Boolean(reservation.clientName?.trim()),
    },
    {
      label: "National identity CNIC verified",
      ok: Boolean(reservation.clientCnic?.trim()),
    },
    {
      label: "Contact phone number",
      ok: Boolean(reservation.clientPhone?.trim()),
    },
    {
      label: "Residential and postal address",
      ok: Boolean(reservation.homeAddress?.trim() && reservation.postalAddress?.trim()),
    },
    {
      label: "Nominee / Next of kin registered",
      ok: Boolean(nextOfKin?.name?.trim()),
    },
  ];

  return (
    <div className="space-y-6">
      {/* PageHeader with Actions */}
      <PageHeader
        title={`HOLD-${reservation.unitCode}`}
        idTitle={true}
        back={{ label: "Reservations", href: "/reservations" }}
        badge={
          <Pill
            tone={
              isActive
                ? "accent"
                : isOverdueActive && hasToken
                  ? "sold"
                  : reservation.status === "CONVERTED"
                    ? "available"
                    : reservation.status === "CANCELLED"
                      ? "sold"
                      : "muted"
            }
          >
            {isActive
              ? "Active Hold"
              : isOverdueActive && hasToken
                ? "Expired · Token Held"
                : reservation.status === "EXPIRED"
                  ? "Expired"
                  : reservation.status === "CANCELLED"
                    ? "Cancelled"
                    : reservation.status === "CONVERTED"
                      ? "Converted"
                      : reservation.status}
          </Pill>
        }
        meta={[
          `Unit ${reservation.unitCode}`,
          `Client ${reservation.clientName}`,
          `${reservation.floorName} · ${reservation.blockName}`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isDbActive && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => setTrancheOpen(true)}
                className="gap-1.5"
              >
                <Plus weight="light" className="size-4" />
                Record Token Tranche
              </Button>
            )}

            {hasToken && (
              <Button
                variant="secondary"
                size="md"
                onClick={() =>
                  setVoucherTarget({
                    kind: "RECEIPT",
                    source: "token",
                    id: reservation.id,
                    voucherNo:
                      reservation.tokenReceiptNo || `HOLD-${reservation.unitCode}`,
                    title: "Token Payment",
                    amountPkr: reservation.tokenAmount,
                    clientName: reservation.clientName,
                    clientPhone: reservation.clientPhone,
                    unitCode: unitDisplay,
                    stampLabel:
                      reservation.status === "CANCELLED" ? "CANCELLED" : "TOKEN RECEIVED",
                    stampTone: reservation.status === "CANCELLED" ? "muted" : "info",
                  })
                }
                className="gap-1.5"
              >
                <Receipt weight="light" className="size-4" />
                Token Receipt
              </Button>
            )}

            {isDbActive && canCancel && (
              <Button
                variant="danger"
                size="md"
                onClick={() => setCancelOpen(true)}
                className="gap-1.5"
              >
                <XCircle weight="light" className="size-4" />
                {isOverdueActive ? "Cancel & release unit" : "Cancel reservation"}
              </Button>
            )}

            {isActive && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => setExtendOpen(true)}
                className="gap-1.5"
              >
                <Hourglass weight="light" className="size-4" />
                Extend hold
              </Button>
            )}

            {isActive && (
              <Button
                variant="primary"
                size="md"
                onClick={() =>
                  router.push(
                    `/bookings/new?unitId=${reservation.unitId}&clientId=${reservation.clientId}&reservationId=${reservation.id}` as never,
                  )
                }
                className="gap-1.5"
              >
                <Receipt weight="light" className="size-4" />
                Convert to Booking
                <ArrowRight weight="light" className="size-3.5" />
              </Button>
            )}
          </div>
        }
      />

      {/* Overdue active hold notice (e.g., token-backed reservation awaiting manual cancellation) */}
      {isOverdueActive && (
        <div
          role="status"
          className="rounded-[10px] border border-bad/25 bg-bad-soft/70 px-4 py-3 text-[13px] text-ink"
        >
          {hasToken ? (
            <p>
              <strong className="font-semibold text-bad">
                Hold expired — manual cancellation required.
              </strong>{" "}
              A token payment of{" "}
              <strong className="tabular-nums">
                {formatPkr(reservation.tokenAmount)}
              </strong>
              {reservation.tokenReceiptNo
                ? ` (Receipt ${reservation.tokenReceiptNo})`
                : ""}{" "}
              was recorded on this reservation. The unit remains <strong>RESERVED</strong>{" "}
              until a manager manually cancels this hold.
            </p>
          ) : (
            <p>
              <strong className="font-semibold">
                This reservation hold has expired.
              </strong>{" "}
              Refresh the page or cancel the hold to release the unit back to{" "}
              <strong>AVAILABLE</strong>.
            </p>
          )}
        </div>
      )}

      {/* 3-Cell StatStrip */}
      <StatStrip columns={3}>
        <StatCell
          label="TIME REMAINING"
          value={
            <span
              className={cn(countdown.isUrgent ? "font-semibold text-bad" : "text-ink")}
            >
              {countdown.label}
            </span>
          }
          subLine={
            isActive
              ? `Deadline: ${new Date(reservation.expiresAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`
              : "Hold no longer active"
          }
          progress={isActive ? countdown.percentRemaining : 0}
        />

        <StatCell
          label="UNIT ASKING PRICE"
          value={formatPkr(reservation.computedPricePkr || "0")}
          subLine={`${reservation.categoryName} · ${effectivePricingArea(reservation.grossAreaSqft, reservation.netAreaSqft)} sq ft`}
        />

        <StatCell
          label="HOLD PERIOD"
          value={`${reservation.durationDays} days`}
          subLine={`Started ${new Date(reservation.startAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}`}
        />
      </StatStrip>

      {/* 2-Column Content Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column (7 cols): Token Tranches, Buyer details, History, Inline extend */}
        <div className="space-y-6 lg:col-span-7">
          {(hasToken || hasTargetDp || tokenPayments.length > 0) && (
            <Panel
              title="Token & Down Payment Tranches"
              hint={
                hasTargetDp
                  ? `Collected ${formatPkr(reservation.tokenAmount)} of ${formatPkr(reservation.targetDownPayment)} target (${targetProgressPct}%)`
                  : `Total token held: ${formatPkr(reservation.tokenAmount)}`
              }
              actions={
                isDbActive ? (
                  <div className="flex items-center gap-2">
                    {hasTargetDp && remainingTargetPaisa > 0n && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleSendBalanceInvoice}
                        disabled={sendingInvoice}
                      >
                        <FileText weight="light" className="size-3.5" />
                        <span>
                          {sendingInvoice ? "Generating..." : "Balance Invoice"}
                        </span>
                      </Button>
                    )}
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setTrancheOpen(true)}
                    >
                      <Plus weight="light" className="size-3.5" />
                      <span>Add Amount</span>
                    </Button>
                  </div>
                ) : undefined
              }
            >
              <div className="space-y-4">
                {hasTargetDp && (
                  <div className="rounded-[8px] border border-line bg-subtle/40 p-3.5">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                      <span className="font-medium text-ink">
                        Collected:{" "}
                        <strong className="text-available tabular-nums">
                          {formatPkr(reservation.tokenAmount)}
                        </strong>{" "}
                        /{" "}
                        <span className="tabular-nums">
                          {formatPkr(reservation.targetDownPayment)}
                        </span>
                      </span>
                      <span className="text-[12px] text-ink-muted tabular-nums">
                        {remainingTargetPaisa > 0n
                          ? `Remaining: ${formatPkr(formatDecimal(remainingTargetPaisa))}`
                          : "Target Down Payment Reached"}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-line">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${targetProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {tokenPayments.length > 0 && (
                  <div className="overflow-x-auto rounded-[8px] border border-line">
                    <table className="w-full border-collapse text-left text-[12.5px]">
                      <thead className="border-b border-line bg-subtle/40 text-[11px] font-medium text-ink-muted uppercase">
                        <tr>
                          <th className="px-3 py-2">Receipt #</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Method</th>
                          <th className="px-3 py-2 text-right">Amount</th>
                          <th className="px-3 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {tokenPayments.map((tp: any) => (
                          <tr
                            key={tp.id}
                            className={cn(
                              "transition-colors hover:bg-subtle/30",
                              tp.isVoided && "opacity-60",
                            )}
                          >
                            <td className="px-3 py-2 font-medium text-primary tabular-nums">
                              <span className={tp.isVoided ? "line-through" : ""}>
                                {tp.receiptNo}
                              </span>
                              <span className="block text-[11px] font-normal text-ink-muted">
                                {tp.paymentType === "DOWN_PAYMENT"
                                  ? "Partial Down Payment"
                                  : "Token Amount"}
                              </span>
                              {tp.isVoided && (
                                <span className="ml-1.5 text-[10.5px] font-semibold text-bad">
                                  VOIDED
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-ink-muted tabular-nums">
                              {new Date(tp.paidAt).toLocaleDateString("en-GB", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })}
                            </td>
                            <td className="px-3 py-2 text-ink">
                              {String(tp.method).replaceAll("_", " ")}
                              {tp.bank ? ` · ${tp.bank}` : ""}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-ink tabular-nums">
                              <span className={tp.isVoided ? "line-through" : ""}>
                                {formatPkr(tp.amount)}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right">
                              <div className="inline-flex items-center gap-1">
                                {tp.proofPath && (
                                  <PaymentProofViewerButton
                                    proofPath={tp.proofPath}
                                    proofMimeType={tp.proofMimeType}
                                    receiptNo={tp.receiptNo}
                                    paidAt={tp.paidAt}
                                    proofUploadedAt={tp.proofUploadedAt}
                                    compact
                                  />
                                )}
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    const isDp = tp.paymentType === "DOWN_PAYMENT";
                                    const isDpSettled =
                                      hasTargetDp && tokenPaisa >= targetDpPaisa;
                                    setVoucherTarget({
                                      kind: "RECEIPT",
                                      source: "token",
                                      id: tp.id,
                                      voucherNo: tp.receiptNo,
                                      title: isDp
                                        ? "Partial Down Payment"
                                        : "Token Payment",
                                      amountPkr: tp.amount,
                                      clientName: reservation.clientName,
                                      clientPhone: reservation.clientPhone,
                                      unitCode: unitDisplay,
                                      stampLabel: tp.isVoided
                                        ? "VOIDED"
                                        : isDp
                                          ? isDpSettled
                                            ? "PAID"
                                            : "PARTIALLY PAID"
                                          : "TOKEN RECEIVED",
                                      stampTone: tp.isVoided
                                        ? "danger"
                                        : isDp
                                          ? isDpSettled
                                            ? "success"
                                            : "warning"
                                          : "info",
                                    });
                                  }}
                                >
                                  <Printer weight="light" className="size-3.5" />
                                  <span>Receipt</span>
                                </Button>
                                {isAdmin && !tp.isVoided && isDbActive && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    title="Void token tranche"
                                    onClick={() => {
                                      setVoidTarget(tp);
                                      setVoidReason("");
                                    }}
                                  >
                                    <Prohibit
                                      weight="light"
                                      className="size-3.5 text-bad"
                                    />
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </Panel>
          )}

          <Panel title="Prospective Buyer Details">
            <DefinitionList
              items={[
                {
                  label: "Full Name",
                  value: `${reservation.clientTitle ? `${reservation.clientTitle} ` : ""}${reservation.clientName}`,
                },
                {
                  label: `${reservation.clientRelationPrefix || "S/O"}`,
                  value: reservation.clientRelationName,
                },
                {
                  label: "CNIC",
                  value: (
                    <span className="font-sans font-medium text-ink tabular-nums">
                      {reservation.clientCnic}
                    </span>
                  ),
                },
                {
                  label: "Phone",
                  value: <span className="tabular-nums">{reservation.clientPhone}</span>,
                },
                {
                  label: "Home Address",
                  value: (
                    <span className="break-words text-ink">
                      {reservation.homeAddress}
                    </span>
                  ),
                },
                {
                  label: "Postal Address",
                  value: (
                    <span className="break-words text-ink">
                      {reservation.postalAddress}
                    </span>
                  ),
                },
                ...(nextOfKin
                  ? [
                      {
                        label: "Nominee",
                        value: `${nextOfKin.name} (${nextOfKin.relation})`,
                      },
                    ]
                  : []),
              ]}
            />
          </Panel>

          {/* Inline Extend Reservation Panel if Active */}
          {isActive && (
            <Panel title="Extend Reservation" hint="Add additional hold days">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-[180px]">
                  <Label htmlFor="ext-days" className="mb-1 block text-[12px]">
                    Additional Days
                  </Label>
                  <Select
                    value={extendDays.toString()}
                    onValueChange={(val) => setExtendDays(Number(val))}
                  >
                    <SelectTrigger id="ext-days" className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">+1 Day (24 Hours)</SelectItem>
                      <SelectItem value="3">+3 Days</SelectItem>
                      <SelectItem value="7">+7 Days (1 Week)</SelectItem>
                      <SelectItem value="15">+15 Days</SelectItem>
                      <SelectItem value="30">+30 Days (1 Month)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleExtend}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "Extending…" : "Apply Extension"}
                </Button>
              </div>
            </Panel>
          )}

          {/* Reservation History */}
          <Panel title="Reservation History" hint="Timeline of events">
            <ActivityList items={historyItems} />
          </Panel>
        </div>

        {/* Right Column (5 cols): Property unit & Conversion checklist */}
        <div className="space-y-6 lg:col-span-5">
          <Panel
            title="Property Unit"
            actions={
              <Link
                href={`/units/${reservation.unitId}`}
                className="text-[12.5px] font-medium text-primary hover:underline"
              >
                View Unit
              </Link>
            }
          >
            <DefinitionList
              items={[
                {
                  label: "Unit Code",
                  value: (
                    <span className="font-sans font-medium text-ink tabular-nums">
                      {formatUnitDisplayCode(
                        reservation.unitCode,
                        reservation.categoryName,
                      )}
                    </span>
                  ),
                },
                {
                  label: "Floor / Block",
                  value: `${reservation.floorName} · ${reservation.blockName}`,
                },
                {
                  label: "Category",
                  value: reservation.categoryName,
                },
                {
                  label: "Gross Area",
                  value: (
                    <span className="tabular-nums">
                      {effectivePricingArea(
                        reservation.grossAreaSqft,
                        reservation.netAreaSqft,
                      )}{" "}
                      sq ft
                    </span>
                  ),
                },
                {
                  label: "Rate / sq ft",
                  value: (
                    <span className="tabular-nums">
                      {formatPkr(reservation.ratePerSqftPkr)}
                    </span>
                  ),
                },
                {
                  label: "Asking Price",
                  value: (
                    <span className="font-semibold text-ink tabular-nums">
                      {formatPkr(reservation.computedPricePkr || "0")}
                    </span>
                  ),
                },
              ]}
            />
          </Panel>

          {/* Before Converting Checklist */}
          <Panel title="Conversion Readiness" hint="Prerequisites for formal booking">
            <div className="space-y-2.5">
              {checklist.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-[8px] border border-line bg-surface p-2.5 text-[12.5px]"
                >
                  <span className="text-ink">{item.label}</span>
                  {item.ok ? (
                    <span className="flex size-4 items-center justify-center rounded-full bg-ok-soft text-available">
                      <Check weight="light" className="size-2.5" />
                    </span>
                  ) : (
                    <span className="rounded-[4px] border border-bad/30 bg-bad-soft px-1.5 py-0.5 text-[10.5px] font-medium text-bad">
                      Missing
                    </span>
                  )}
                </div>
              ))}
            </div>

            {isActive && (
              <div className="mt-4 border-t border-line pt-3">
                <Button
                  variant="primary"
                  size="md"
                  className="w-full gap-1.5"
                  onClick={() =>
                    router.push(
                      `/bookings/new?unitId=${reservation.unitId}&clientId=${reservation.clientId}&reservationId=${reservation.id}` as never,
                    )
                  }
                >
                  <Receipt weight="light" className="size-4" />
                  Proceed to New Booking
                </Button>
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* Cancel Reservation Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel Reservation</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-[13px]">
            <p className="text-ink-muted">
              Are you sure you want to cancel this reservation for{" "}
              <strong className="text-ink">{reservation.unitCode}</strong>? The unit will
              be immediately released back to <strong>AVAILABLE</strong>.
            </p>
            {hasToken && (
              <p className="rounded-[8px] border border-reserved/30 bg-reserved/10 p-2.5 text-[12px] text-ink">
                A token payment of{" "}
                <strong className="tabular-nums">
                  {formatPkr(reservation.tokenAmount)}
                </strong>
                {reservation.tokenReceiptNo
                  ? ` (Receipt ${reservation.tokenReceiptNo})`
                  : ""}{" "}
                is recorded on this reservation. Ensure token refund or forfeiture is
                settled per policy.
              </p>
            )}
            <div>
              <Label className="mb-1 block text-[12px]">Cancellation Reason *</Label>
              <Input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancelling reservation"
              />
            </div>
            <BiometricVerifyGate
              clientIds={[reservation.clientId]}
              purpose="RESERVATION_CANCEL"
              entityType="reservation"
              entityId={reservation.id}
              role={role}
              requireEvenIfUnenrolled
              resetKey={cancelOpen}
              onChange={setCancelBioGate}
            />
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setCancelOpen(false)}
              disabled={isSubmitting}
            >
              Keep Hold
            </Button>
            <Button
              variant="dangerSolid"
              onClick={handleCancel}
              disabled={
                isSubmitting || cancelReason.trim().length < 5 || !cancelBioGate.ready
              }
            >
              {isSubmitting ? "Cancelling…" : "Confirm Cancellation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Extend Reservation Dialog */}
      <Dialog open={extendOpen} onOpenChange={setExtendOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Extend Reservation Hold</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-[13px]">
            <p className="text-ink-muted">
              Select additional days to extend the expiration deadline for Unit{" "}
              <strong className="text-ink">{reservation.unitCode}</strong>.
            </p>
            <div>
              <Label className="mb-1 block text-[12px]">Additional Days</Label>
              <Select
                value={extendDays.toString()}
                onValueChange={(val) => setExtendDays(Number(val))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">+1 Day (24 Hours)</SelectItem>
                  <SelectItem value="3">+3 Days</SelectItem>
                  <SelectItem value="7">+7 Days (1 Week)</SelectItem>
                  <SelectItem value="15">+15 Days</SelectItem>
                  <SelectItem value="30">+30 Days (1 Month)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setExtendOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button variant="primary" onClick={handleExtend} disabled={isSubmitting}>
              {isSubmitting ? "Extending…" : "Save Extension"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Payment Amount Dialog */}
      <Dialog open={trancheOpen} onOpenChange={setTrancheOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Payment Amount</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5 py-2 text-[13px]">
            <p className="text-ink-muted">
              Record a deposit toward Unit{" "}
              <strong className="text-ink">{unitDisplay}</strong>. An official receipt
              will be generated automatically.
            </p>
            <div>
              <Label htmlFor="tranche-payment-type" className="mb-1 block text-[12px]">
                Deposit Type <span className="text-bad">*</span>
              </Label>
              <Select
                value={tranchePaymentType}
                onValueChange={(v) => setTranchePaymentType(v as ReservationPaymentType)}
              >
                <SelectTrigger id="tranche-payment-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TOKEN">Token Amount</SelectItem>
                  <SelectItem value="DOWN_PAYMENT">
                    Down Payment Amount (Partial Down Payment)
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-[11px] text-ink-muted">
                {tranchePaymentType === "DOWN_PAYMENT"
                  ? "Receipt will show only Down Payment (Partial Down Payment) and the amount will be deducted from Down Payment when converted to Booking."
                  : "Receipt will show Token Payment (Reservation Hold) and the amount will be deducted from Down Payment when converted to Booking."}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="tranche-amount" className="mb-1 block text-[12px]">
                  Amount Received (PKR) <span className="text-bad">*</span>
                </Label>
                <MoneyInput
                  id="tranche-amount"
                  value={trancheAmount}
                  onValueChange={setTrancheAmount}
                  placeholder="e.g. 20,00,000"
                />
              </div>
              <div>
                <Label htmlFor="tranche-method" className="mb-1 block text-[12px]">
                  Payment Method <span className="text-bad">*</span>
                </Label>
                <Select
                  value={trancheMethod}
                  onValueChange={(v) => setTrancheMethod(v as PaymentMethod)}
                >
                  <SelectTrigger id="tranche-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH">Cash</SelectItem>
                    <SelectItem value="CHEQUE">Cheque</SelectItem>
                    <SelectItem value="BANK_TRANSFER">Bank Transfer</SelectItem>
                    <SelectItem value="PAY_ORDER">Pay Order</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {trancheMethod !== "CASH" && (
                <>
                  <div>
                    <Label htmlFor="tranche-bank" className="mb-1 block text-[12px]">
                      Bank Name
                    </Label>
                    <Input
                      id="tranche-bank"
                      value={trancheBank}
                      onChange={(e) => setTrancheBank(e.target.value)}
                      placeholder="e.g. UBL Satellite Town"
                    />
                  </div>
                  <div>
                    <Label htmlFor="tranche-cheque" className="mb-1 block text-[12px]">
                      Cheque / Instrument No
                    </Label>
                    <Input
                      id="tranche-cheque"
                      value={trancheChequeNo}
                      onChange={(e) => setTrancheChequeNo(e.target.value)}
                      placeholder="e.g. CHQ-123456"
                    />
                  </div>
                </>
              )}
              <div className="sm:col-span-2">
                <Label htmlFor="tranche-ref" className="mb-1 block text-[12px]">
                  Reference / Slip No (Optional)
                </Label>
                <Input
                  id="tranche-ref"
                  value={trancheReference}
                  onChange={(e) => setTrancheReference(e.target.value)}
                  placeholder="Deposit slip or transaction reference"
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="tranche-notes" className="mb-1 block text-[12px]">
                  Notes (Optional)
                </Label>
                <Input
                  id="tranche-notes"
                  value={trancheNotes}
                  onChange={(e) => setTrancheNotes(e.target.value)}
                  placeholder="e.g. Week 2 down payment tranche"
                />
              </div>
              <div className="sm:col-span-2">
                <PaymentProofUpload
                  value={trancheProof}
                  onChange={setTrancheProof}
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line bg-subtle/40 px-3 py-2.5">
              <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-ink">
                <Checkbox
                  checked={trancheExtendHold}
                  onCheckedChange={(v) => setTrancheExtendHold(Boolean(v))}
                />
                <span>Extend reservation hold automatically</span>
              </label>
              {trancheExtendHold && (
                <div className="flex items-center gap-1.5 text-[12px]">
                  <span>+</span>
                  <Input
                    type="number"
                    min={1}
                    max={180}
                    value={trancheExtendDays}
                    onChange={(e) =>
                      setTrancheExtendDays(Math.max(1, Number(e.target.value) || 7))
                    }
                    className="h-7 w-16 text-center tabular-nums"
                  />
                  <span className="text-ink-muted">days</span>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setTrancheOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleRecordTranche}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Recording..." : "Record Payment & Issue Receipt"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Void Token Tranche Dialog (ADMIN) */}
      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => !open && setVoidTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Void Token Receipt {voidTarget?.receiptNo}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-[13px]">
            <p className="text-ink-muted">
              This will void{" "}
              <strong className="text-ink tabular-nums">
                {voidTarget ? formatPkr(voidTarget.amount) : ""}
              </strong>{" "}
              and deduct it from the reservation&apos;s collected token balance.
            </p>
            <div>
              <Label className="mb-1 block text-[12px]">Void Reason *</Label>
              <Input
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Cheque dishonored / entered in error"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setVoidTarget(null)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant="dangerSolid"
              onClick={handleVoidTranche}
              disabled={isSubmitting || voidReason.trim().length < 5}
            >
              {isSubmitting ? "Voiding..." : "Confirm Void"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <VoucherPreviewDialog
        open={Boolean(voucherTarget)}
        onOpenChange={(open) => !open && setVoucherTarget(null)}
        target={voucherTarget}
        defaultCopyMode={voucherTarget?.kind === "INVOICE" ? "client" : "dual"}
      />
    </div>
  );
}
