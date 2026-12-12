"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  MagnifyingGlass,
  Coins,
  CalendarDots,
  PencilSimple,
  Prohibit,
  Printer,
  User,
  ArrowRight,
  ArrowLeft,
  X,
  FileText,
} from "@phosphor-icons/react";
import { PageHeader } from "@/components/page-header";
import { StatStrip, StatCell } from "@/components/ui/stat-strip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Badge, Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { formatPkr, formatPkrCompact, parseDecimal } from "@/lib/money";
import type { UserRole } from "@/db/schema/enums";
import { PaymentProofViewerButton } from "@/features/documents/components/payment-proof-viewer-dialog";
import type {
  ClientProfileWithBookings,
  DueThisWeekRow,
  DueThisWeekSummary,
} from "../queries";
import { getPaymentAllocationLabel } from "../calculator";
import { getClientProfileAction, searchClientsAction } from "../actions";
import { EditPaymentDialog, type EditPaymentDialogProps } from "./edit-payment-dialog";
import {
  PaymentReceiptDialog,
  type PrintableReceiptData,
} from "./payment-receipt-dialog";
import { VoidPaymentDialog, type VoidPaymentDialogProps } from "./void-payment-dialog";
import { RecordPaymentDialog } from "./record-payment-dialog";
import { RescheduleDialog } from "./reschedule-dialog";
import { CreateInvoiceDialog } from "@/features/billing/components/create-invoice-dialog";

export interface InstallmentsScreenProps {
  initialSummary: DueThisWeekSummary;
  initialProfile: ClientProfileWithBookings | null;
  initialBookingId?: string;
  initialQuery?: string;
  userRole: UserRole;
}

type StatusFilter = "ALL" | "OVERDUE" | "DUE_THIS_WEEK";

function autoFormatCnic(val: string): string {
  if (/^[a-zA-Z]/.test(val)) return val;
  const digits = val.replace(/\D/g, "").slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

function compactWithoutRs(amount: string): string {
  return formatPkrCompact(amount).replace(/^Rs\s+/, "");
}

function formatDateReadable(date: Date | string): string {
  return new Date(date).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getRelativeDueLabel(dueDate: Date | string, isOverdue: boolean): string {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const d = new Date(dueDate);
  const startOfDue = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDue - startOfToday) / (24 * 60 * 60 * 1000));

  if (isOverdue || diffDays < 0) {
    const daysLate = Math.max(1, Math.abs(diffDays));
    return `${daysLate} ${daysLate === 1 ? "day" : "days"} overdue`;
  }
  if (diffDays === 0) return "Due today";
  if (diffDays === 1) return "Due tomorrow";
  return `Due in ${diffDays} days`;
}

function getInstallmentTitle(
  row: Pick<DueThisWeekRow, "seq" | "label" | "type">,
): string {
  if (row.label) return row.label;
  if (row.type === "BALLOON") return `Balloon #${row.seq}`;
  if (row.type === "POSSESSION") return "Possession";
  if (row.type === "POST_POSSESSION") return "Post-Possession";
  return `Installment #${row.seq}`;
}

