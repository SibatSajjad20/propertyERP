/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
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
import { isImportedPlaceholderSale } from "@/features/import/sold-placeholder";
import { CorrectImportedSaleDialog } from "./correct-imported-sale-dialog";

interface SoldScreenProps {
  initialData: {
    rows: Array<{
      id: string;
      saleType: string;
      unitId: string;
      unitCode: string;
      unitNumber: string;
      floorName: string;
      blockName: string;
      categoryName: string;
      clientId: string;
      clientName: string;
      clientPhone: string;
      clientCnic: string;
      pricePkr: string;
      soldAt: Date;
      status: string;
      bookingNo: string | null;
      bookingId: string | null;
      serialNo: number;
      applicationFormNo: string;
      registrationNo: string;
      isJoint?: boolean;
      unitVersion?: number;
      reference?: string | null;
    }>;
    kpi: {
      totalSold: number;
      totalVolumePkr: string;
      avgPricePkr: string;
    };
  };
}

export function SoldScreen({ initialData }: SoldScreenProps) {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [correcting, setCorrecting] = React.useState<{
    unitId: string;
    unitCode: string;
    expectedVersion: number;
  } | null>(null);

  const activeCount = initialData.rows.filter((r) => r.status === "ACTIVE").length;
  const boughtBackCount = initialData.rows.filter(
    (r) => r.status === "BOUGHT_BACK",
  ).length;

  const filteredRows = React.useMemo(() => {
    let rows = initialData.rows;
    if (statusFilter !== "ALL") {
      rows = rows.filter((r) => r.status === statusFilter);
    }
    if (!search.trim()) return rows;
    const term = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        r.unitCode.toLowerCase().includes(term) ||
        r.clientName.toLowerCase().includes(term) ||
        r.clientCnic.toLowerCase().includes(term) ||
        (r.bookingNo && r.bookingNo.toLowerCase().includes(term)) ||
        String(r.serialNo).includes(term) ||
        r.applicationFormNo.toLowerCase().includes(term) ||
        r.registrationNo.toLowerCase().includes(term),
    );
  }, [initialData.rows, search, statusFilter]);

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5">
      <PageHeader
        title="Sold Units"
        description="Completed commercial sales, fully paid bookings, and ownership archive."
        actions={
          <Button variant="primary" size="md" asChild>
            <Link href={"/sold/new" as never}>
              <Plus weight="light" className="size-4" />
              New direct sale
            </Link>
          </Button>
        }
      />

      {/* KPI StatStrip */}
      <StatStrip columns={3}>
        <StatCell
          label="Total Units Sold"
          value={initialData.kpi.totalSold}
          subLine="commercial sales"
        />
        <StatCell
          label="Total Realized Volume"
          value={formatPkrCompact(initialData.kpi.totalVolumePkr).replace(/^Rs\s+/, "")}
          prefixRs
          subLine={formatPkr(initialData.kpi.totalVolumePkr)}
          valueClassName="text-available"
        />
        <StatCell
          label="Average Unit Price"
          value={formatPkrCompact(initialData.kpi.avgPricePkr).replace(/^Rs\s+/, "")}
          prefixRs
          subLine={formatPkr(initialData.kpi.avgPricePkr)}
        />
      </StatStrip>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[260px] flex-1 sm:max-w-sm">
          <MagnifyingGlass
            weight="light"
            className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-muted"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search serial, form no, unit, owner…"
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
                  Active Sold{" "}
                  <span className="ml-1 text-[11px] opacity-70">({activeCount})</span>
                </span>
              ),
            },
            {
              value: "BOUGHT_BACK",
              label: (
                <span>
                  Bought Back{" "}
                  <span className="ml-1 text-[11px] opacity-70">({boughtBackCount})</span>
                </span>
              ),
            },
          ]}
        />
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted select-none">
              <tr>
                <th className="px-4 font-medium">Unit</th>
                <th className="px-4 font-medium">Form No</th>
                <th className="px-4 font-medium">Owner</th>
                <th className="px-4 font-medium">Sale Type</th>
                <th className="px-4 text-right font-medium">Sale Price</th>
                <th className="px-4 font-medium">Sold Date</th>
                <th className="px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="No sold units found"
                      description="Completed bookings and direct sales will appear here."
                    />
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => router.push(`/sold/${row.id}` as never)}
                    className="h-[44px] cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                  >
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="unit-code text-[13px] font-semibold text-primary">
                          {row.unitCode}
                        </span>
                        {row.isJoint ? <JointBadge /> : null}
                      </span>
                      <p className="text-[11px] text-ink-muted">
                        {row.floorName} · {row.blockName}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-sans text-[13px] font-semibold text-ink tabular-nums">
                        {row.serialNo}
                      </span>
                      <p className="font-sans text-[11px] text-ink-muted tabular-nums">
                        {row.applicationFormNo} · {row.registrationNo}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-ink">{row.clientName}</span>
                      <p className="text-[11px] text-ink-muted tabular-nums">
                        {row.clientPhone}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-[12px]">
                      {row.saleType === "DIRECT_SALE" ? (
                        <span className="font-medium text-ink">Direct Sale</span>
                      ) : (
                        <div>
                          <span className="font-medium text-ink">Completed Booking</span>
                          {row.bookingNo && (
                            <p className="font-sans text-[11px] text-ink-muted tabular-nums">
                              {row.bookingNo}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-ink tabular-nums">
                      {formatPkr(row.pricePkr)}
                    </td>
                    <td className="px-4 py-2.5 font-sans text-ink tabular-nums">
                      {new Date(row.soldAt).toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        {row.status === "ACTIVE" ? (
                          <Pill tone="sold">Sold</Pill>
                        ) : (
                          <Pill tone="muted">Bought Back</Pill>
                        )}
                        {row.status === "ACTIVE" &&
                        row.unitVersion &&
                        isImportedPlaceholderSale({
                          bookingId: row.bookingId,
                          reference: row.reference,
                          clientCnic: row.clientCnic,
                        }) ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={(event) => {
                              event.stopPropagation();
                              setCorrecting({
                                unitId: row.unitId,
                                unitCode: row.unitCode,
                                expectedVersion: row.unitVersion!,
                              });
                            }}
                          >
                            Correct
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {correcting ? (
        <CorrectImportedSaleDialog
          open
          onOpenChange={(open) => {
            if (!open) setCorrecting(null);
          }}
          unitId={correcting.unitId}
          unitCode={correcting.unitCode}
          expectedVersion={correcting.expectedVersion}
          onCorrected={() => setCorrecting(null)}
        />
      ) : null}
    </div>
  );
}
