"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Printer,
  DownloadSimple,
  MagnifyingGlass,
  User,
  Buildings,
  FileText,
  ArrowRight,
  Warning,
  X,
} from "@phosphor-icons/react";
import { PageHeader } from "@/components/page-header";
import { Badge, Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatStrip, StatCell } from "@/components/ui/stat-strip";
import { Panel } from "@/components/ui/panel";
import { DefinitionList, DefinitionRow } from "@/components/ui/definition-list";
import { cn } from "@/lib/cn";
import { isDueDatePassed } from "@/lib/datetime";
import { formatPkr } from "@/lib/money";
import { reportPresets, type ReportPreset } from "../schema";
import type { ClientLedgerReportData, ClientLedgerScheduleRow } from "../queries";
import { OverdueNoticeDialog } from "./overdue-notice-dialog";
import { createInvoice } from "@/features/billing/actions";
import {
  VoucherPreviewDialog,
  type VoucherPreviewTarget,
} from "@/features/billing/components/voucher-preview-dialog";
import { toast } from "sonner";
import { searchLedgerClientsAction } from "../actions";
import { ReportTabs } from "./report-tabs";

export interface ClientLedgerScreenProps {
  ledgerData: ClientLedgerReportData | null;
  searchedClients: Array<{ id: string; fullName: string; cnic: string; phone: string }>;
  currentClientId?: string;
  currentUserName?: string | null;
}

const PRESET_LABELS: Record<ReportPreset, string> = {
  this_month: "This Month",
  last_month: "Last Month",
  this_quarter: "This Quarter",
  this_year: "This Year",
  custom: "Custom",
  all: "All Time",
};

function ProfileIdentityHeader({
  name,
  subtitle,
  photoUrl,
  alt,
}: {
  name: string;
  subtitle: string;
  photoUrl?: string | null;
  alt: string;
}) {
  return (
    <div className="mb-3 flex items-center gap-3.5 border-b border-line pb-4">
      <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-border bg-subtle">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt={alt} className="size-full object-cover" />
        ) : (
          <User weight="light" className="size-6 text-ink-muted" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14.5px] font-semibold text-ink">{name}</p>
        <p className="mt-0.5 truncate text-[12px] text-ink-muted">{subtitle}</p>
      </div>
    </div>
  );
}

function ClientAndKinPanels({
  client,
  nextOfKin,
}: {
  client: ClientLedgerReportData["client"];
  nextOfKin: ClientLedgerReportData["nextOfKin"];
}) {
  const clientFullName = `${client.title ? `${client.title} ` : ""}${client.fullName}`;
  const clientRelation =
    client.relationPrefix && client.relationName
      ? `${client.relationPrefix} ${client.relationName}`
      : client.relationName || "—";

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Panel
        title="Client Credentials"
        hint="Registered primary buyer"
        className="flex h-full flex-col"
        bodyClassName="flex flex-1 flex-col"
      >
        <ProfileIdentityHeader
          name={clientFullName}
          subtitle={clientRelation !== "—" ? clientRelation : "Registered primary buyer"}
          photoUrl={client.photoUrl}
          alt={clientFullName}
        />
        <DefinitionList>
          <DefinitionRow label="Full Name" value={clientFullName} />
          <DefinitionRow label="Relation Name" value={clientRelation} />
          <DefinitionRow label="CNIC" value={client.cnic} />
          <DefinitionRow label="Phone" value={client.phone} />
          <DefinitionRow label="Email" value={client.email || "—"} />
          <DefinitionRow label="Present Address" value={client.homeAddress} />
          <DefinitionRow
            label="Permanent Address"
            value={client.postalAddress || client.homeAddress}
          />
        </DefinitionList>
      </Panel>

      <Panel
        title="Nominee / Next of Kin Details"
        hint="Legal successor nominee"
        className="flex h-full flex-col"
        bodyClassName="flex flex-1 flex-col"
      >
        <ProfileIdentityHeader
          name={nextOfKin ? nextOfKin.name : "No Nominee Recorded"}
          subtitle={nextOfKin ? nextOfKin.relation : "Legal successor nominee"}
          photoUrl={nextOfKin?.photoUrl}
          alt={nextOfKin ? nextOfKin.name : "Nominee"}
        />
        {nextOfKin ? (
          <DefinitionList>
            <DefinitionRow label="Nominee Name" value={nextOfKin.name} />
            <DefinitionRow label="Relation" value={nextOfKin.relation} />
            <DefinitionRow label="Nominee CNIC" value={nextOfKin.cnic || "—"} />
            <DefinitionRow label="Phone" value={nextOfKin.phone} />
            <DefinitionRow label="Address" value={nextOfKin.address || "—"} />
          </DefinitionList>
        ) : (
          <div className="flex flex-1 items-center justify-center py-6">
            <p className="text-[12px] text-ink-muted">
              No nominee / next of kin recorded for this client.
            </p>
          </div>
        )}
      </Panel>
    </div>
  );
}

