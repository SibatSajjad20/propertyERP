"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import {
  ArrowLeft,
  ArrowsLeftRight,
  ArrowSquareOut,
  ArrowUpRight,
  CalendarDots,
  CaretDown,
  CheckCircle,
  CurrencyCircleDollar,
  EnvelopeSimple,
  FileText,
  IdentificationCard,
  MapPin,
  PencilSimple,
  Phone,
  Printer,
  UploadSimple,
  User,
} from "@phosphor-icons/react";
import type { UserRole } from "@/db/schema/enums";
import { BreadcrumbSet } from "@/components/app-shell/breadcrumb-set";
import { Badge, Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { StatCell, StatStrip } from "@/components/ui/stat-strip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UnitStatusBadge } from "@/components/ui/unit-status-badge";
import { CreateInvoiceDialog } from "@/features/billing/components/create-invoice-dialog";
import {
  VoucherPreviewDialog,
  type VoucherPreviewTarget,
} from "@/features/billing/components/voucher-preview-dialog";
import { DocumentsSection } from "@/features/documents/components/documents-section";
import {
  PaymentReceiptDialog,
  type PrintableReceiptData,
} from "@/features/installments/components/payment-receipt-dialog";
import {
  RecordPaymentDialog,
  type InitialPaymentPreset,
} from "@/features/installments/components/record-payment-dialog";
import type { BookingScheduleDetail } from "@/features/installments/queries";
import { cn } from "@/lib/cn";
import { formatKarachiDate } from "@/lib/datetime";
import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";
import { can } from "@/lib/permissions";
import type { CustomerProfileData } from "../queries";
import { CustomerInstallmentsTab } from "./customer-installments-tab";
import { EditCustomerDialog } from "./edit-customer-dialog";
import { UploadSignedAgreementDialog } from "@/features/agreements/components/upload-signed-agreement-dialog";

export interface CustomerProfileScreenProps {
  profile: CustomerProfileData;
  role: UserRole;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function statusBadgeTone(
  status: string,
): "neutral" | "available" | "accent" | "bad" | "primary" {
  switch (status) {
    case "ACTIVE":
    case "PAID":
    case "COMPLETED":
    case "SIGNED_UPLOADED":
      return "available";
    case "PARTIAL":
    case "PENDING":
    case "GENERATED":
    case "UNPAID":
    case "CONVERTED":
      return "accent";
    case "OVERDUE":
    case "CANCELLED":
    case "EXPIRED":
    case "RETURNED":
    case "BOUGHT_BACK":
      return "bad";
    default:
      return "neutral";
  }
}

export function CustomerProfileScreen({ profile, role }: CustomerProfileScreenProps) {
  const router = useRouter();
  const { client, summary } = profile;
  const fullName = `${client.title ? `${client.title} ` : ""}${client.fullName}`;
  const canEdit = can(role, "customers.manage");
  const canRecordPayment = can(role, "payments.create");
  const canCreateInvoice = can(role, "invoices.create");
  const canManageAgreements = can(role, "agreements.manage");

  const [editOpen, setEditOpen] = React.useState(false);
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [photoZoomOpen, setPhotoZoomOpen] = React.useState(false);
  const [uploadAgreementOpen, setUploadAgreementOpen] = React.useState(false);
  const [uploadTargetAgreementId, setUploadTargetAgreementId] = React.useState<
    string | null
  >(null);
  const [ledgerUnitFilter, setLedgerUnitFilter] = React.useState<string>("ALL");
  const [voucherTarget, setVoucherTarget] = React.useState<VoucherPreviewTarget | null>(
    null,
  );
  const [paymentTarget, setPaymentTarget] = React.useState<{
    booking: BookingScheduleDetail;
    preset?: InitialPaymentPreset;
  } | null>(null);
  const [invoiceBookingId, setInvoiceBookingId] = React.useState<string | null>(null);
  const [bookingPickerMode, setBookingPickerMode] = React.useState<
    "payment" | "invoice" | null
  >(null);
  const [receiptData, setReceiptData] = React.useState<PrintableReceiptData | null>(null);

  const openPaymentForBookingId = React.useCallback(
    (bookingId?: string, preset?: InitialPaymentPreset) => {
      if (bookingId) {
        const found = profile.activeBookingSchedules.find((b) => b.id === bookingId);
        if (found) {
          setPaymentTarget({ booking: found, preset });
          return;
        }
      }
      if (profile.activeBookingSchedules.length === 1) {
        setPaymentTarget({ booking: profile.activeBookingSchedules[0]!, preset });
      } else if (profile.activeBookingSchedules.length > 1) {
        setBookingPickerMode("payment");
      }
    },
    [profile.activeBookingSchedules],
  );

  const openCreateInvoice = React.useCallback(() => {
    if (profile.activeBookingSchedules.length === 1) {
      setInvoiceBookingId(profile.activeBookingSchedules[0]!.id);
    } else if (profile.activeBookingSchedules.length > 1) {
      setBookingPickerMode("invoice");
    }
  }, [profile.activeBookingSchedules]);

  const invoiceTargetBooking = React.useMemo(
    () =>
      invoiceBookingId
        ? (profile.bookings.find((b) => b.id === invoiceBookingId) ?? null)
        : null,
    [invoiceBookingId, profile.bookings],
  );

  const invoiceTargetInstallments = React.useMemo(
    () =>
      invoiceBookingId
        ? profile.allInstallments.filter((i) => i.bookingId === invoiceBookingId)
        : [],
    [invoiceBookingId, profile.allInstallments],
  );

  const transferableUnits = React.useMemo(
    () => profile.associatedUnits.filter((u) => u.relationship !== "HISTORICAL"),
    [profile.associatedUnits],
  );

  const ledgerView = React.useMemo(() => {
    const rawEntries = profile.ledger?.statement.entries ?? [];
    const filtered =
      ledgerUnitFilter === "ALL"
        ? rawEntries
        : rawEntries.filter((e) => e.unitId === ledgerUnitFilter);

    let running = 0n;
    let totalBilled = 0n;
    let totalPaid = 0n;

    const entries: Array<
      (typeof rawEntries)[number] & {
        billedPaisa: bigint;
        paidPaisa: bigint;
        balancePaisa: bigint;
      }
    > = [];

    for (const entry of filtered) {
      const billed = parseDecimal(entry.debitPkr || "0");
      const paid = parseDecimal(entry.creditPkr || "0");
      totalBilled += billed;
      totalPaid += paid;
      running += billed - paid;
      entries.push({
        ...entry,
        billedPaisa: billed,
        paidPaisa: paid,
        balancePaisa: running,
        runningBalancePkr: formatDecimal(running),
      });
    }

    const activeUnitId =
      ledgerUnitFilter !== "ALL"
        ? ledgerUnitFilter
        : profile.associatedUnits.length === 1
          ? profile.associatedUnits[0]!.unitId
          : null;

    return {
      entries,
      totalBilledPkr: formatDecimal(totalBilled),
      totalPaidPkr: formatDecimal(totalPaid),
      remainingPaisa: running,
      remainingPkr: formatDecimal(running > 0n ? running : 0n),
      activeUnitId,
    };
  }, [profile.ledger, profile.associatedUnits, ledgerUnitFilter]);

  const primaryKin = profile.nextOfKin[0] ?? null;
  const clientLargePhoto = client.photoFullUrl ?? client.photoUrl;
  const ledgerHref = `/reports/client-ledger?clientId=${client.id}` as Route;

  const clientAgreementOptions = React.useMemo(
    () =>
      profile.agreements.map((a) => ({
        id: a.id,
        agreementNo: a.agreementNo,
        unitDisplay: a.unitCode,
        hasSignedCopy: a.hasSignedCopy,
        signedFileName: a.signedFileName,
      })),
    [profile.agreements],
  );

  const clientAgreementCandidates = React.useMemo(() => {
    const existingBookingIds = new Set(
      profile.agreements.map((a) => a.bookingId).filter(Boolean),
    );
    const existingSaleIds = new Set(
      profile.agreements.map((a) => a.saleId).filter(Boolean),
    );
    const bookingCandidates = profile.bookings
      .filter(
        (b) =>
          (b.status === "ACTIVE" || b.status === "COMPLETED") &&
          !existingBookingIds.has(b.id),
      )
      .map((b) => ({
        kind: "BOOKING" as const,
        id: b.id,
        refNo: b.bookingNo,
        unitDisplay: b.unitCode,
      }));
    const saleCandidates = profile.sales
      .filter((s) => s.status === "ACTIVE" && !s.bookingId && !existingSaleIds.has(s.id))
      .map((s) => ({
        kind: "SALE" as const,
        id: s.id,
        refNo: s.applicationFormNo || s.registrationNo,
        unitDisplay: s.unitCode,
      }));
    return [...bookingCandidates, ...saleCandidates];
  }, [profile.agreements, profile.bookings, profile.sales]);

  const canUploadSignedAgreement =
    canManageAgreements &&
    (clientAgreementOptions.length > 0 || clientAgreementCandidates.length > 0);

  function openAgreementUpload(agreementId: string | null = null) {
    setUploadTargetAgreementId(agreementId);
    setUploadAgreementOpen(true);
  }

  return (
    <div className="space-y-6">
      <BreadcrumbSet parent={["Sales", "Customers"]} current={fullName} />

      {/* Top Back Bar + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={"/customers" as Route}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft weight="light" className="size-4" />
          Back to Customers
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {canRecordPayment && profile.activeBookingSchedules.length > 0 && (
            <Button size="sm" onClick={() => openPaymentForBookingId()}>
              <CurrencyCircleDollar weight="light" className="size-4" />
              Record Payment
            </Button>
          )}
          {canCreateInvoice && (
            <Button
              variant="secondary"
              size="sm"
              disabled={profile.activeBookingSchedules.length === 0}
              title={
                profile.activeBookingSchedules.length === 0
                  ? "No active bookings available to invoice"
                  : "Create an invoice for an active booking"
              }
              onClick={openCreateInvoice}
            >
              <FileText weight="light" className="size-4" />
              Create Invoice
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setTransferOpen(true)}>
            <ArrowsLeftRight weight="light" className="size-4" />
            Transfer Unit
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm">
                <Printer weight="light" className="size-4" />
                Full Ledger
                <CaretDown weight="light" className="size-3.5 text-ink-muted" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem asChild>
                <a
                  href={`/api/documents/client-ledger/${client.id}/pdf?mode=print&variant=full${ledgerView.activeUnitId ? `&unitId=${ledgerView.activeUnitId}` : ""}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Printer weight="light" className="size-4 text-ink-muted" />
                  Print Full Ledger
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a
                  href={`/api/documents/client-ledger/${client.id}/pdf?mode=print&variant=short${ledgerView.activeUnitId ? `&unitId=${ledgerView.activeUnitId}` : ""}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <FileText weight="light" className="size-4 text-ink-muted" />
                  Print Statement
                </a>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link
                  href={
                    (ledgerView.activeUnitId
                      ? `/reports/client-ledger?clientId=${client.id}&unitId=${ledgerView.activeUnitId}`
                      : ledgerHref) as Route
                  }
                >
                  <ArrowSquareOut weight="light" className="size-4 text-ink-muted" />
                  Open Full Ledger
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canEdit && (
            <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
              <PencilSimple weight="light" className="size-4" />
              Edit Client
            </Button>
          )}
        </div>
      </div>

      {/* 1. TOP SECTION: Client Profile Details + Big Picture in Corner */}
      <div className="overflow-hidden rounded-[12px] border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-6">
        <div className="flex flex-col-reverse justify-between gap-6 md:flex-row md:items-start">
          {/* Client Details */}
          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-semibold tracking-tight text-ink">
                  {fullName}
                </h1>
                {summary.overdueCount > 0 ? (
                  <Badge tone="bad">{summary.overdueCount} Overdue</Badge>
                ) : (
                  <Badge tone="available">Up to date</Badge>
                )}
              </div>
              <p className="mt-0.5 text-[13.5px] text-ink-muted">
                {client.relationPrefix} {client.relationName}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-x-8 gap-y-2.5 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex items-center gap-2 text-ink">
                <IdentificationCard
                  weight="light"
                  className="size-4 shrink-0 text-ink-muted"
                />
                <span className="text-ink-muted">CNIC:</span>
                <span className="font-medium tabular-nums">{client.cnic}</span>
              </div>

              <div className="flex items-center gap-2 text-ink">
                <Phone weight="light" className="size-4 shrink-0 text-ink-muted" />
                <span className="text-ink-muted">Phone:</span>
                <span className="font-medium tabular-nums">{client.phone}</span>
              </div>

              {client.mobile2 && (
                <div className="flex items-center gap-2 text-ink">
                  <Phone weight="light" className="size-4 shrink-0 text-ink-muted" />
                  <span className="text-ink-muted">Mobile 2:</span>
                  <span className="font-medium tabular-nums">{client.mobile2}</span>
                </div>
              )}

              {client.phoneOffice && (
                <div className="flex items-center gap-2 text-ink">
                  <Phone weight="light" className="size-4 shrink-0 text-ink-muted" />
                  <span className="text-ink-muted">Office:</span>
                  <span className="font-medium tabular-nums">{client.phoneOffice}</span>
                </div>
              )}

              {client.phoneRes && (
                <div className="flex items-center gap-2 text-ink">
                  <Phone weight="light" className="size-4 shrink-0 text-ink-muted" />
                  <span className="text-ink-muted">Res:</span>
                  <span className="font-medium tabular-nums">{client.phoneRes}</span>
                </div>
              )}

              <div className="flex items-center gap-2 text-ink">
                <EnvelopeSimple
                  weight="light"
                  className="size-4 shrink-0 text-ink-muted"
                />
                <span className="text-ink-muted">Email:</span>
                <span className="truncate font-medium">{client.email || "—"}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 text-[13px] sm:grid-cols-2">
              <div className="flex items-start gap-2">
                <MapPin
                  weight="light"
                  className="mt-0.5 size-4 shrink-0 text-ink-muted"
                />
                <div>
                  <p className="text-[11.5px] font-medium text-ink-muted">Home Address</p>
                  <p className="text-ink">{client.homeAddress}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <MapPin
                  weight="light"
                  className="mt-0.5 size-4 shrink-0 text-ink-muted"
                />
                <div>
                  <p className="text-[11.5px] font-medium text-ink-muted">
                    Postal Address
                  </p>
                  <p className="text-ink">{client.postalAddress || client.homeAddress}</p>
                </div>
              </div>
            </div>

            {primaryKin && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-[8px] border border-line bg-subtle/50 px-3.5 py-2.5 text-[12.5px]">
                <span className="font-semibold text-ink">Next of Kin:</span>
                <span className="text-ink">
                  {primaryKin.name} ({primaryKin.relation})
                </span>
                {primaryKin.cnic && (
                  <span className="text-ink-muted tabular-nums">
                    CNIC:{" "}
                    <strong className="font-medium text-ink">{primaryKin.cnic}</strong>
                  </span>
                )}
                <span className="text-ink-muted tabular-nums">
                  Phone:{" "}
                  <strong className="font-medium text-ink">{primaryKin.phone}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Big Picture in the Corner */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => clientLargePhoto && setPhotoZoomOpen(true)}
              disabled={!clientLargePhoto}
              className={cn(
                "group relative flex h-44 w-36 flex-col items-center justify-center overflow-hidden rounded-[12px] border border-border bg-subtle shadow-sm transition-shadow",
                clientLargePhoto && "cursor-pointer hover:shadow-md",
              )}
              title={
                clientLargePhoto ? "Click to enlarge photo" : "No client photo uploaded"
              }
            >
              {clientLargePhoto ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={clientLargePhoto}
                    alt={fullName}
                    className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1 text-center text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                    View full photo
                  </span>
                </>
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-ink-muted">
                  <User weight="light" className="size-10" />
                  <span className="text-[12px] font-semibold">
                    {getInitials(fullName)}
                  </span>
                  <span className="text-[10.5px]">No photo</span>
                </div>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <StatStrip columns={5}>
        <StatCell
          label="Associated Units"
          value={String(summary.totalUnits)}
          subLine={`${summary.activeUnits} active`}
        />
        <StatCell
          label="Portfolio Value"
          value={formatPkr(summary.totalValue)}
          prefixRs
        />
        <StatCell label="Total Paid" value={formatPkr(summary.totalPaid)} prefixRs />
        <StatCell
          label="Outstanding Balance"
          value={formatPkr(summary.outstandingBalance)}
          prefixRs
        />
        <StatCell
          label="Overdue Amount"
          value={formatPkr(summary.overdueAmount)}
          prefixRs
          valueClassName={summary.overdueCount > 0 ? "text-danger" : undefined}
          subLine={
            summary.overdueCount > 0
              ? `${summary.overdueCount} overdue · ${summary.upcomingCount} upcoming`
              : `${summary.upcomingCount} upcoming`
          }
        />
      </StatStrip>

      {/* 2. ASSOCIATED UNITS SECTION (Directly Below Profile Details) */}
      <Panel
        title="Associated Units"
        hint={`${profile.associatedUnits.length} ${profile.associatedUnits.length === 1 ? "unit" : "units"} linked to this client`}
      >
        {profile.associatedUnits.length === 0 ? (
          <EmptyState
            title="No associated units"
            description="This client has no reserved, booked, or sold units yet."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {profile.associatedUnits.map((unit) => (
              <div
                key={unit.unitId}
                className="flex flex-col justify-between gap-3 rounded-[10px] border border-line bg-surface p-4 transition-colors hover:border-border"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/units/${unit.unitId}` as Route}
                        className="unit-code inline-flex items-center gap-1 text-[15px] font-semibold text-ink hover:text-primary"
                      >
                        {unit.unitCode}
                        <ArrowUpRight
                          weight="light"
                          className="size-3.5 text-ink-muted"
                        />
                      </Link>
                      <p className="text-[12px] text-ink-muted">
                        {unit.floorName} · {unit.blockName} · {unit.categoryName}
                      </p>
                    </div>
                    <UnitStatusBadge status={unit.unitStatus} />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
                    <span>
                      Area:{" "}
                      <strong className="font-medium text-ink tabular-nums">
                        {unit.grossAreaSqft ?? unit.netAreaSqft} sq ft
                      </strong>
                    </span>
                    <Pill>{unit.relationshipLabel}</Pill>
                  </div>
                </div>

                <div className="space-y-2 border-t border-line pt-3">
                  <div className="grid grid-cols-3 gap-2 text-[12px]">
                    <div>
                      <p className="text-[11px] text-ink-muted">Price</p>
                      <p className="font-medium text-ink tabular-nums">
                        {formatPkr(unit.totalPrice)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-ink-muted">Paid</p>
                      <p className="font-medium text-ink tabular-nums">
                        {formatPkr(unit.paidAmount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-ink-muted">Balance</p>
                      <p className="font-medium text-ink tabular-nums">
                        {formatPkr(unit.balance)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      asChild
                      variant="secondary"
                      size="sm"
                      className="h-7 text-[12px]"
                    >
                      <Link href={unit.primaryHref as Route}>Open Record</Link>
                    </Button>
                    <Button asChild variant="ghost" size="sm" className="h-7 text-[12px]">
                      <Link href={`/units/${unit.unitId}` as Route}>Unit Details</Link>
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* 3. TOP INSTALLMENTS SPOTLIGHT: Overdue & Upcoming */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Overdue Installments */}
        <Panel
          title="Overdue Installments"
          hint={
            profile.overdueInstallments.length > 0
              ? `${profile.overdueInstallments.length} overdue · ${formatPkr(summary.overdueAmount)}`
              : "No overdue installments"
          }
          actions={
            canRecordPayment && profile.overdueInstallments.length > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  openPaymentForBookingId(profile.overdueInstallments[0]?.bookingId)
                }
              >
                Record Payment
              </Button>
            ) : undefined
          }
        >
          {profile.overdueInstallments.length === 0 ? (
            <div className="flex items-center gap-2.5 py-4 text-[13px] text-ink-muted">
              <CheckCircle weight="light" className="size-5 text-available" />
              All due installments are settled.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {profile.overdueInstallments.slice(0, 6).map((inst) => (
                <div
                  key={inst.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/bookings/${inst.bookingId}` as Route}
                        className="unit-code font-semibold text-ink hover:text-primary"
                      >
                        {inst.unitCode}
                      </Link>
                      <span className="truncate text-ink">
                        {inst.label || `Installment #${inst.seq}`}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-ink-muted">
                      Due {formatKarachiDate(inst.dueDate)} ·{" "}
                      <span className="text-danger font-medium tabular-nums">
                        {inst.daysOverdue}d overdue
                      </span>
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-danger font-semibold">
                      {formatPkr(inst.remainingAmount)}
                    </p>
                    <p className="text-[11.5px] text-ink-muted">{inst.bookingNo}</p>
                  </div>
                </div>
              ))}
              {profile.overdueInstallments.length > 6 && (
                <p className="pt-2.5 text-[12px] text-ink-muted">
                  Showing 6 of {profile.overdueInstallments.length} overdue installments.
                  See the Installments tab below for the full list.
                </p>
              )}
            </div>
          )}
        </Panel>

        {/* Upcoming Installments */}
        <Panel
          title="Upcoming Installments"
          hint={
            profile.upcomingInstallments.length > 0
              ? `${profile.upcomingInstallments.length} scheduled ahead`
              : "No upcoming installments"
          }
        >
          {profile.upcomingInstallments.length === 0 ? (
            <div className="flex items-center gap-2.5 py-4 text-[13px] text-ink-muted">
              <CalendarDots weight="light" className="size-5 text-ink-muted" />
              No upcoming installments scheduled.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {profile.upcomingInstallments.slice(0, 6).map((inst) => (
                <div
                  key={inst.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/bookings/${inst.bookingId}` as Route}
                        className="unit-code font-semibold text-ink hover:text-primary"
                      >
                        {inst.unitCode}
                      </Link>
                      <span className="truncate text-ink">
                        {inst.label || `Installment #${inst.seq}`}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-ink-muted">
                      Due {formatKarachiDate(inst.dueDate)} · {inst.bookingNo}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="font-semibold text-ink">
                      {formatPkr(inst.remainingAmount)}
                    </p>
                    {parseDecimal(inst.paidAmount) > 0n && (
                      <p className="text-[11.5px] text-ink-muted">
                        Paid {formatPkr(inst.paidAmount)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
              {profile.upcomingInstallments.length > 6 && (
                <p className="pt-2.5 text-[12px] text-ink-muted">
                  Showing next 6 of {profile.upcomingInstallments.length} upcoming
                  installments.
                </p>
              )}
            </div>
          )}
        </Panel>
      </div>

      {/* 4. ALL CLIENT MODULES (Tabbed Sections) */}
      <Panel
        title="Client Modules"
        hint="Installments, invoices, receipts, bookings, reservations, sold units, agreements, ledger & documents"
      >
        <Tabs defaultValue="installments">
          <TabsList>
            <TabsTrigger value="installments" count={profile.allInstallments.length}>
              Installments
            </TabsTrigger>
            <TabsTrigger value="invoices" count={profile.invoices.length}>
              Invoices
            </TabsTrigger>
            <TabsTrigger value="receipts" count={profile.paymentsAndReceipts.length}>
              Receipts
            </TabsTrigger>
            <TabsTrigger value="bookings" count={profile.bookings.length}>
              Bookings
            </TabsTrigger>
            <TabsTrigger value="reservations" count={profile.reservations.length}>
              Reservations
            </TabsTrigger>
            <TabsTrigger value="sold" count={profile.sales.length}>
              Sold Units
            </TabsTrigger>
            <TabsTrigger value="agreements" count={profile.agreements.length}>
              Agreements
            </TabsTrigger>
            <TabsTrigger value="ledger">Statement / Ledger</TabsTrigger>
            <TabsTrigger value="documents" count={profile.documents.length}>
              Documents
            </TabsTrigger>
          </TabsList>

          {/* TAB: Installments */}
          <TabsContent value="installments">
            <CustomerInstallmentsTab
              allInstallments={profile.allInstallments}
              bookings={profile.bookings}
              hasActiveBookings={profile.activeBookingSchedules.length > 0}
              clientName={fullName}
              clientPhone={client.phone}
              canRecordPayment={canRecordPayment}
              canCreateInvoice={canCreateInvoice}
              onRecordPayment={openPaymentForBookingId}
              onOpenVoucher={setVoucherTarget}
            />
          </TabsContent>

          {/* TAB: Invoices */}
          <TabsContent value="invoices" className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-ink-muted">
                Click any invoice to preview, print, or share PDF.
              </p>
            </div>
            {profile.invoices.length === 0 ? (
              <EmptyState
                title="No invoices"
                description="No invoices have been issued for this client yet."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
                      <th className="px-3 py-2">Invoice No.</th>
                      <th className="px-3 py-2">Unit</th>
                      <th className="px-3 py-2">Title / Category</th>
                      <th className="px-3 py-2">Issue / Due</th>
                      <th className="px-3 py-2 text-right">Amount Due</th>
                      <th className="px-3 py-2 text-right">Status</th>
                      <th className="px-3 py-2 text-right">Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {profile.invoices.map((inv) => {
                      const openInvoice = () =>
                        setVoucherTarget({
                          kind: "INVOICE",
                          id: inv.id,
                          voucherNo: inv.invoiceNo,
                          title: inv.title,
                          amountPkr: inv.amountDue,
                          clientName: fullName,
                          clientPhone: client.phone,
                          unitCode: inv.unitCode,
                          dueDate: new Date(inv.dueDate).toISOString(),
                        });
                      return (
                        <tr key={inv.id} className="hover:bg-subtle/50">
                          <td className="px-3 py-2 tabular-nums">
                            <button
                              type="button"
                              onClick={openInvoice}
                              className="cursor-pointer font-medium text-primary hover:underline"
                            >
                              {inv.invoiceNo}
                            </button>
                          </td>
                          <td className="unit-code px-3 py-2 font-medium text-ink">
                            {inv.unitCode}
                          </td>
                          <td className="px-3 py-2 text-ink">
                            {inv.title}{" "}
                            <span className="text-[11.5px] text-ink-muted">
                              ({inv.category})
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[12px] text-ink-muted tabular-nums">
                            {formatKarachiDate(inv.issueDate)} →{" "}
                            {formatKarachiDate(inv.dueDate)}
                          </td>
                          <td className="px-3 py-2 text-right font-medium tabular-nums">
                            {formatPkr(inv.amountDue)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Badge tone={statusBadgeTone(inv.status)}>{inv.status}</Badge>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="h-7 gap-1 px-2 text-[12px]"
                              onClick={openInvoice}
                            >
                              <Printer weight="light" className="size-3.5" />
                              Print
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* TAB: Receipts */}
          <TabsContent value="receipts" className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-ink-muted">
                Click any receipt to preview, print, or download PDF.
              </p>
            </div>
            {profile.paymentsAndReceipts.length === 0 ? (
              <EmptyState
                title="No receipts"
                description="No payments or receipts have been recorded for this client yet."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
                      <th className="px-3 py-2">Receipt No.</th>
                      <th className="px-3 py-2">Unit</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Method</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Status</th>
                      <th className="px-3 py-2 text-right">Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {profile.paymentsAndReceipts.map((rec) => {
                      const canPrintVoucher = Boolean(
                        rec.voucherSource && rec.voucherId && !rec.isVoided,
                      );
                      const openReceipt = () => {
                        if (!rec.voucherSource || !rec.voucherId) return;
                        setVoucherTarget({
                          kind: "RECEIPT",
                          source: rec.voucherSource,
                          id: rec.voucherId,
                          voucherNo: rec.receiptNo,
                          title: rec.category,
                          amountPkr: rec.amount,
                          clientName: fullName,
                          clientPhone: client.phone,
                          unitCode: rec.unitCode,
                        });
                      };
                      return (
                        <tr
                          key={`${rec.source}-${rec.id}`}
                          className={cn(
                            "hover:bg-subtle/50",
                            rec.isVoided && "opacity-60",
                          )}
                        >
                          <td className="px-3 py-2 tabular-nums">
                            {canPrintVoucher ? (
                              <button
                                type="button"
                                onClick={openReceipt}
                                className="cursor-pointer font-medium text-primary hover:underline"
                              >
                                {rec.receiptNo}
                              </button>
                            ) : (
                              <span className="font-medium text-ink">
                                {rec.receiptNo}
                              </span>
                            )}
                          </td>
                          <td className="unit-code px-3 py-2 font-medium text-ink">
                            {rec.unitCode}
                          </td>
                          <td className="px-3 py-2 text-ink">{rec.category}</td>
                          <td className="px-3 py-2 text-ink-muted">
                            {rec.method ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-ink-muted tabular-nums">
                            {formatKarachiDate(rec.paidAt)}
                          </td>
                          <td className="px-3 py-2 text-right font-medium tabular-nums">
                            {formatPkr(rec.amount)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {rec.isVoided ? (
                              <Badge tone="bad">Voided</Badge>
                            ) : (
                              <Badge tone="available">Paid</Badge>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {canPrintVoucher ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="h-7 gap-1 px-2 text-[12px]"
                                onClick={openReceipt}
                              >
                                <Printer weight="light" className="size-3.5" />
                                Print
                              </Button>
                            ) : (
                              <span className="text-[12px] text-ink-muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* TAB: Bookings */}
          <TabsContent value="bookings">
            {profile.bookings.length === 0 ? (
              <EmptyState
                title="No bookings"
                description="This client does not have any bookings."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
                      <th className="px-3 py-2.5">Booking No.</th>
                      <th className="px-3 py-2.5">Unit</th>
                      <th className="px-3 py-2.5">Plan</th>
                      <th className="px-3 py-2.5 text-right">Net Price</th>
                      <th className="px-3 py-2.5 text-right">Paid</th>
                      <th className="px-3 py-2.5 text-right">Balance</th>
                      <th className="px-3 py-2.5 text-right">Status</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {profile.bookings.map((b) => (
                      <tr key={b.id} className="hover:bg-subtle/50">
                        <td className="px-3 py-2.5">
                          <Link
                            href={`/bookings/${b.id}` as Route}
                            className="font-medium text-primary hover:underline"
                          >
                            {b.bookingNo}
                          </Link>
                          <p className="text-[11.5px] text-ink-muted">
                            Started {formatKarachiDate(b.startDate)}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="unit-code font-medium text-ink">
                            {b.unitCode}
                          </span>
                          <p className="text-[11.5px] text-ink-muted">{b.floorName}</p>
                        </td>
                        <td className="px-3 py-2.5 text-ink-muted">
                          {b.plan} ({b.installmentCount})
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatPkr(b.netPrice)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatPkr(b.paidTotal)}{" "}
                          <span className="text-[11.5px] text-ink-muted">
                            ({b.paidPercent}%)
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {formatPkr(b.balance)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Badge tone={statusBadgeTone(b.status)}>{b.status}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {canRecordPayment && b.status === "ACTIVE" ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="h-7 px-2.5 text-[12px]"
                              onClick={() => openPaymentForBookingId(b.id)}
                            >
                              Pay
                            </Button>
                          ) : (
                            <Link
                              href={`/bookings/${b.id}` as Route}
                              className="text-[12.5px] font-medium text-primary hover:underline"
                            >
                              View
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* TAB: Reservations */}
          <TabsContent value="reservations">
            {profile.reservations.length === 0 ? (
              <EmptyState
                title="No reservations"
                description="This client does not have any reservations."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
                      <th className="px-3 py-2.5">Unit</th>
                      <th className="px-3 py-2.5">Start / Expires</th>
                      <th className="px-3 py-2.5 text-right">Token Paid</th>
                      <th className="px-3 py-2.5 text-right">Target Down Payment</th>
                      <th className="px-3 py-2.5 text-right">Status</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {profile.reservations.map((r) => (
                      <tr key={r.id} className="hover:bg-subtle/50">
                        <td className="px-3 py-2.5">
                          <span className="unit-code font-medium text-ink">
                            {r.unitCode}
                          </span>
                          <p className="text-[11.5px] text-ink-muted">{r.floorName}</p>
                        </td>
                        <td className="px-3 py-2.5 text-[12.5px] text-ink-muted tabular-nums">
                          {formatKarachiDate(r.startAt)} →{" "}
                          {formatKarachiDate(r.expiresAt)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {formatPkr(r.tokenAmount)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {r.targetDownPayment ? formatPkr(r.targetDownPayment) : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Badge tone={statusBadgeTone(r.status)}>{r.status}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Link
                            href={`/reservations/${r.id}` as Route}
                            className="text-[12.5px] font-medium text-primary hover:underline"
                          >
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* TAB: Sold Units */}
          <TabsContent value="sold">
            {profile.sales.length === 0 ? (
              <EmptyState
                title="No sold units"
                description="This client has no completed or direct sales yet."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
                      <th className="px-3 py-2.5">Unit</th>
                      <th className="px-3 py-2.5">Registration No.</th>
                      <th className="px-3 py-2.5">Sold Date</th>
                      <th className="px-3 py-2.5 text-right">Sale Price</th>
                      <th className="px-3 py-2.5 text-right">Status</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {profile.sales.map((s) => (
                      <tr key={s.id} className="hover:bg-subtle/50">
                        <td className="px-3 py-2.5">
                          <span className="unit-code font-medium text-ink">
                            {s.unitCode}
                          </span>
                          <p className="text-[11.5px] text-ink-muted">{s.floorName}</p>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-ink tabular-nums">
                          {s.registrationNo}
                        </td>
                        <td className="px-3 py-2.5 text-ink-muted tabular-nums">
                          {formatKarachiDate(s.soldAt)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {formatPkr(s.salePrice)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Badge tone={statusBadgeTone(s.status)}>{s.status}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Link
                            href={`/sold/${s.id}` as Route}
                            className="text-[12.5px] font-medium text-primary hover:underline"
                          >
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* TAB: Agreements */}
          <TabsContent value="agreements" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-ink-muted">
                Sale &amp; Purchase Agreements linked to this client&apos;s units.
              </p>
              {canUploadSignedAgreement && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openAgreementUpload(null)}
                >
                  <UploadSimple weight="light" className="size-4" />
                  Upload Signed Agreement
                </Button>
              )}
            </div>

            {profile.agreements.length === 0 ? (
              <EmptyState
                title="No agreements"
                description="No sale or booking agreements have been generated for this client yet."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
                      <th className="px-3 py-2.5">Agreement No.</th>
                      <th className="px-3 py-2.5">Unit</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Signed Copy</th>
                      <th className="px-3 py-2.5 text-right">Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {profile.agreements.map((a) => (
                      <tr key={a.id} className="hover:bg-subtle/50">
                        <td className="px-3 py-2.5">
                          <Link
                            href={`/agreements/${a.id}` as Route}
                            className="font-medium text-primary hover:underline"
                          >
                            {a.agreementNo}
                          </Link>
                        </td>
                        <td className="unit-code px-3 py-2.5 font-medium text-ink">
                          {a.unitCode}
                        </td>
                        <td className="px-3 py-2.5 text-ink-muted tabular-nums">
                          {formatKarachiDate(a.agreementDate)}
                        </td>
                        <td className="px-3 py-2.5 text-ink-muted">
                          {a.signedFileName ?? "Not uploaded"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {a.signedDownloadUrl && (
                              <Button variant="secondary" size="sm" asChild>
                                <a
                                  href={a.signedDownloadUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  View Signed
                                  <ArrowSquareOut weight="light" className="size-3.5" />
                                </a>
                              </Button>
                            )}
                            {canManageAgreements && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => openAgreementUpload(a.id)}
                              >
                                <UploadSimple weight="light" className="size-3.5" />
                                {a.hasSignedCopy ? "Replace" : "Upload Signed"}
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
          </TabsContent>

          {/* TAB: Statement / Ledger */}
          <TabsContent value="ledger" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-ink-muted">
                {ledgerUnitFilter === "ALL"
                  ? "Payment history and balance across all units. Pick a unit below to see its individual balance."
                  : "Payment history and running balance for the selected unit."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {ledgerView.activeUnitId && (
                  <Button asChild variant="secondary" size="sm">
                    <a
                      href={`/api/documents/client-ledger/${client.id}/pdf?mode=print&variant=short&unitId=${ledgerView.activeUnitId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Printer weight="light" className="size-4" />
                      Print Statement
                    </a>
                  </Button>
                )}
                <Button asChild variant="secondary" size="sm">
                  <Link
                    href={
                      (ledgerView.activeUnitId
                        ? `/reports/client-ledger?clientId=${client.id}&unitId=${ledgerView.activeUnitId}`
                        : ledgerHref) as Route
                    }
                  >
                    <Printer weight="light" className="size-4" />
                    Open Full Ledger
                  </Link>
                </Button>
              </div>
            </div>

            {/* Per-unit filter pills when client has multiple units */}
            {profile.associatedUnits.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLedgerUnitFilter("ALL")}
                  className={cn(
                    "cursor-pointer rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-colors",
                    ledgerUnitFilter === "ALL"
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface text-ink-muted hover:text-ink",
                  )}
                >
                  All Units ({profile.associatedUnits.length})
                </button>
                {profile.associatedUnits.map((u) => {
                  const isPaidOff = parseDecimal(u.balance) <= 0n;
                  const active = ledgerUnitFilter === u.unitId;
                  return (
                    <button
                      key={u.unitId}
                      type="button"
                      onClick={() => setLedgerUnitFilter(u.unitId)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-colors",
                        active
                          ? "border-primary bg-primary text-white"
                          : "border-border bg-surface text-ink-muted hover:text-ink",
                      )}
                    >
                      <span className="unit-code">{u.unitCode}</span>
                      <span
                        className={cn(
                          "text-[11px] tabular-nums",
                          active
                            ? "text-white/85"
                            : isPaidOff
                              ? "text-available"
                              : "text-ink-muted",
                        )}
                      >
                        {isPaidOff ? "Paid Off" : `${formatPkr(u.balance)} left`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {!profile.ledger || ledgerView.entries.length === 0 ? (
              <EmptyState
                title="No ledger entries"
                description="Financial entries will appear here once transactions are recorded."
              />
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-6 rounded-[8px] border border-line bg-subtle/50 px-4 py-2.5 text-[12.5px] tabular-nums">
                  <span>
                    Total Billed:{" "}
                    <strong className="font-semibold text-ink">
                      {formatPkr(ledgerView.totalBilledPkr)}
                    </strong>
                  </span>
                  <span>
                    Total Paid:{" "}
                    <strong className="font-semibold text-available">
                      {formatPkr(ledgerView.totalPaidPkr)}
                    </strong>
                  </span>
                  <span>
                    Remaining Balance:{" "}
                    {ledgerView.remainingPaisa <= 0n ? (
                      <strong className="font-semibold text-available">
                        Rs 0 (Paid Off)
                      </strong>
                    ) : (
                      <strong className="font-semibold text-primary">
                        {formatPkr(ledgerView.remainingPkr)}
                      </strong>
                    )}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-line text-[11.5px] font-semibold text-ink-muted uppercase">
                        <th className="px-3 py-2.5">Date</th>
                        <th className="px-3 py-2.5">Unit</th>
                        <th className="px-3 py-2.5">Transaction</th>
                        <th className="px-3 py-2.5">Receipt #</th>
                        <th className="px-3 py-2.5 text-right">Billed</th>
                        <th className="px-3 py-2.5 text-right">Paid</th>
                        <th className="px-3 py-2.5 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {ledgerView.entries.map((entry, idx) => (
                        <tr
                          key={`${entry.receiptNo ?? "row"}-${idx}`}
                          className="hover:bg-subtle/50"
                        >
                          <td className="px-3 py-2.5 whitespace-nowrap text-ink-muted tabular-nums">
                            {formatKarachiDate(entry.date)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {entry.unitCode ? (
                              <Badge tone="neutral" showDot={false} className="unit-code">
                                {entry.unitCode}
                              </Badge>
                            ) : (
                              <span className="text-ink-muted">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-medium text-ink">
                              {entry.entryType || entry.description}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-ink-muted tabular-nums">
                            {entry.receiptNo ?? "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                            {entry.billedPaisa > 0n ? formatPkr(entry.debitPkr) : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium whitespace-nowrap text-available tabular-nums">
                            {entry.paidPaisa > 0n ? formatPkr(entry.creditPkr) : "—"}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums",
                              entry.balancePaisa <= 0n ? "text-available" : "text-ink",
                            )}
                          >
                            {entry.balancePaisa <= 0n
                              ? "Rs 0"
                              : formatPkr(entry.runningBalancePkr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </TabsContent>

          {/* TAB: Documents */}
          <TabsContent value="documents">
            <DocumentsSection
              clientId={client.id}
              kinId={primaryKin?.id ?? null}
              documents={profile.documents}
              initialUrls={profile.documentUrls}
              urlKey={`customer-${client.id}`}
              role={role}
              replacePermission="bookings.create"
            />
          </TabsContent>
        </Tabs>
      </Panel>

      {/* Lightbox Dialog for Big Client Photo */}
      <Dialog open={photoZoomOpen} onOpenChange={setPhotoZoomOpen}>
        <DialogContent className="max-w-xl rounded-[16px] p-3">
          {clientLargePhoto && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={clientLargePhoto}
              alt={fullName}
              className="max-h-[80vh] w-full rounded-[10px] object-contain"
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Admin-only Edit Client Dialog */}
      {canEdit && editOpen && (
        <EditCustomerDialog
          key={`${client.id}-${new Date(client.updatedAt).getTime()}`}
          open={editOpen}
          onOpenChange={setEditOpen}
          client={client}
        />
      )}

      {/* Upload Scanned Signed Agreement Dialog */}
      {canUploadSignedAgreement && (
        <UploadSignedAgreementDialog
          open={uploadAgreementOpen}
          onOpenChange={setUploadAgreementOpen}
          agreements={clientAgreementOptions}
          candidates={clientAgreementCandidates}
          initialAgreementId={uploadTargetAgreementId}
        />
      )}

      {/* Direct Invoice / Receipt PDF Preview & Print Dialog */}
      <VoucherPreviewDialog
        open={Boolean(voucherTarget)}
        target={voucherTarget}
        onOpenChange={(open) => {
          if (!open) setVoucherTarget(null);
        }}
        defaultCopyMode={voucherTarget?.kind === "INVOICE" ? "client" : "dual"}
      />

      {/* Booking Selector Dialog when Client Has Multiple Active Bookings */}
      <Dialog
        open={Boolean(bookingPickerMode)}
        onOpenChange={(open) => {
          if (!open) setBookingPickerMode(null);
        }}
      >
        <DialogContent className="max-w-md rounded-[16px]">
          <DialogHeader>
            <DialogTitle>
              {bookingPickerMode === "invoice"
                ? "Select Booking to Invoice"
                : "Select Booking to Pay"}
            </DialogTitle>
            <DialogDescription>
              {bookingPickerMode === "invoice"
                ? "Choose which active booking you want to create an invoice for."
                : "Choose which active booking you want to record a payment for."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 pt-1">
            {profile.activeBookingSchedules.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  const mode = bookingPickerMode;
                  setBookingPickerMode(null);
                  if (mode === "invoice") {
                    setInvoiceBookingId(b.id);
                  } else {
                    setPaymentTarget({ booking: b });
                  }
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-[10px] border border-border bg-surface px-3.5 py-2.5 text-left transition-colors hover:border-primary hover:bg-subtle/50"
              >
                <div>
                  <p className="font-medium text-ink">
                    <span className="unit-code">{b.unit.unitCode}</span> · {b.bookingNo}
                  </p>
                  <p className="text-[12px] text-ink-muted">{b.unit.floorName}</p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="text-[13px] font-semibold text-ink">
                    {formatPkr(b.balance)}
                  </p>
                  <p className="text-[11px] text-ink-muted">Balance</p>
                </div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Inline Create Invoice Dialog */}
      {invoiceTargetBooking && (
        <CreateInvoiceDialog
          open={Boolean(invoiceTargetBooking)}
          onOpenChange={(open) => {
            if (!open) setInvoiceBookingId(null);
          }}
          bookingId={invoiceTargetBooking.id}
          bookingNo={invoiceTargetBooking.bookingNo}
          unitCode={invoiceTargetBooking.unitCode}
          clientName={client.fullName}
          clientPhone={client.phone}
          downPaymentRequired={invoiceTargetBooking.downPayment}
          paidTotal={invoiceTargetBooking.paidTotal}
          installments={invoiceTargetInstallments}
          onPreviewReady={setVoucherTarget}
          onCreated={() => {
            setInvoiceBookingId(null);
            router.refresh();
          }}
        />
      )}

      {/* Transfer Unit Dialog */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="max-w-md rounded-[16px]">
          <DialogHeader>
            <DialogTitle>Transfer Unit</DialogTitle>
            <DialogDescription>
              Unit transfer workflow is not yet configured. Active units currently held by{" "}
              {fullName} are listed below for reference.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 pt-1">
            {transferableUnits.length === 0 ? (
              <p className="rounded-[10px] border border-border bg-subtle/40 px-3.5 py-3 text-[13px] text-ink-muted">
                This client has no active units eligible for transfer.
              </p>
            ) : (
              transferableUnits.map((u) => (
                <div
                  key={u.unitId}
                  className="flex items-center justify-between rounded-[10px] border border-border bg-surface px-3.5 py-2.5"
                >
                  <div>
                    <p className="font-medium text-ink">
                      <span className="unit-code">{u.unitCode}</span> · {u.floorName}
                    </p>
                    <p className="text-[12px] text-ink-muted">{u.relationship}</p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-[13px] font-semibold text-ink">
                      {formatPkr(u.balance)}
                    </p>
                    <p className="text-[11px] text-ink-muted">Balance</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Inline Record Payment Dialog */}
      {paymentTarget && (
        <RecordPaymentDialog
          open={Boolean(paymentTarget)}
          onOpenChange={(open) => {
            if (!open) setPaymentTarget(null);
          }}
          booking={paymentTarget.booking}
          initialPreset={paymentTarget.preset}
          client={{
            fullName: client.fullName,
            cnic: client.cnic,
            phone: client.phone,
          }}
          onPaymentSuccess={(receipt) => {
            setPaymentTarget(null);
            setReceiptData(receipt);
            router.refresh();
          }}
        />
      )}

      {/* Printable Receipt Modal after Inline Payment */}
      <PaymentReceiptDialog
        open={Boolean(receiptData)}
        onOpenChange={(open) => {
          if (!open) setReceiptData(null);
        }}
        receipt={receiptData}
      />
    </div>
  );
}
