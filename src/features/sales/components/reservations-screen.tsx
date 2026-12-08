"use client";

import * as React from "react";
import Link from "next/link";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatStrip, StatCell } from "@/components/ui/stat-strip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Pill } from "@/components/ui/badge";
import { formatUnitDisplayCode } from "@/lib/area";
import { parseDecimal } from "@/lib/money";
import { cn } from "@/lib/cn";

export function formatCountdown(
  expiresAt: Date | string,
  durationDays = 7,
): {
  label: string;
  isExpired: boolean;
  isUrgent: boolean;
  percentRemaining: number;
} {
  const expiry = new Date(expiresAt).getTime();
  const now = Date.now();
  const diff = expiry - now;

  if (diff <= 0) {
    return {
      label: "Expired",
      isExpired: true,
      isUrgent: false,
      percentRemaining: 0,
    };
  }

  const totalDurationMs = durationDays * 24 * 60 * 60 * 1000;
  const percentRemaining = Math.max(
    0,
    Math.min(100, Math.round((diff / (totalDurationMs || 1)) * 100)),
  );

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const isUrgent = diff < 24 * 60 * 60 * 1000;

  if (days > 0) {
    return {
      label: `${days}d ${hours}h`,
      isExpired: false,
      isUrgent,
      percentRemaining,
    };
  }
  return {
    label: `${hours}h ${minutes}m`,
    isExpired: false,
    isUrgent,
    percentRemaining,
  };
}

interface ReservationsScreenProps {
  initialData: {
    rows: Array<{
      id: string;
      status: string;
      startAt: Date;
      expiresAt: Date;
      durationDays: number;
      tokenAmount?: string;
      tokenReceiptNo?: string | null;
      tokenAdjustedToBookingId?: string | null;
      unitId: string;
      unitCode: string;
      categoryName?: string;
      floorName: string;
      blockName: string;
      clientId: string;
      clientName: string;
      clientPhone: string;
      clientCnic: string;
      createdByName: string | null;
    }>;
    kpi: {
      activeCount: number;
      expiringSoonCount: number;
      convertedCount: number;
      cancelledCount: number;
    };
  };
}

