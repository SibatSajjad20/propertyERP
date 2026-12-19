"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatStrip, StatCell } from "@/components/ui/stat-strip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Pill } from "@/components/ui/badge";
import { JointBadge } from "./joint-badge";
import { formatPkr, formatPkrCompact } from "@/lib/money";
import { cn } from "@/lib/cn";

interface BookingsScreenProps {
  initialData: {
    rows: Array<{
      id: string;
      bookingNo: string;
      serialNo: number;
      applicationFormNo: string;
      registrationNo: string;
      status: string;
      listPrice: string;
      netPrice: string;
      downPayment: string;
      paidTotal: string;
      paidPercent: number;
      unitId: string;
      unitCode: string;
      floorName: string;
      blockName: string;
      clientId: string;
      clientName: string;
      clientPhone: string;
      clientCnic: string;
      createdAt: Date;
      isJoint?: boolean;
    }>;
    kpi: {
      activeBookings: number;
      collectedPkr: string;
      outstandingPkr: string;
      overduePkr: string;
    };
  };
}

export function BookingsScreen({ initialData }: BookingsScreenProps) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [search, setSearch] = React.useState("");

  const filteredRows = React.useMemo(() => {
    return initialData.rows.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (search.trim()) {
        const term = search.trim().toLowerCase();
        return (
          r.bookingNo.toLowerCase().includes(term) ||
          String(r.serialNo).includes(term) ||
          r.applicationFormNo.toLowerCase().includes(term) ||
          r.registrationNo.toLowerCase().includes(term) ||
          r.unitCode.toLowerCase().includes(term) ||
          r.clientName.toLowerCase().includes(term) ||
          r.clientCnic.toLowerCase().includes(term) ||
          r.clientPhone.toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [initialData.rows, statusFilter, search]);

  const overdueVal = Number(initialData.kpi.overduePkr) || 0;
  const activeCount = initialData.rows.filter((r) => r.status === "ACTIVE").length;
  const completedCount = initialData.rows.filter((r) => r.status === "COMPLETED").length;
  const returnedCount = initialData.rows.filter((r) => r.status === "RETURNED").length;
  const cancelledCount = initialData.rows.filter((r) => r.status === "CANCELLED").length;
  const pendingDiscountCount = initialData.rows.filter(
    (r) => r.status === "PENDING_DISCOUNT",
  ).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5">
      <PageHeader
        title="Bookings"
        description="Track active commercial bookings, installment progress, and payment collections."
        actions={
          <Button variant="primary" size="md" asChild>
            <Link href={"/bookings/new" as never}>
              <Plus weight="light" className="size-4" />
              New booking
            </Link>
          </Button>
        }
      />

      {/* KPI StatStrip */}
      <StatStrip columns={4}>
        <StatCell
          label="Active Bookings"
          value={initialData.kpi.activeBookings}
          suffix="units"
          subLine={`${initialData.rows.length} total recorded`}
        />
        <StatCell
          label="Collected Total"
          value={formatPkrCompact(initialData.kpi.collectedPkr).replace(/^Rs\s+/, "")}
          prefixRs
          valueClassName="text-available"
          subLine={formatPkr(initialData.kpi.collectedPkr)}
        />
        <StatCell
          label="Outstanding Balance"
          value={formatPkrCompact(initialData.kpi.outstandingPkr).replace(/^Rs\s+/, "")}
          prefixRs
          subLine={formatPkr(initialData.kpi.outstandingPkr)}
        />
        <StatCell
          label="Overdue Amount"
          value={formatPkrCompact(initialData.kpi.overduePkr).replace(/^Rs\s+/, "")}
          prefixRs
          valueClassName={overdueVal > 0 ? "text-bad" : "text-available"}
          subLine={
            overdueVal > 0 ? formatPkr(initialData.kpi.overduePkr) : "Nothing overdue"
          }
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
            placeholder="Search serial, form no, unit, client…"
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
              value: "PENDING_DISCOUNT",
              label: (
                <span>
                  Pending{" "}
                  <span className="ml-1 text-[11px] opacity-70">
                    ({pendingDiscountCount})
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
              value: "COMPLETED",
              label: (
                <span>
                  Completed{" "}
                  <span className="ml-1 text-[11px] opacity-70">({completedCount})</span>
                </span>
              ),
            },
            {
              value: "RETURNED",
              label: (
                <span>
                  Returned{" "}
                  <span className="ml-1 text-[11px] opacity-70">({returnedCount})</span>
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
          ]}
        />
      </div>

      {/* Bookings Table */}
      <div className="overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted select-none">
              <tr>
                <th className="px-4 font-medium">Serial / Form No</th>
                <th className="px-4 font-medium">Unit</th>
                <th className="px-4 font-medium">Client</th>
                <th className="px-4 text-right font-medium">Net Price</th>
                <th className="w-48 px-4 font-medium">Paid %</th>
                <th className="px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      title="No bookings found"
                      description="Try adjusting your search or status filter, or create a new booking."
                    />
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => router.push(`/bookings/${row.id}` as never)}
                    className="h-[44px] cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                  >
                    <td className="px-4 py-2.5">
                      <span className="font-sans text-[13px] font-semibold text-primary tabular-nums">
                        #{row.serialNo}
                      </span>
                      <p className="font-sans text-[11px] text-ink-muted tabular-nums">
                        {row.applicationFormNo}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="unit-code text-[13px] font-medium text-ink">
                        {row.unitCode}
                      </span>
                      <p className="text-[11px] text-ink-muted">
                        {row.floorName} · {row.blockName}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-1.5">
                        <span className="font-medium text-ink">{row.clientName}</span>
                        {row.isJoint ? <JointBadge /> : null}
                      </span>
                      <p className="text-[11px] text-ink-muted tabular-nums">
                        {row.clientCnic || row.clientPhone}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-ink tabular-nums">
                      {formatPkr(row.netPrice)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-ink-muted tabular-nums">
                          <span>{formatPkrCompact(row.paidTotal)}</span>
                          <span className="font-semibold text-ink">
                            {row.paidPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF0F3]">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              row.status === "COMPLETED" ? "bg-available" : "bg-primary",
                            )}
                            style={{
                              width: `${Math.min(100, Math.max(0, row.paidPercent))}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {row.status === "PENDING_DISCOUNT" && (
                        <Pill tone="warn">Pending discount</Pill>
                      )}
                      {row.status === "ACTIVE" && <Pill tone="primary">Active</Pill>}
                      {row.status === "COMPLETED" && (
                        <Pill tone="available">Completed</Pill>
                      )}
                      {row.status === "RETURNED" && <Pill tone="muted">Returned</Pill>}
                      {row.status === "CANCELLED" && <Pill tone="bad">Cancelled</Pill>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