export function InstallmentsScreen({
  initialSummary,
  initialProfile,
  initialBookingId,
  initialQuery = "",
  userRole,
}: InstallmentsScreenProps) {
  const router = useRouter();

  const [searchVal, setSearchVal] = React.useState(initialQuery);
  const [debouncedQ, setDebouncedQ] = React.useState(initialQuery);
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [searchFocused, setSearchFocused] = React.useState(false);
  const searchContainerRef = React.useRef<HTMLDivElement>(null);

  const [selectedClientId, setSelectedClientId] = React.useState<string | null>(
    initialProfile?.client.id || null,
  );
  const [selectedBookingId, setSelectedBookingId] = React.useState<string | null>(
    initialBookingId || initialProfile?.bookings[0]?.id || null,
  );

  // Modal states
  const [recordModalOpen, setRecordModalOpen] = React.useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = React.useState(false);
  const [editPaymentModalOpen, setEditPaymentModalOpen] = React.useState(false);
  const [voidPaymentModalOpen, setVoidPaymentModalOpen] = React.useState(false);
  const [rescheduleModalOpen, setRescheduleModalOpen] = React.useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = React.useState(false);
  const [invoiceInitialInstId, setInvoiceInitialInstId] = React.useState<string | null>(
    null,
  );

  // Active target objects for modals
  const [activeReceipt, setActiveReceipt] = React.useState<PrintableReceiptData | null>(
    null,
  );
  const [activePaymentForEdit, setActivePaymentForEdit] =
    React.useState<EditPaymentDialogProps["payment"]>(null);
  const [activePaymentForVoid, setActivePaymentForVoid] =
    React.useState<VoidPaymentDialogProps["payment"]>(null);

  // Debounce search input
  React.useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQ(searchVal.trim());
    }, 250);
    return () => clearTimeout(handler);
  }, [searchVal]);

  // Close floating client search popover on outside click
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

  // Instant client search across all bookings via TanStack Query
  const { data: searchResults = [], isFetching: isSearchingClients } = useQuery({
    queryKey: ["installments-search", debouncedQ],
    queryFn: () => searchClientsAction(debouncedQ),
    enabled: debouncedQ.length >= 2,
    staleTime: 30_000,
  });

  // Fetch client details when selected
  const {
    data: clientProfile,
    isLoading: isProfileLoading,
    refetch: refetchProfile,
  } = useQuery({
    queryKey: ["client-profile-bookings", selectedClientId],
    queryFn: () => (selectedClientId ? getClientProfileAction(selectedClientId) : null),
    enabled: !!selectedClientId,
    initialData:
      initialProfile?.client.id === selectedClientId ? initialProfile : undefined,
  });

  // Selected booking object
  const currentBooking = React.useMemo(() => {
    if (!clientProfile || clientProfile.bookings.length === 0) return null;
    if (!selectedBookingId) return clientProfile.bookings[0] ?? null;
    return (
      clientProfile.bookings.find((b) => b.id === selectedBookingId) ??
      clientProfile.bookings[0] ??
      null
    );
  }, [clientProfile, selectedBookingId]);

  // Summary counts for overview KPIs
  const { uniqueOverdueClients, uniqueActionClients } = React.useMemo(() => {
    const overdueSet = new Set<string>();
    const allSet = new Set<string>();
    for (const row of initialSummary.rows) {
      allSet.add(row.clientId);
      if (row.isOverdue) overdueSet.add(row.clientId);
    }
    return {
      uniqueOverdueClients: overdueSet.size,
      uniqueActionClients: allSet.size,
    };
  }, [initialSummary.rows]);

  // Filtered rows for overview table
  const filteredRows = React.useMemo(() => {
    const q = searchVal.trim().toLowerCase();
    return initialSummary.rows.filter((row) => {
      if (statusFilter === "OVERDUE" && !row.isOverdue) return false;
      if (statusFilter === "DUE_THIS_WEEK" && row.isOverdue) return false;
      if (!q) return true;
      return (
        row.clientName.toLowerCase().includes(q) ||
        row.clientCnic.toLowerCase().includes(q) ||
        row.clientPhone.toLowerCase().includes(q) ||
        row.bookingNo.toLowerCase().includes(q) ||
        row.unitCode.toLowerCase().includes(q)
      );
    });
  }, [initialSummary.rows, statusFilter, searchVal]);

  // Financial status for selected booking
  const { bookingOverdueCount } = React.useMemo(() => {
    if (!currentBooking) return { bookingOverdueCount: 0 };
    const now = new Date();
    let overdueInstCount = 0;
    for (const inst of currentBooking.schedule) {
      if (parseDecimal(inst.balance) > 0n && new Date(inst.dueDate) < now) {
        overdueInstCount++;
      }
    }
    return { bookingOverdueCount: overdueInstCount };
  }, [currentBooking]);

  function handleSearchInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    setSearchVal(autoFormatCnic(val));
    setSearchFocused(true);
  }

  function handleSelectClient(id: string) {
    setSearchVal("");
    setDebouncedQ("");
    setSearchFocused(false);
    setSelectedClientId(id);
    setSelectedBookingId(null);
    router.push(`/installments?clientId=${id}` as never);
  }

  function handleQuickDueBookingSelect(bookingId: string, clientId: string) {
    setSearchVal("");
    setDebouncedQ("");
    setSearchFocused(false);
    setSelectedClientId(clientId);
    setSelectedBookingId(bookingId);
    router.push(`/installments?clientId=${clientId}&bookingId=${bookingId}` as never);
  }

  function handleClearSelection() {
    setSelectedClientId(null);
    setSelectedBookingId(null);
    setSearchVal("");
    setDebouncedQ("");
    setSearchFocused(false);
    router.replace("/installments" as never);
  }

  function handlePaymentRecorded(receipt: PrintableReceiptData) {
    setActiveReceipt(receipt);
    setReceiptModalOpen(true);
    refetchProfile();
  }

  function handleOpenPdf() {
    if (!currentBooking) return;
    const url = `/api/documents/installments/booking/${currentBooking.id}/pdf`;
    window.open(url, "_blank");
  }

  const showClientDropdown =
    searchFocused &&
    debouncedQ.length >= 2 &&
    (searchResults.length > 0 || isSearchingClients);

  const clientSearchBox = (
    <div
      ref={searchContainerRef}
      className="relative min-w-[260px] flex-1 sm:max-w-sm print:hidden"
    >
      <MagnifyingGlass
        weight="light"
        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-muted"
      />
      <input
        type="text"
        value={searchVal}
        onFocus={() => setSearchFocused(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setSearchFocused(false);
        }}
        onChange={handleSearchInputChange}
        placeholder="Search by Client Name, CNIC, booking #, or unit…"
        className="h-9 w-full rounded-[8px] border border-line bg-surface pr-8 pl-8 text-[13px] text-ink transition-colors outline-none placeholder:text-ink-faint focus:border-primary"
      />
      {searchVal && (
        <button
          type="button"
          onClick={() => {
            setSearchVal("");
            setDebouncedQ("");
          }}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:bg-subtle hover:text-ink"
        >
          <X weight="light" className="size-3.5" />
        </button>
      )}

      {/* Floating instant client lookup dropdown */}
      {showClientDropdown && (
        <div className="absolute top-full left-0 z-30 mt-1.5 w-full overflow-hidden rounded-[10px] border border-border bg-surface shadow-floating sm:w-[460px]">
          <div className="flex items-center justify-between border-b border-line bg-[#FAFBFC] px-3 py-2 text-[11px] font-medium text-ink-muted">
            <span>
              {isSearchingClients
                ? "Searching customers…"
                : `Matching Customers (${searchResults.length})`}
            </span>
            <span className="text-[11px] text-ink-faint">Click to open schedule</span>
          </div>
          <div className="max-h-72 divide-y divide-line overflow-y-auto">
            {searchResults.map((result) => (
              <button
                key={result.id}
                type="button"
                onClick={() => handleSelectClient(result.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[#F8FAFC]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                    <User weight="light" className="size-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-ink">
                      {result.fullName}
                    </p>
                    <p className="truncate text-[11px] text-ink-muted tabular-nums">
                      {result.cnic} · {result.phone}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {result.bookings.slice(0, 2).map((b) => (
                    <Badge
                      key={b.id}
                      tone="muted"
                      showDot={false}
                      className="text-[11px] tabular-nums"
                    >
                      {b.unitCode}
                    </Badge>
                  ))}
                  {result.bookings.length > 2 && (
                    <span className="text-[11px] text-ink-muted">
                      +{result.bookings.length - 2}
                    </span>
                  )}
                  <ArrowRight weight="light" className="size-3.5 text-ink-muted" />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5 print:p-0">
      {/* OVERVIEW MODE (matches Bookings, Reservations, Agreements, Sold layout) */}
      {!selectedClientId && (
        <>
          <PageHeader
            className="print:hidden"
            title="Installments"
            description="Track upcoming dues, overdue balances, and customer payment schedules."
          />

          <StatStrip columns={4}>
            <StatCell
              label="Overdue Balance"
              value={compactWithoutRs(initialSummary.overduePkr)}
              prefixRs
              valueClassName={
                initialSummary.overdueCount > 0 ? "text-bad" : "text-available"
              }
              subLine={
                initialSummary.overdueCount > 0
                  ? formatPkr(initialSummary.overduePkr)
                  : "All accounts current"
              }
            />
            <StatCell
              label="Overdue Installments"
              value={initialSummary.overdueCount}
              valueClassName={
                initialSummary.overdueCount > 0 ? "text-bad" : "text-available"
              }
              subLine={
                initialSummary.overdueCount > 0
                  ? `${uniqueOverdueClients} ${uniqueOverdueClients === 1 ? "client" : "clients"} needing follow-up`
                  : "Nothing past due"
              }
            />
            <StatCell
              label="Due This Week"
              value={compactWithoutRs(initialSummary.dueThisWeekPkr)}
              prefixRs
              valueClassName={
                initialSummary.dueThisWeekCount > 0 ? "text-reserved" : undefined
              }
              subLine={`${initialSummary.dueThisWeekCount} ${initialSummary.dueThisWeekCount === 1 ? "installment" : "installments"} within 7 days`}
            />
            <StatCell
              label="Active Follow-ups"
              value={initialSummary.rows.length}
              subLine={`${uniqueActionClients} ${uniqueActionClients === 1 ? "account" : "accounts"} requiring action`}
            />
          </StatStrip>

          {/* Compact Filter & Lookup Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
            {clientSearchBox}

            <SegmentedControl
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as StatusFilter)}
              options={[
                {
                  value: "ALL",
                  label: (
                    <span>
                      All{" "}
                      <span className="ml-1 text-[11px] opacity-70">
                        ({initialSummary.rows.length})
                      </span>
                    </span>
                  ),
                },
                {
                  value: "OVERDUE",
                  label: (
                    <span>
                      Overdue{" "}
                      <span className="ml-1 text-[11px] opacity-70">
                        ({initialSummary.overdueCount})
                      </span>
                    </span>
                  ),
                },
                {
                  value: "DUE_THIS_WEEK",
                  label: (
                    <span>
                      Due This Week{" "}
                      <span className="ml-1 text-[11px] opacity-70">
                        ({initialSummary.dueThisWeekCount})
                      </span>
                    </span>
                  ),
                },
              ]}
            />
          </div>

          {/* Installments Table */}
          <div className="overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted select-none">
                  <tr>
                    <th className="px-4 font-medium">Booking #</th>
                    <th className="px-4 font-medium">Customer</th>
                    <th className="px-4 font-medium">Unit</th>
                    <th className="px-4 font-medium">Due Date</th>
                    <th className="px-4 text-right font-medium">Balance Due</th>
                    <th className="px-4 font-medium">Status</th>
                    <th className="px-4 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <EmptyState
                          title={
                            searchVal.trim()
                              ? "No matching due installments"
                              : "No installments requiring action"
                          }
                          description={
                            searchVal.trim()
                              ? "Select a customer from the search results above to view their full schedule."
                              : "All upcoming schedules are current. Use the search bar to look up any customer."
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const hasPartialPayment = parseDecimal(row.paidAmount) > 0n;
                      return (
                        <tr
                          key={row.installmentId}
                          onClick={() =>
                            handleQuickDueBookingSelect(row.bookingId, row.clientId)
                          }
                          className="h-[44px] cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                        >
                          <td className="px-4 py-2.5">
                            <span className="font-sans font-semibold text-primary tabular-nums">
                              {row.bookingNo}
                            </span>
                            <p className="text-[11px] text-ink-muted">
                              {getInstallmentTitle(row)}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-ink">{row.clientName}</p>
                            <p className="font-sans text-[11px] text-ink-muted tabular-nums">
                              {row.clientCnic}
                              {row.clientPhone ? ` · ${row.clientPhone}` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="unit-code font-medium text-ink">
                              {row.unitCode}
                            </span>
                            {(row.floorName || row.blockName) && (
                              <p className="text-[11px] text-ink-muted">
                                {[row.floorName, row.blockName]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">
                            <span
                              className={
                                row.isOverdue ? "font-medium text-bad" : "text-ink"
                              }
                            >
                              {formatDateReadable(row.dueDate)}
                            </span>
                            <p
                              className={cn(
                                "text-[11px]",
                                row.isOverdue ? "text-bad/80" : "text-ink-muted",
                              )}
                            >
                              {getRelativeDueLabel(row.dueDate, row.isOverdue)}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            <span className="font-semibold text-ink">
                              {formatPkr(row.balance)}
                            </span>
                            {hasPartialPayment && (
                              <p className="text-[11px] text-ink-muted">
                                of {formatPkr(row.amount)}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {row.isOverdue ? (
                              <Pill tone="bad">Overdue</Pill>
                            ) : (
                              <Pill tone="warn">Due Soon</Pill>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleQuickDueBookingSelect(row.bookingId, row.clientId);
                              }}
                            >
                              Manage
                              <ArrowRight weight="light" className="size-3.5" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* CLIENT SCHEDULE DETAIL MODE */}
      {selectedClientId && !clientProfile && isProfileLoading && (
        <div className="rounded-[12px] border border-border bg-surface p-10 text-center text-[13px] text-ink-muted shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          Loading customer installment schedule…
        </div>
      )}

      {selectedClientId && clientProfile && (
        <>
          <div className="flex flex-col gap-3 print:hidden">
            <button
              type="button"
              onClick={handleClearSelection}
              className="inline-flex w-fit cursor-pointer items-center gap-1.5 text-[12.5px] font-medium text-muted transition-colors hover:text-ink"
            >
              <ArrowLeft weight="light" className="size-3.5" />
              <span>All installments</span>
            </button>

            <PageHeader
              title={clientProfile.client.fullName}
              description={`${clientProfile.client.cnic} · ${clientProfile.client.phone}${
                clientProfile.client.homeAddress
                  ? ` · ${clientProfile.client.homeAddress}`
                  : ""
              }`}
              actions={
                currentBooking ? (
                  <>
                    {userRole === "ADMIN" && (
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={() => setRescheduleModalOpen(true)}
                      >
                        <CalendarDots weight="light" className="size-4" />
                        Reschedule
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => {
                        setInvoiceInitialInstId(null);
                        setInvoiceModalOpen(true);
                      }}
                    >
                      <FileText weight="light" className="size-4" />
                      Generate Invoice
                    </Button>
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => setRecordModalOpen(true)}
                    >
                      <Coins weight="light" className="size-4" />
                      Record Payment
                    </Button>
                  </>
                ) : undefined
              }
            />
          </div>

          {currentBooking && (
            <>
              <StatStrip columns={4}>
                <StatCell
                  label="Contract Price"
                  value={compactWithoutRs(currentBooking.netPrice)}
                  prefixRs
                  subLine={`${formatPkr(currentBooking.netPrice)} · ${currentBooking.unit.unitCode}`}
                />
                <StatCell
                  label="Total Paid"
                  value={compactWithoutRs(currentBooking.paidTotal)}
                  prefixRs
                  valueClassName="text-available"
                  subLine={`${currentBooking.paidPercent}% · ${formatPkr(currentBooking.paidTotal)}`}
                  progress={Number(currentBooking.paidPercent) || 0}
                />
                <StatCell
                  label="Remaining Balance"
                  value={compactWithoutRs(currentBooking.balance)}
                  prefixRs
                  subLine={`${formatPkr(currentBooking.balance)} · ${currentBooking.plan.toLowerCase()}`}
                />
                <StatCell
                  label="Overdue Amount"
                  value={
                    currentBooking.overdueAmount !== "0.00"
                      ? compactWithoutRs(currentBooking.overdueAmount)
                      : "Up to date"
                  }
                  prefixRs={currentBooking.overdueAmount !== "0.00"}
                  valueClassName={
                    currentBooking.overdueAmount !== "0.00"
                      ? "text-bad"
                      : "text-available"
                  }
                  subLine={
                    currentBooking.overdueAmount !== "0.00"
                      ? `${bookingOverdueCount} ${bookingOverdueCount === 1 ? "installment" : "installments"} · ${formatPkr(currentBooking.overdueAmount)}`
                      : currentBooking.nextDueDate
                        ? `Next due ${formatDateReadable(currentBooking.nextDueDate)}`
                        : "Fully settled"
                  }
                />
              </StatStrip>

              {/* Toolbar: Quick customer switcher + booking tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                {clientSearchBox}

                {clientProfile.bookings.length > 1 && (
                  <SegmentedControl
                    value={currentBooking.id}
                    onValueChange={setSelectedBookingId}
                    options={clientProfile.bookings.map((b) => ({
                      value: b.id,
                      label: (
                        <span className="tabular-nums">
                          {b.unit.unitCode}{" "}
                          <span className="ml-1 text-[11px] opacity-70">
                            ({b.bookingNo})
                          </span>
                        </span>
                      ),
                    }))}
                  />
                )}
              </div>

              {/* Schedule & Payment History Tabs */}
              <Tabs defaultValue="schedule" className="w-full space-y-4">
                <div className="flex items-center justify-between border-b border-line">
                  <TabsList className="mb-0 border-b-0">
                    <TabsTrigger value="schedule">
                      Installment Schedule ({currentBooking.schedule.length})
                    </TabsTrigger>
                    <TabsTrigger value="payments">
                      Payment History ({currentBooking.payments.length})
                    </TabsTrigger>
                  </TabsList>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleOpenPdf}
                    className="mb-1.5 gap-1.5"
                  >
                    <Printer weight="light" className="size-3.5" />
                    Print / PDF
                  </Button>
                </div>

                {/* Schedule Table Tab */}
                <TabsContent value="schedule" className="m-0">
                  <div className="overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-[13px]">
                        <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted select-none">
                          <tr>
                            <th className="px-4 font-medium">Payment Item</th>
                            <th className="px-4 font-medium">Due Date</th>
                            <th className="px-4 text-right font-medium">Amount</th>
                            <th className="px-4 text-right font-medium">Paid</th>
                            <th className="px-4 text-right font-medium">Balance</th>
                            <th className="px-4 font-medium">Receipt #</th>
                            <th className="px-4 font-medium">Status</th>
                            <th className="px-4 text-right font-medium">Invoice</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {currentBooking.schedule.map((inst) => {
                            const isOverdue = inst.status === "OVERDUE";
                            return (
                              <tr
                                key={inst.id}
                                className={cn(
                                  "h-[44px] transition-colors hover:bg-[#F8FAFC]",
                                  isOverdue && "bg-bad-soft/40",
                                )}
                              >
                                <td className="px-4 py-2.5 tabular-nums">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium text-ink">
                                      {getInstallmentTitle(inst)}
                                    </span>
                                    {inst.type === "BALLOON" && (
                                      <Badge tone="warn" showDot={false}>
                                        Balloon
                                      </Badge>
                                    )}
                                    {inst.type === "POSSESSION" && (
                                      <Badge tone="primary" showDot={false}>
                                        Possession
                                      </Badge>
                                    )}
                                    {inst.type === "POST_POSSESSION" && (
                                      <Badge tone="warn" showDot={false}>
                                        Post-Possession
                                      </Badge>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2.5 tabular-nums">
                                  <span
                                    className={
                                      isOverdue ? "font-medium text-bad" : "text-ink"
                                    }
                                  >
                                    {formatDateReadable(inst.dueDate)}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 text-right text-ink tabular-nums">
                                  {formatPkr(inst.amount)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-medium text-available tabular-nums">
                                  {formatPkr(inst.paidAmount)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-semibold text-ink tabular-nums">
                                  {formatPkr(inst.balance)}
                                </td>
                                <td className="px-4 py-2.5 text-[12px] text-primary tabular-nums">
                                  {inst.receiptNos || "—"}
                                </td>
                                <td className="px-4 py-2.5">
                                  {inst.status === "PAID" && (
                                    <Pill tone="available">Paid</Pill>
                                  )}
                                  {inst.status === "PARTIAL" && (
                                    <Pill tone="warn">Partial</Pill>
                                  )}
                                  {inst.status === "OVERDUE" && (
                                    <Pill tone="bad">Overdue</Pill>
                                  )}
                                  {inst.status === "PENDING" && (
                                    <Pill tone="muted">Upcoming</Pill>
                                  )}
                                  {inst.status === "CANCELLED" && (
                                    <Pill tone="muted">Cancelled</Pill>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right">
                                  {inst.status !== "PAID" &&
                                  inst.status !== "CANCELLED" ? (
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => {
                                        setInvoiceInitialInstId(inst.id);
                                        setInvoiceModalOpen(true);
                                      }}
                                    >
                                      <FileText weight="light" className="size-3.5" />
                                      <span>Invoice</span>
                                    </Button>
                                  ) : (
                                    <span className="text-[11px] text-ink-faint">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </TabsContent>

                {/* Payment History Tab */}
                <TabsContent value="payments" className="m-0">
                  <div className="overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-[13px]">
                        <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted select-none">
                          <tr>
                            <th className="px-4 font-medium">Receipt #</th>
                            <th className="px-4 font-medium">Paid For</th>
                            <th className="px-4 font-medium">Payment Date</th>
                            <th className="px-4 text-right font-medium">Amount</th>
                            <th className="px-4 font-medium">Method</th>
                            <th className="px-4 font-medium">Cheque / Bank</th>
                            <th className="px-4 font-medium">Status</th>
                            <th className="px-4 text-right font-medium">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {currentBooking.payments.length === 0 ? (
                            <tr>
                              <td
                                colSpan={8}
                                className="py-12 text-center text-ink-muted"
                              >
                                No payments recorded yet.
                              </td>
                            </tr>
                          ) : (
                            currentBooking.payments.map((p) => (
                              <tr
                                key={p.id}
                                className={cn(
                                  "h-[44px] transition-colors hover:bg-[#F8FAFC]",
                                  p.isVoided && "bg-bad-soft/40 opacity-60",
                                )}
                              >
                                <td className="px-4 py-2.5 font-semibold text-primary tabular-nums">
                                  {p.receiptNo}
                                </td>
                                <td className="px-4 py-2.5">
                                  <Badge
                                    tone={
                                      p.category === "DOWN_PAYMENT"
                                        ? "primary"
                                        : p.category === "SURCHARGE"
                                          ? "bad"
                                          : "neutral"
                                    }
                                    showDot={false}
                                  >
                                    {getPaymentAllocationLabel(
                                      p,
                                      currentBooking.schedule,
                                    )}
                                  </Badge>
                                </td>
                                <td className="px-4 py-2.5 text-ink tabular-nums">
                                  {formatDateReadable(p.paidAt)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-semibold text-available tabular-nums">
                                  {formatPkr(p.amount)}
                                </td>
                                <td className="px-4 py-2.5 text-ink">
                                  {p.method.replaceAll("_", " ")}
                                </td>
                                <td className="px-4 py-2.5 text-ink-muted">
                                  {p.bank && `${p.bank}`}
                                  {p.chequeNo && ` (#${p.chequeNo})`}
                                  {!p.bank && !p.chequeNo && (p.notes || "—")}
                                </td>
                                <td className="px-4 py-2.5">
                                  {p.isVoided ? (
                                    <Pill tone="bad">Voided</Pill>
                                  ) : (
                                    <Pill tone="available">Valid</Pill>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right">
                                  <div className="flex items-center justify-end gap-1">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        window.open(
                                          `/api/documents/payment/${p.id}/pdf`,
                                          "_blank",
                                        )
                                      }
                                      className="h-7 px-2"
                                      title="Open PDF Receipt"
                                    >
                                      <FileText
                                        weight="light"
                                        className="size-3.5 text-primary"
                                      />
                                    </Button>
                                    {p.proofPath && (
                                      <PaymentProofViewerButton
                                        proofPath={p.proofPath}
                                        proofMimeType={p.proofMimeType}
                                        receiptNo={p.receiptNo}
                                        paidAt={p.paidAt}
                                        proofUploadedAt={p.proofUploadedAt}
                                        compact
                                      />
                                    )}
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        setActiveReceipt({
                                          id: p.id,
                                          receiptNo: p.receiptNo,
                                          paidAt: p.paidAt,
                                          amountPkr: p.amount,
                                          method: p.method,
                                          chequeNo: p.chequeNo,
                                          bank: p.bank,
                                          notes: p.notes,
                                          clientName: clientProfile.client.fullName,
                                          clientCnic: clientProfile.client.cnic,
                                          clientPhone: clientProfile.client.phone,
                                          bookingNo: currentBooking.bookingNo,
                                          unitCode: currentBooking.unit.unitCode,
                                          floorName: currentBooking.unit.floorName,
                                          receivedByName: p.receiverName,
                                        });
                                        setReceiptModalOpen(true);
                                      }}
                                      className="h-7 px-2"
                                      title="Print Receipt"
                                    >
                                      <Printer weight="light" className="size-3.5" />
                                    </Button>

                                    {userRole === "ADMIN" && !p.isVoided && (
                                      <>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => {
                                            setActivePaymentForEdit(p);
                                            setEditPaymentModalOpen(true);
                                          }}
                                          className="h-7 px-2 text-primary"
                                          title="Edit Payment"
                                        >
                                          <PencilSimple
                                            weight="light"
                                            className="size-3.5"
                                          />
                                        </Button>

                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => {
                                            setActivePaymentForVoid(p);
                                            setVoidPaymentModalOpen(true);
                                          }}
                                          className="h-7 px-2 text-bad hover:bg-bad-soft"
                                          title="Void Payment"
                                        >
                                          <Prohibit weight="light" className="size-3.5" />
                                        </Button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </TabsContent>
              </Tabs>
            </>
          )}
        </>
      )}

      {/* Record Payment Dialog */}
      {currentBooking && (
        <RecordPaymentDialog
          open={recordModalOpen}
          onOpenChange={setRecordModalOpen}
          booking={currentBooking}
          client={clientProfile!.client}
          onPaymentSuccess={handlePaymentRecorded}
        />
      )}

      {/* Printable Receipt Dialog */}
      <PaymentReceiptDialog
        open={receiptModalOpen}
        onOpenChange={setReceiptModalOpen}
        receipt={activeReceipt}
      />

      {/* Edit Payment Dialog (Admin Only) */}
      <EditPaymentDialog
        open={editPaymentModalOpen}
        onOpenChange={setEditPaymentModalOpen}
        payment={activePaymentForEdit}
        onSuccess={() => refetchProfile()}
      />

      {/* Void Payment Dialog (Admin Only) */}
      <VoidPaymentDialog
        open={voidPaymentModalOpen}
        onOpenChange={setVoidPaymentModalOpen}
        payment={activePaymentForVoid}
        onSuccess={() => refetchProfile()}
      />

      {/* Reschedule Installments Dialog (Admin Only) */}
      {currentBooking && (
        <RescheduleDialog
          open={rescheduleModalOpen}
          onOpenChange={setRescheduleModalOpen}
          booking={currentBooking}
          onSuccess={() => refetchProfile()}
        />
      )}

      {/* Generate Payment Invoice Dialog */}
      {currentBooking && clientProfile && (
        <CreateInvoiceDialog
          open={invoiceModalOpen}
          onOpenChange={setInvoiceModalOpen}
          bookingId={currentBooking.id}
          bookingNo={currentBooking.bookingNo}
          unitCode={currentBooking.unit.unitCode}
          clientName={clientProfile.client.fullName}
          clientPhone={clientProfile.client.phone}
          downPaymentRequired={currentBooking.downPayment}
          paidTotal={currentBooking.paidTotal}
          installments={currentBooking.schedule}
          initialInstallmentId={invoiceInitialInstId}
          onCreated={() => refetchProfile()}
        />
      )}
    </div>
  );
}