export function ReservationsScreen({ initialData }: ReservationsScreenProps) {
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [search, setSearch] = React.useState("");

  const activeCount = initialData.rows.filter((r) => r.status === "ACTIVE").length;
  const convertedCount = initialData.rows.filter((r) => r.status === "CONVERTED").length;
  const cancelledCount = initialData.rows.filter((r) => r.status === "CANCELLED").length;
  const expiredCount = initialData.rows.filter((r) => r.status === "EXPIRED").length;

  const filteredRows = React.useMemo(() => {
    return initialData.rows.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (search.trim()) {
        const term = search.trim().toLowerCase();
        return (
          r.unitCode.toLowerCase().includes(term) ||
          r.clientName.toLowerCase().includes(term) ||
          r.clientCnic.toLowerCase().includes(term) ||
          r.clientPhone.toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [initialData.rows, statusFilter, search]);

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5">
      <PageHeader
        title="Reservations"
        description="Manage temporary unit holds, expiry countdowns, and conversions to bookings."
        actions={
          <Button variant="primary" size="md" asChild>
            <Link href={"/reservations/new" as never}>
              <Plus weight="light" className="size-4" />
              New reservation
            </Link>
          </Button>
        }
      />

      {/* KPI StatStrip */}
      <StatStrip columns={4}>
        <StatCell
          label="Active Holds"
          value={initialData.kpi.activeCount}
          subLine="units reserved"
        />
        <StatCell
          label="Expiring Soon"
          value={initialData.kpi.expiringSoonCount}
          valueClassName={
            initialData.kpi.expiringSoonCount > 0 ? "text-bad" : "text-available"
          }
          subLine="within next 24 hours"
        />
        <StatCell
          label="Converted"
          value={initialData.kpi.convertedCount}
          valueClassName="text-available"
          subLine="converted to bookings"
        />
        <StatCell
          label="Cancelled / Expired"
          value={initialData.kpi.cancelledCount}
          subLine="released back"
        />
      </StatStrip>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[260px] flex-1 sm:max-w-sm">
          <MagnifyingGlass
            weight="light"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-muted"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search unit, buyer, CNIC, phone…"
            className="h-9 w-full rounded-[8px] border border-line bg-surface pr-3 pl-8 text-[13px] text-ink transition-colors outline-none placeholder:text-ink-faint focus:border-primary"
          />
        </div>

        <SegmentedControl
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={[
            {
              value: "ALL",
              label: (
                <span>
                  All{" "}
                  <span className="ml-1 text-[11px] opacity-70">
                    ({initialData.rows.length})
                  </span>
                </span>
              ),
            },
            {
              value: "ACTIVE",
              label: (
                <span>
                  Active{" "}
                  <span className="ml-1 text-[11px] opacity-70">({activeCount})</span>
                </span>
              ),
            },
            {
              value: "CONVERTED",
              label: (
                <span>
                  Converted{" "}
                  <span className="ml-1 text-[11px] opacity-70">({convertedCount})</span>
                </span>
              ),
            },
            {
              value: "CANCELLED",
              label: (
                <span>
                  Cancelled{" "}
                  <span className="ml-1 text-[11px] opacity-70">({cancelledCount})</span>
                </span>
              ),
            },
            {
              value: "EXPIRED",
              label: (
                <span>
                  Expired{" "}
                  <span className="ml-1 text-[11px] opacity-70">({expiredCount})</span>
                </span>
              ),
            },
          ]}
        />
      </div>

      {/* Reservations Table */}
      <div className="overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted select-none">
              <tr>
                <th className="px-4 font-medium">Unit</th>
                <th className="px-4 font-medium">Prospective Buyer</th>
                <th className="px-4 font-medium">Start Date</th>
                <th className="px-4 font-medium">Expires At</th>
                <th className="px-4 font-medium">Time Remaining</th>
                <th className="px-4 font-medium">Status</th>
                <th className="px-4 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="No reservations found"
                      description="Try adjusting your search or status filter, or create a new reservation."
                    />
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const countdown = formatCountdown(row.expiresAt, row.durationDays);
                  const hasToken = parseDecimal(row.tokenAmount ?? "0") > 0n;
                  const isRowActive = row.status === "ACTIVE" && !countdown.isExpired;
                  const isExpiredTokenHold =
                    row.status === "ACTIVE" && countdown.isExpired && hasToken;

                  return (
                    <tr
                      key={row.id}
                      className="h-[44px] transition-colors hover:bg-[#F8FAFC]"
                    >
                      <td className="px-4 py-2.5">
                        <Link
                          href={`/reservations/${row.id}`}
                          className="unit-code text-[13px] font-medium text-ink hover:text-primary hover:underline"
                        >
                          {formatUnitDisplayCode(row.unitCode, row.categoryName)}
                        </Link>
                        <p className="text-[11px] text-ink-muted">
                          {row.floorName} · {row.blockName}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-ink">{row.clientName}</span>
                        <p className="text-[11px] text-ink-muted tabular-nums">
                          {row.clientPhone}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-sans text-ink tabular-nums">
                        {new Date(row.startAt).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                        })}
                      </td>
                      <td className="px-4 py-2.5 font-sans text-ink tabular-nums">
                        {new Date(row.expiresAt).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.status === "ACTIVE" ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#EDF0F3]">
                              <div
                                className={cn(
                                  "h-full rounded-full transition-all duration-300",
                                  countdown.percentRemaining < 15
                                    ? "bg-bad"
                                    : "bg-primary",
                                )}
                                style={{
                                  width: `${Math.min(100, Math.max(0, countdown.percentRemaining))}%`,
                                }}
                              />
                            </div>
                            <span
                              className={cn(
                                "font-sans text-[12px] font-medium tabular-nums",
                                countdown.isUrgent || isExpiredTokenHold
                                  ? "font-semibold text-bad"
                                  : "text-ink",
                              )}
                            >
                              {isExpiredTokenHold ? "Manual cancel" : countdown.label}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[12px] text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.status === "ACTIVE" && (
                          <Pill
                            tone={
                              countdown.isExpired ? (hasToken ? "bad" : "muted") : "warn"
                            }
                          >
                            {countdown.isExpired
                              ? hasToken
                                ? "Expired · Token Held"
                                : "Expired"
                              : "Active Hold"}
                          </Pill>
                        )}
                        {row.status === "CONVERTED" && (
                          <Pill tone="available">Converted</Pill>
                        )}
                        {row.status === "CANCELLED" && <Pill tone="bad">Cancelled</Pill>}
                        {row.status === "EXPIRED" && <Pill tone="muted">Expired</Pill>}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {isRowActive ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <Button variant="secondary" size="sm" asChild>
                              <Link href={`/reservations/${row.id}`}>Extend</Link>
                            </Button>
                            <Button variant="primary" size="sm" asChild>
                              <Link
                                href={
                                  `/bookings/new?unitId=${row.unitId}&clientId=${row.clientId}&reservationId=${row.id}` as never
                                }
                              >
                                Convert
                              </Link>
                            </Button>
                          </div>
                        ) : (
                          <Button variant="secondary" size="sm" asChild>
                            <Link href={`/reservations/${row.id}`}>View</Link>
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