function formatDate(date: Date | string | null | undefined) {
  if (!date) return "—";
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return String(date);
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function computeScheduleRowsWithBalance(
  scheduleRows: NonNullable<ClientLedgerReportData["scheduleRows"]>,
  asOfDate: Date = new Date(),
) {
  let totalDue = 0;
  let totalPaid = 0;
  let runningBal = 0;

  const rows = scheduleRows.map((row) => {
    const dueAmt = Number(row.amountPkr) || 0;
    const statusUpper = row.status?.toUpperCase() || "";
    const isPaid = statusUpper === "PAID";
    const isCancelled = statusUpper === "CANCELLED";
    const isOverdue = statusUpper === "OVERDUE";
    const hasPaidAmt = row.paidAmountPkr && Number(row.paidAmountPkr) > 0;
    const paidAmt = hasPaidAmt ? Number(row.paidAmountPkr) : isPaid ? dueAmt : 0;

    totalDue += dueAmt;
    totalPaid += paidAmt;

    const duePassed =
      !isCancelled && (isOverdue || isDueDatePassed(row.dueDate, asOfDate));
    let balanceDue: number | null = null;
    if (!isCancelled && (duePassed || isPaid)) {
      runningBal = Math.max(0, runningBal + (dueAmt - paidAmt));
      balanceDue = runningBal;
    }

    return {
      ...row,
      dueAmt,
      paidAmt,
      hasPaidAmt,
      isPaid,
      balanceDue,
    };
  });

  return {
    rows,
    totalDue,
    totalPaid,
    totalBalanceDue: Math.max(0, totalDue - totalPaid),
  };
}

export function ClientLedgerScreen(props: ClientLedgerScreenProps) {
  return (
    <React.Suspense
      fallback={
        <div className="p-6 text-[13px] text-ink-muted">Loading client ledger…</div>
      }
    >
      <ClientLedgerScreenInner {...props} />
    </React.Suspense>
  );
}

function ClientLedgerScreenInner({
  ledgerData,
  searchedClients,
  currentClientId,
  currentUserName,
}: ClientLedgerScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const currentPreset = (searchParams.get("preset") as ReportPreset) || "all";
  const urlQ = searchParams.get("q") || "";
  const [searchVal, setSearchVal] = React.useState(urlQ);
  const [debouncedQ, setDebouncedQ] = React.useState(urlQ.trim());
  const [prevUrlQ, setPrevUrlQ] = React.useState(urlQ);
  const [searchFocused, setSearchFocused] = React.useState(false);
  const searchContainerRef = React.useRef<HTMLDivElement>(null);
  const [noticeDialogOpen, setNoticeDialogOpen] = React.useState(false);
  const [selectedNoticeRow, setSelectedNoticeRow] =
    React.useState<ClientLedgerScheduleRow | null>(null);
  const [creatingInvoice, setCreatingInvoice] = React.useState(false);
  const [invoicePreview, setInvoicePreview] = React.useState<VoucherPreviewTarget | null>(
    null,
  );

  if (urlQ !== prevUrlQ) {
    setPrevUrlQ(urlQ);
    setSearchVal(urlQ);
    setDebouncedQ(urlQ.trim());
  }

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchVal.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchVal]);

  React.useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const { data: liveSearchResults = [], isFetching: isSearchingClients } = useQuery({
    queryKey: ["client-ledger-search", debouncedQ],
    queryFn: () => searchLedgerClientsAction(debouncedQ),
    enabled: debouncedQ.length >= 2,
    staleTime: 30_000,
  });

  const showClientDropdown = searchFocused && debouncedQ.length >= 2;

  const activeUnitRow = ledgerData?.units.find(
    (u) => u.unitId === (ledgerData.selectedUnitId || ledgerData.units[0]?.unitId),
  );
  const activeBookingId = activeUnitRow?.bookingId || null;

  async function handleGenerateLedgerInvoice() {
    if (!activeBookingId || !ledgerData) return;
    setCreatingInvoice(true);
    try {
      const created = await createInvoice({
        bookingId: activeBookingId,
        mode: "CONSOLIDATED_DUE",
        includeSurcharge: true,
      });
      toast.success(`Invoice ${created.invoiceNo} generated!`);
      setInvoicePreview({
        kind: "INVOICE",
        id: created.id,
        voucherNo: created.invoiceNo,
        title: created.title,
        amountPkr: created.amountDue,
        clientName: ledgerData.client.fullName,
        clientPhone: ledgerData.client.phone,
        unitCode: activeUnitRow?.unitCode,
        dueDate: created.dueDate.toISOString(),
        stampLabel:
          created.status === "OVERDUE"
            ? "OVERDUE"
            : created.status === "PARTIAL"
              ? "PARTIALLY PAID"
              : "PAYMENT DUE",
        stampTone:
          created.status === "OVERDUE"
            ? "danger"
            : created.status === "PARTIAL"
              ? "warning"
              : "info",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate invoice");
    } finally {
      setCreatingInvoice(false);
    }
  }

  function handleOpenNotice(row: ClientLedgerScheduleRow | null) {
    setSelectedNoticeRow(row);
    setNoticeDialogOpen(true);
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSearchFocused(false);
    const params = new URLSearchParams(searchParams.toString());
    if (searchVal.trim()) {
      params.set("q", searchVal.trim());
    } else {
      params.delete("q");
    }
    router.push(`/reports/client-ledger?${params.toString()}` as never);
  }

  function handleSelectClient(id: string) {
    setSearchVal("");
    setDebouncedQ("");
    setSearchFocused(false);
    const params = new URLSearchParams(searchParams.toString());
    params.set("clientId", id);
    params.delete("unitId");
    params.delete("q");
    router.push(`/reports/client-ledger?${params.toString()}` as never);
  }

  function handleClearSearch() {
    setSearchVal("");
    setDebouncedQ("");
    if (urlQ) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("q");
      router.push(`/reports/client-ledger?${params.toString()}` as never);
    }
  }

  function handleSelectUnit(unitId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("unitId", unitId);
    router.push(`/reports/client-ledger?${params.toString()}` as never);
  }

  function handlePresetChange(preset: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("preset", preset);
    router.push(`/reports/client-ledger?${params.toString()}` as never);
  }

  function handlePrintPdf() {
    if (!currentClientId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("mode", "print");
    const url = `/api/documents/client-ledger/${currentClientId}/pdf?${params.toString()}`;
    window.open(url, "_blank");
  }

  function handlePrintShortStatement() {
    if (!currentClientId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("mode", "print");
    params.set("variant", "short");
    const url = `/api/documents/client-ledger/${currentClientId}/pdf?${params.toString()}`;
    window.open(url, "_blank");
  }

  function handleDownloadPdf() {
    if (!currentClientId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("mode", "download");
    params.set("download", "1");
    const url = `/api/documents/client-ledger/${currentClientId}/pdf?${params.toString()}`;
    window.open(url, "_blank");
  }

  const selectedUnitDetails = ledgerData?.selectedUnitDetails;
  const financials = ledgerData?.financials;
  const scheduleRows = ledgerData?.scheduleRows || [];
  const scheduleData = computeScheduleRowsWithBalance(scheduleRows);
  const rowsWithBalance = scheduleData.rows;
  const finalTotalDue = scheduleData.totalDue;
  const finalTotalPaid = scheduleData.totalPaid;
  const finalTotalBalanceDue = scheduleData.totalBalanceDue;

  const paidPercent =
    finalTotalDue > 0 ? Math.round((finalTotalPaid / finalTotalDue) * 100) : 0;

  const hasOverdueRows = scheduleRows.some(
    (r) =>
      r.status?.toUpperCase() === "OVERDUE" ||
      (r.status?.toUpperCase() !== "PAID" && r.seq > 0),
  );

  return (
    <div className="flex flex-col gap-6 print:p-0">
      {/* Screen Page Header */}
      <div className="space-y-4 print:hidden">
        <PageHeader
          title="Client Ledger & Statement"
          description="Customer debtor statement with running balance, allotment details, and Schedule-B payment plan."
          actions={
            ledgerData ? (
              <div className="flex flex-wrap items-center gap-2">
                {hasOverdueRows && activeBookingId && (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={handleGenerateLedgerInvoice}
                    disabled={creatingInvoice}
                    className="gap-1.5"
                  >
                    <FileText weight="light" className="size-4 text-primary" />
                    <span>{creatingInvoice ? "Generating..." : "Send Invoice"}</span>
                  </Button>
                )}
                {hasOverdueRows && (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => handleOpenNotice(null)}
                    className="gap-1.5 border-bad/30 text-bad hover:bg-bad-soft hover:text-bad"
                  >
                    <Warning weight="light" className="size-4 text-bad" />
                    <span>Overdue Notice</span>
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="md"
                  onClick={handlePrintShortStatement}
                  title="Print concise statement with paid installments itemized and unpaid installments consolidated into one row"
                  className="gap-1.5"
                >
                  <Printer weight="light" className="size-4" />
                  <span>Print Statement</span>
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={handlePrintPdf}
                  className="gap-1.5"
                >
                  <Printer weight="light" className="size-4" />
                  <span>Print</span>
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleDownloadPdf}
                  className="gap-1.5"
                >
                  <DownloadSimple weight="light" className="size-4" />
                  <span>Download PDF</span>
                </Button>
              </div>
            ) : null
          }
        />

        {/* Reports Navigation Tabs */}
        <ReportTabs pathname={pathname} />
      </div>

      {/* Search client input */}
      <div
        ref={searchContainerRef}
        className="card relative rounded-[12px] p-4 print:hidden"
      >
        <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <MagnifyingGlass
              weight="light"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
            />
            <input
              type="text"
              value={searchVal}
              onFocus={() => setSearchFocused(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearchFocused(false);
              }}
              onChange={(e) => {
                setSearchVal(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Search client by full name, CNIC (e.g. 12345-1234567-1), or phone number..."
              className="h-9 w-full rounded-[8px] border border-line bg-surface pr-9 pl-9 text-[13px] text-ink placeholder:text-ink-faint focus:outline-primary"
            />
            {searchVal && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-ink-muted hover:bg-subtle hover:text-ink"
              >
                <X weight="light" className="size-3.5" />
              </button>
            )}

            {/* Live instant client search dropdown */}
            {showClientDropdown && (
              <div className="absolute top-full right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-[10px] border border-border bg-surface shadow-floating">
                <div className="flex items-center justify-between border-b border-line bg-[#FAFBFC] px-3 py-2 text-[11px] font-medium text-ink-muted">
                  <span>
                    {isSearchingClients
                      ? "Searching clients…"
                      : `Matching Clients (${liveSearchResults.length})`}
                  </span>
                  <span className="text-[11px] text-ink-faint">Click to open ledger</span>
                </div>
                {isSearchingClients && liveSearchResults.length === 0 ? (
                  <div className="px-3 py-4 text-center text-[12px] text-ink-muted">
                    Looking up matching clients…
                  </div>
                ) : liveSearchResults.length === 0 ? (
                  <div className="px-3 py-4 text-center text-[12px] text-ink-muted">
                    No clients found matching &ldquo;{debouncedQ}&rdquo;.
                  </div>
                ) : (
                  <div className="max-h-72 divide-y divide-line overflow-y-auto">
                    {liveSearchResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectClient(c.id)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[#F8FAFC]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                            <User weight="light" className="size-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-ink">
                              {c.fullName}
                            </p>
                            <p className="truncate text-[11px] text-ink-muted tabular-nums">
                              {c.cnic} · {c.phone}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {c.bookings.slice(0, 2).map((b) => (
                            <Badge
                              key={b.id}
                              tone="muted"
                              showDot={false}
                              className="text-[11px] tabular-nums"
                            >
                              {b.unitCode}
                            </Badge>
                          ))}
                          {c.bookings.length > 2 && (
                            <span className="text-[11px] text-ink-muted">
                              +{c.bookings.length - 2}
                            </span>
                          )}
                          <ArrowRight
                            weight="light"
                            className="size-3.5 text-ink-muted"
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <Button type="submit" variant="primary">
            Search Client
          </Button>
        </form>

        {/* Client Search Matches (explicit form submit) */}
        {urlQ.trim().length > 0 && !showClientDropdown && (
          <div className="mt-4 flex flex-col gap-1.5 border-t border-line/60 pt-3">
            <span className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
              Matching Clients ({searchedClients.length})
            </span>
            {searchedClients.length === 0 ? (
              <p className="py-2 text-[12.5px] text-ink-muted">
                No clients found matching &ldquo;{urlQ}&rdquo;.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {searchedClients.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectClient(c.id)}
                    className={cn(
                      "flex cursor-pointer flex-col rounded-[8px] border bg-surface p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft",
                      c.id === currentClientId
                        ? "border-primary bg-primary-soft/40"
                        : "border-border",
                    )}
                  >
                    <span className="text-[13px] font-medium text-ink">{c.fullName}</span>
                    <span className="font-sans text-[11px] text-ink-muted tabular-nums">
                      {c.cnic}
                    </span>
                    <span className="font-sans text-[11px] text-ink-muted tabular-nums">
                      {c.phone}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* If No Client Selected */}
      {!ledgerData ? (
        <div className="card flex flex-col items-center justify-center rounded-[12px] p-12 text-center">
          <User weight="light" className="size-12 text-ink-muted opacity-50" />
          <h3 className="mt-3 text-[15px] font-semibold text-ink">Select a Client</h3>
          <p className="mt-1 max-w-md text-[13px] text-ink-muted">
            Search by client name, CNIC, or phone above to view their financial statement,
            all associated units, and running ledger.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Client Credentials & Nominee Details (always shown first at top) */}
          <ClientAndKinPanels
            client={ledgerData.client}
            nextOfKin={ledgerData.nextOfKin}
          />

          {/* Single Associated Units Section */}
          <div className="card rounded-[12px] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Buildings weight="light" className="size-4 text-primary" />
                <h4 className="text-[13px] font-semibold text-ink">
                  Associated Units ({ledgerData.units.length})
                </h4>
              </div>
              {ledgerData.requiresUnitSelection ? (
                <span className="text-[11px] font-medium text-primary">
                  Select a unit below to view its ledger &amp; Schedule-B payment plan
                </span>
              ) : (
                ledgerData.units.length > 1 && (
                  <span className="text-[11px] font-medium text-primary">
                    Click a unit below to switch schedule
                  </span>
                )
              )}
            </div>
            {ledgerData.units.length === 0 ? (
              <p className="text-[12px] text-ink-muted">
                No unit contracts found for this client.
              </p>
            ) : ledgerData.requiresUnitSelection ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {ledgerData.units.map((u) => (
                  <button
                    key={u.unitId}
                    type="button"
                    onClick={() => handleSelectUnit(u.unitId)}
                    className="group flex cursor-pointer flex-col rounded-[10px] border border-border bg-surface p-4 text-left transition-all hover:border-primary hover:shadow-md"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="unit-code text-[14px] font-bold text-ink group-hover:text-primary">
                        {u.unitCode}
                      </span>
                      <Pill
                        tone={
                          u.relationType === "SOLD"
                            ? "sold"
                            : u.relationType === "BOOKED"
                              ? "primary"
                              : u.relationType === "RESERVED"
                                ? "accent"
                                : "muted"
                        }
                      >
                        {u.relationType}
                      </Pill>
                    </div>
                    <span className="mt-1 text-[12px] text-ink-muted">
                      {u.floorName} {u.categoryName ? `• ${u.categoryName}` : ""}
                    </span>
                    <span className="mt-2 text-[14px] font-semibold text-ink tabular-nums">
                      {formatPkr(u.amountPkr)}
                    </span>
                    <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium text-primary group-hover:underline">
                      <span>Select Unit &amp; View Schedule</span>
                      <ArrowRight weight="light" className="size-3" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {ledgerData.units.map((u) => {
                  const isSelected = u.unitId === ledgerData.selectedUnitId;
                  return (
                    <button
                      key={u.unitId}
                      type="button"
                      onClick={() => handleSelectUnit(u.unitId)}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-[8px] border px-3 py-1.5 text-left transition-all",
                        isSelected
                          ? "border-primary bg-primary-soft shadow-xs ring-2 ring-primary/30"
                          : "border-border bg-surface text-ink hover:border-primary/40 hover:bg-[#F1F3F6]",
                      )}
                    >
                      <span className="unit-code text-[12px] font-semibold text-ink">
                        {u.unitCode}
                      </span>
                      <span className="text-[11px] text-ink-muted">{u.floorName}</span>
                      <span className="text-[11px] font-semibold text-ink tabular-nums">
                        {formatPkr(u.amountPkr)}
                      </span>
                      <Pill
                        tone={
                          u.relationType === "SOLD"
                            ? "sold"
                            : u.relationType === "BOOKED"
                              ? "primary"
                              : u.relationType === "RESERVED"
                                ? "accent"
                                : "muted"
                        }
                      >
                        {u.relationType}
                      </Pill>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!ledgerData.requiresUnitSelection && (
            <>
              {/* 4-Cell StatStrip (Count Cards shown once unit is selected) */}
              <StatStrip columns={4}>
                <StatCell
                  label="Total Contract Due"
                  value={formatPkr(finalTotalDue.toFixed(0))}
                  subLine="total scheduled contract amount"
                />
                <StatCell
                  label="Total Paid"
                  value={formatPkr(finalTotalPaid.toFixed(0))}
                  subLine={`${paidPercent}% settled`}
                  progress={paidPercent}
                  valueClassName="text-available"
                />
                <StatCell
                  label="Remaining Balance"
                  value={formatPkr(finalTotalBalanceDue.toFixed(0))}
                  subLine="outstanding receivable"
                  valueClassName="text-primary"
                />
                <StatCell
                  label="Surcharge / Overdue"
                  value={formatPkr(financials?.surchargeAmount || "0.00")}
                  subLine="penalty / late surcharge"
                  valueClassName={
                    financials?.surchargeAmount && Number(financials.surchargeAmount) > 0
                      ? "text-bad"
                      : undefined
                  }
                />
              </StatStrip>

              {/* Period Presets Filter (screen only) */}
              <div className="flex items-center gap-2 print:hidden">
                <span className="text-[12px] font-medium text-ink-muted">
                  Statement Period:
                </span>
                {reportPresets.map((preset) => {
                  const active = currentPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handlePresetChange(preset)}
                      className={cn(
                        "cursor-pointer rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors",
                        active
                          ? "bg-primary text-white shadow-xs"
                          : "border border-border bg-surface text-ink-muted hover:border-line-strong hover:bg-[#F1F3F6] hover:text-ink",
                      )}
                    >
                      {PRESET_LABELS[preset]}
                    </button>
                  );
                })}
              </div>

              {/* File Details & Financial Details Side-by-Side */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Panel
                  title="File Details"
                  hint="Property allotment specifications"
                  className="flex h-full flex-col"
                  bodyClassName="flex flex-1 flex-col"
                >
                  <DefinitionList>
                    <DefinitionRow label="Project Name" value="Sardar's Mall" />
                    <DefinitionRow label="Provisional Sector" value="Commercial" />
                    <DefinitionRow
                      label="Floor / Unit"
                      value={`${selectedUnitDetails?.floorName} (${selectedUnitDetails?.unitCode})`}
                    />
                    <DefinitionRow
                      label="Category"
                      value={selectedUnitDetails?.categoryName || "Office / Retail"}
                    />
                    <DefinitionRow
                      label="Size"
                      value={
                        selectedUnitDetails?.grossAreaSqft &&
                        selectedUnitDetails.grossAreaSqft !== "—"
                          ? `${selectedUnitDetails.grossAreaSqft} Sq Ft`
                          : selectedUnitDetails?.netAreaSqft &&
                              selectedUnitDetails.netAreaSqft !== "—"
                            ? `${selectedUnitDetails.netAreaSqft} Sq Ft`
                            : "—"
                      }
                    />
                    <DefinitionRow
                      label="Rate / Sq Ft"
                      value={
                        selectedUnitDetails?.ratePerSqftPkr
                          ? formatPkr(selectedUnitDetails.ratePerSqftPkr)
                          : "—"
                      }
                    />
                    {selectedUnitDetails?.discountedRatePerSqftPkr ? (
                      <DefinitionRow
                        label="Discounted Rate / Sq Ft"
                        value={
                          <span className="font-semibold text-primary">
                            {formatPkr(selectedUnitDetails.discountedRatePerSqftPkr)}
                          </span>
                        }
                      />
                    ) : null}
                    <DefinitionRow
                      label="Form No"
                      value={
                        <span className="font-semibold text-primary">
                          {selectedUnitDetails?.applicationFormNo ||
                            selectedUnitDetails?.bookingNo ||
                            "—"}
                        </span>
                      }
                    />
                  </DefinitionList>
                </Panel>

                <Panel
                  title="Financial Details"
                  hint="Price, discount, and receipts"
                  className="flex h-full flex-col"
                  bodyClassName="flex flex-1 flex-col"
                >
                  <DefinitionList>
                    <DefinitionRow
                      label="Price"
                      value={formatPkr(
                        financials?.listPrice || ledgerData.statement.totalDebitsPkr,
                      )}
                    />
                    <DefinitionRow
                      label="Discount"
                      value={
                        financials?.discountValue && Number(financials.discountValue) > 0
                          ? `${formatPkr(financials.discountValue)}${
                              financials.discountPercent
                                ? ` (${financials.discountPercent}%)`
                                : ""
                            }`
                          : "Rs 0"
                      }
                    />
                    <DefinitionRow
                      label="Net Price"
                      value={formatPkr(
                        financials?.netPrice || ledgerData.statement.totalDebitsPkr,
                      )}
                    />
                    <DefinitionRow
                      label="Paid Amount"
                      value={
                        <span className="font-semibold text-available">
                          {formatPkr(
                            financials?.paidTotal || ledgerData.statement.totalCreditsPkr,
                          )}
                        </span>
                      }
                    />
                    <DefinitionRow
                      label="Surcharge"
                      value={
                        <span
                          className={
                            financials?.surchargeAmount &&
                            Number(financials.surchargeAmount) > 0
                              ? "font-semibold text-bad"
                              : ""
                          }
                        >
                          {formatPkr(financials?.surchargeAmount || "0.00")}
                        </span>
                      }
                    />
                    <DefinitionRow
                      label="Govt Charges"
                      value={formatPkr(financials?.govtCharges || "0.00")}
                    />
                    <DefinitionRow
                      label="Outstanding Balance"
                      value={
                        <span className="font-sans text-[16px] font-bold text-primary">
                          {formatPkr(
                            financials?.remainingAmount ||
                              ledgerData.statement.closingBalancePkr,
                          )}
                        </span>
                      }
                    />
                  </DefinitionList>
                </Panel>
              </div>

              {/* Schedule-B Payment Schedule Table */}
              <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                <div className="flex flex-col items-start justify-between gap-3 border-b border-line bg-subtle/30 px-4 py-3 sm:flex-row sm:items-center">
                  <div>
                    <h4 className="text-[13px] font-semibold text-ink">
                      Installment Details (Payment Schedule - Schedule B)
                    </h4>
                    <p className="text-[11px] text-ink-muted">
                      Official payment schedule for unit{" "}
                      {selectedUnitDetails?.unitCode || "contract"} • Form #
                      {selectedUnitDetails?.applicationFormNo ||
                        selectedUnitDetails?.bookingNo ||
                        "—"}
                    </p>
                  </div>
                  {/* Total Due Card on top of Table */}
                  <div className="flex items-center gap-3 self-stretch rounded-[8px] border border-primary/20 bg-primary/5 px-3.5 py-1.5 text-right sm:self-auto">
                    <div>
                      <span className="block text-[10px] font-semibold tracking-wider text-primary uppercase">
                        Total Due Amount
                      </span>
                      <span className="font-sans text-[15px] font-bold text-ink tabular-nums">
                        {formatPkr(finalTotalDue.toFixed(2))}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-sans text-[12px]">
                    <thead className="h-[38px] border-b border-[var(--line)] bg-[#FAFBFC] text-[12px] font-medium text-[var(--ink-muted)] select-none">
                      <tr>
                        <th className="w-12 px-3 text-center font-medium">Sr #</th>
                        <th className="px-4 font-medium whitespace-nowrap">
                          Payment Milestone
                        </th>
                        <th className="px-3 text-center font-medium">Due Date</th>
                        <th className="px-3 text-right font-medium">Due Amount</th>
                        <th className="px-3 text-center font-medium">Paid Date</th>
                        <th className="px-3 text-right font-medium">Paid Amount</th>
                        <th className="px-3 text-right font-medium">Balance Due</th>
                        <th className="px-3 text-center font-medium">Receipt No</th>
                        <th className="px-3 text-right font-medium">Surcharge</th>
                        <th className="px-3 text-center font-medium">Status</th>
                        <th className="px-3 text-center font-medium">Notice</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {rowsWithBalance.length === 0 ? (
                        <tr>
                          <td
                            colSpan={11}
                            className="px-4 py-6 text-center text-ink-muted"
                          >
                            No installment schedule found for this unit.
                          </td>
                        </tr>
                      ) : (
                        rowsWithBalance.map((row) => {
                          const isPaid = row.isPaid;
                          const isOverdue = row.status?.toUpperCase() === "OVERDUE";
                          const paidAmtStr = row.hasPaidAmt
                            ? formatPkr(row.paidAmountPkr!)
                            : isPaid
                              ? formatPkr(row.amountPkr)
                              : "—";
                          const paidDateStr = row.paidDate
                            ? formatDate(row.paidDate)
                            : "—";
                          const hasSurcharge =
                            row.surchargePkr &&
                            row.surchargePkr !== "—" &&
                            Number(row.surchargePkr) > 0;
                          const surchargeStr = hasSurcharge
                            ? formatPkr(row.surchargePkr!)
                            : "—";

                          return (
                            <tr
                              key={row.seq}
                              className={cn(
                                "h-[44px] transition-colors hover:bg-[#F8FAFC]",
                                row.seq === 0 && "bg-subtle/20 font-medium",
                              )}
                            >
                              <td className="px-3 py-2 text-center font-sans text-ink-muted tabular-nums">
                                {row.seq}
                              </td>
                              <td className="px-4 py-2 font-medium whitespace-nowrap text-ink">
                                {row.label === "Down Payment / Booking Amount"
                                  ? "Down Payment"
                                  : row.label}
                              </td>
                              <td className="px-3 py-2 text-center text-ink-muted tabular-nums">
                                {formatDate(row.dueDate)}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-ink tabular-nums">
                                {formatPkr(row.amountPkr)}
                              </td>
                              <td className="px-3 py-2 text-center text-ink-muted tabular-nums">
                                {paidDateStr}
                              </td>
                              <td className="px-3 py-2 text-right font-medium text-available tabular-nums">
                                {paidAmtStr}
                              </td>
                              <td
                                className={cn(
                                  "px-3 py-2 tabular-nums",
                                  row.balanceDue === null
                                    ? "text-center text-ink-muted"
                                    : row.balanceDue > 0
                                      ? "text-right font-semibold text-primary"
                                      : "text-right font-semibold text-ink-muted",
                                )}
                              >
                                {row.balanceDue === null
                                  ? "—"
                                  : formatPkr(row.balanceDue.toFixed(2))}
                              </td>
                              <td className="px-3 py-2 text-center font-sans text-[11px] whitespace-nowrap text-primary tabular-nums">
                                {row.receiptNo || "—"}
                              </td>
                              <td className="px-3 py-2 text-right text-bad tabular-nums">
                                {surchargeStr}
                              </td>
                              <td className="px-3 py-2 text-center">
                                <Pill
                                  tone={
                                    isPaid
                                      ? "available"
                                      : isOverdue
                                        ? "bad"
                                        : row.status === "PARTIAL"
                                          ? "primary"
                                          : "muted"
                                  }
                                >
                                  {row.status?.toUpperCase() || "PENDING"}
                                </Pill>
                              </td>
                              <td className="px-3 py-2 text-center">
                                {isOverdue || (!isPaid && row.seq > 0) ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenNotice(row)}
                                    title="Issue Overdue Installment Payment Reminder Notice"
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] border border-bad/30 bg-bad-soft px-2 py-0.5 text-[11px] font-medium text-bad transition-colors hover:bg-bad hover:text-white"
                                  >
                                    <Warning weight="light" className="size-3" />
                                    <span>Notice</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-ink-muted">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    <tfoot className="h-[44px] border-t-2 border-[var(--line)] bg-[#FAFBFC] font-semibold text-ink">
                      <tr>
                        <td
                          colSpan={3}
                          className="px-4 py-2 text-right font-bold tracking-wider text-ink uppercase"
                        >
                          Total
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-ink tabular-nums">
                          {formatPkr(finalTotalDue.toFixed(2))}
                        </td>
                        <td className="px-3 py-2 text-center text-ink-muted">—</td>
                        <td className="px-3 py-2 text-right font-bold text-available tabular-nums">
                          {formatPkr(finalTotalPaid.toFixed(2))}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-primary tabular-nums">
                          {formatPkr(finalTotalBalanceDue.toFixed(2))}
                        </td>
                        <td className="px-3 py-2 text-center text-ink-muted">—</td>
                        <td className="px-3 py-2 text-right text-ink-muted">—</td>
                        <td className="px-3 py-2 text-center text-ink-muted">—</td>
                        <td className="px-3 py-2 text-center text-ink-muted">—</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Page Footer */}
              <div className="mt-2 flex flex-col items-center justify-between gap-2 border-t border-line pt-4 text-[12px] text-ink-muted sm:flex-row print:flex">
                <span>
                  Sardar&apos;s Mall • 54-C Iran Road, Block C, near Chandni Chowk,
                  Rawalpindi
                </span>
                <span>Official Statement of Account • Page 1</span>
              </div>
            </>
          )}
        </div>
      )}

      {ledgerData && (
        <OverdueNoticeDialog
          open={noticeDialogOpen}
          onOpenChange={setNoticeDialogOpen}
          ledgerData={ledgerData}
          initialInstallment={selectedNoticeRow}
          currentUserName={currentUserName}
        />
      )}

      <VoucherPreviewDialog
        open={Boolean(invoicePreview)}
        onOpenChange={(open) => {
          if (!open) setInvoicePreview(null);
        }}
        target={invoicePreview}
        defaultCopyMode="client"
      />
    </div>
  );
}
