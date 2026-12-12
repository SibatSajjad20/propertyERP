"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { Pill } from "@/components/ui/badge";
import { PaymentProofViewerButton } from "@/features/documents/components/payment-proof-viewer-dialog";
import { formatPkr } from "@/lib/money";
import type {
  PaymentProofReportRow,
  PaymentProofsReportData,
} from "../payment-proofs-queries";
import { ReportShell } from "./report-shell";

interface PaymentProofsReportScreenProps {
  data: PaymentProofsReportData;
  filterOptions: {
    blocks: Array<{ id: string; name: string }>;
    floors: Array<{ id: string; name: string; level: number }>;
    categories: Array<{ id: string; name: string }>;
  };
}

function formatDateHeader(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown Date";
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateTimeShort(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PaymentProofsReportScreen({
  data,
  filterOptions,
}: PaymentProofsReportScreenProps) {
  const groupedByDate = React.useMemo(() => {
    const groups = new Map<
      string,
      { label: string; rows: PaymentProofReportRow[]; uploaded: number }
    >();
    for (const row of data.rows) {
      const key = formatDateKey(row.paidAt);
      let group = groups.get(key);
      if (!group) {
        group = { label: formatDateHeader(row.paidAt), rows: [], uploaded: 0 };
        groups.set(key, group);
      }
      group.rows.push(row);
      if (row.proofPath) group.uploaded += 1;
    }
    return Array.from(groups.entries());
  }, [data.rows]);

  const stats = [
    {
      label: "Total Payments",
      value: String(data.stats.totalCount),
      subValue: formatPkr(data.stats.totalAmountPkr),
      tone: "primary" as const,
    },
    {
      label: "Proofs Uploaded",
      value: String(data.stats.uploadedCount),
      subValue:
        data.stats.totalCount > 0
          ? `${Math.round((data.stats.uploadedCount / data.stats.totalCount) * 100)}% verified`
          : "0% verified",
      tone: "available" as const,
    },
    {
      label: "Missing Proof",
      value: String(data.stats.missingCount),
      subValue: "Needs receipt/cheque scan",
      tone: data.stats.missingCount > 0 ? ("bad" as const) : ("neutral" as const),
    },
  ];

  return (
    <ReportShell
      title="Payment Proofs & Receipt Matching"
      description="Date-wise uploaded receipt and cheque proofs matched against payment timestamps."
      exportType="collections"
      stats={stats}
      filterOptions={filterOptions}
      filterConfig={{
        showFloors: true,
        showBlocks: true,
        showCategories: true,
        showStatus: true,
        statusOptions: [
          { value: "UPLOADED", label: "Proof Uploaded" },
          { value: "MISSING", label: "Missing Proof" },
        ],
        showSearch: true,
        searchPlaceholder: "Search receipt #, unit, client, cheque #...",
      }}
    >
      <div className="space-y-4">
        {groupedByDate.length === 0 ? (
          <div className="card rounded-[12px] p-12 text-center text-[13px] text-ink-muted">
            No payments match the selected date range and filters.
          </div>
        ) : (
          groupedByDate.map(([dateKey, group]) => (
            <div key={dateKey} className="card overflow-hidden rounded-[12px]">
              <div className="bg-surface-muted/40 flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">
                    {group.label}
                  </span>
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    ({group.rows.length} payment{group.rows.length === 1 ? "" : "s"})
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-medium text-available">
                    <CheckCircle className="h-3.5 w-3.5" weight="light" />
                    {group.uploaded} uploaded
                  </span>
                  {group.rows.length - group.uploaded > 0 && (
                    <span className="inline-flex items-center gap-1 font-medium text-bad">
                      <WarningCircle className="h-3.5 w-3.5" weight="light" />
                      {group.rows.length - group.uploaded} missing
                    </span>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="h-[36px] border-b border-line bg-[#FAFBFC] text-[11.5px] font-medium text-ink-muted select-none">
                    <tr>
                      <th className="px-4 font-medium">Payment Time</th>
                      <th className="px-4 font-medium">Receipt #</th>
                      <th className="px-4 font-medium">Type</th>
                      <th className="px-4 font-medium">Client / Unit</th>
                      <th className="px-4 font-medium">Method &amp; Instrument</th>
                      <th className="px-4 text-right font-medium">Amount</th>
                      <th className="px-4 font-medium">Proof Uploaded At</th>
                      <th className="px-4 text-right font-medium">Proof</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {group.rows.map((r) => (
                      <tr
                        key={r.id}
                        className="h-[48px] transition-colors hover:bg-[#F8FAFC]"
                      >
                        <td className="px-4 py-2 whitespace-nowrap text-ink tabular-nums">
                          {formatTime(r.paidAt)}
                        </td>
                        <td className="px-4 py-2 font-medium whitespace-nowrap">
                          <Link
                            href={r.linkHref as Route}
                            className="text-primary tabular-nums hover:underline"
                          >
                            {r.receiptNo}
                          </Link>
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          <Pill tone="neutral">{r.sourceLabel}</Pill>
                        </td>
                        <td className="px-4 py-2">
                          <div className="font-medium text-ink">{r.clientName}</div>
                          <div className="text-[11px] text-ink-muted">
                            <span className="unit-code font-medium text-ink">
                              {r.unitCode}
                            </span>{" "}
                            · {r.floorName}
                          </div>
                        </td>
                        <td className="px-4 py-2 text-ink-muted">
                          <div className="font-medium text-ink">
                            {r.method.replace(/_/g, " ")}
                          </div>
                          {(r.chequeNo || r.bank) && (
                            <div className="text-[11px] text-ink-muted">
                              {[r.chequeNo, r.bank].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right font-semibold whitespace-nowrap text-ink tabular-nums">
                          {formatPkr(r.amountPkr)}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap text-ink-muted tabular-nums">
                          {r.proofUploadedAt ? (
                            formatDateTimeShort(r.proofUploadedAt)
                          ) : (
                            <span className="text-[11px] font-medium text-bad">
                              Missing
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">
                          <PaymentProofViewerButton
                            proofPath={r.proofPath}
                            proofMimeType={r.proofMimeType}
                            signedUrl={r.signedUrl}
                            receiptNo={r.receiptNo}
                            paidAt={r.paidAt}
                            proofUploadedAt={r.proofUploadedAt}
                            compact
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </div>
    </ReportShell>
  );
}
