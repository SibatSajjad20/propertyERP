"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pill } from "@/components/ui/badge";
import { PaymentProofViewerButton } from "@/features/documents/components/payment-proof-viewer-dialog";
import { formatPkr, formatPkrCompact, parseDecimal } from "@/lib/money";
import type { CommissionStatus } from "@/db/schema/enums";
import type { CommissionsReportData, FilterOptions } from "../queries";
import { ReportShell, type ReportStatCard } from "./report-shell";

export interface CommissionsReportScreenProps {
  data: CommissionsReportData;
  filterOptions: FilterOptions;
}

function statusPill(status: CommissionStatus): {
  label: string;
  tone: "available" | "reserved" | "muted" | "sold";
} {
  switch (status) {
    case "PAID":
      return { label: "Paid", tone: "available" };
    case "PARTIAL":
      return { label: "Partial", tone: "reserved" };
    case "RECOVERED":
      return { label: "Recovered", tone: "sold" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "muted" };
    default:
      return { label: "Pending", tone: "reserved" };
  }
}

export function CommissionsReportScreen({
  data,
  filterOptions,
}: CommissionsReportScreenProps) {
  const router = useRouter();

  const stats: ReportStatCard[] = [
    {
      label: "Commissioned Deals",
      value: String(data.kpi.totalDeals),
      tone: "primary",
    },
    {
      label: "Agreed Commission",
      value: formatPkrCompact(data.kpi.totalAgreedPkr),
      tone: "primary",
    },
    {
      label: "Paid to Middlemen",
      value: formatPkrCompact(data.kpi.totalPaidPkr),
      tone: "available",
    },
    {
      label: "Pending Payable",
      value: formatPkrCompact(data.kpi.totalPendingPkr),
      tone: "accent",
    },
    {
      label: "Recovered (Buyback/Return)",
      value: formatPkrCompact(data.kpi.totalRecoveredPkr),
      tone: "bad",
    },
  ];

  return (
    <ReportShell
      title="Middleman Commissions Report"
      description="Internal ledger of broker/middleman commissions, payout progress, payment proofs, and buyback recoveries."
      exportType="commissions"
      stats={stats}
      filterConfig={{
        showFloors: true,
        showCategories: true,
        showStatus: true,
        statusOptions: [
          { value: "PENDING", label: "Pending" },
          { value: "PARTIAL", label: "Partial" },
          { value: "PAID", label: "Paid" },
          { value: "RECOVERED", label: "Recovered" },
          { value: "CANCELLED", label: "Cancelled" },
        ],
        showSearch: true,
        searchPlaceholder: "Search middleman, CNIC, phone, booking #, unit...",
      }}
      filterOptions={filterOptions}
    >
      <div className="overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--surface)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left font-sans text-[12px]">
            <thead className="h-[38px] border-b border-[var(--line)] bg-[#FAFBFC] text-[12px] font-medium text-[var(--ink-muted)] select-none">
              <tr>
                <th className="px-4 font-medium">Booking #</th>
                <th className="px-3 font-medium">Unit</th>
                <th className="px-4 font-medium">Middleman</th>
                <th className="px-3 font-medium">CNIC</th>
                <th className="px-3 font-medium">Phone</th>
                <th className="px-3 text-right font-medium">Net Price</th>
                <th className="px-3 text-right font-medium">Commission</th>
                <th className="px-3 text-right font-medium">Paid</th>
                <th className="px-3 text-right font-medium">Pending</th>
                <th className="px-3 font-medium">Method / Ref</th>
                <th className="px-3 text-center font-medium">Proof</th>
                <th className="px-3 text-center font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {data.rows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-8 text-center text-ink-muted">
                    No commission records found for the selected filters.
                  </td>
                </tr>
              ) : (
                data.rows.map((row) => {
                  const pill = statusPill(row.status);
                  return (
                    <tr
                      key={row.commissionId}
                      onClick={() => router.push(`/bookings/${row.bookingId}`)}
                      className="h-[46px] cursor-pointer transition-colors hover:bg-[#F8FAFC]"
                    >
                      <td className="px-4 py-2 font-sans text-[11px] font-semibold text-primary tabular-nums">
                        {row.bookingNo}
                      </td>
                      <td className="unit-code px-3 py-2 text-[12px] font-medium text-ink">
                        {row.unitCode}
                      </td>
                      <td className="px-4 py-2 font-medium text-ink">{row.brokerName}</td>
                      <td className="px-3 py-2 font-sans text-[11px] text-ink-muted tabular-nums">
                        {row.brokerCnic}
                      </td>
                      <td className="px-3 py-2 font-sans text-[11px] text-ink-muted tabular-nums">
                        {row.brokerPhone}
                      </td>
                      <td className="px-3 py-2 text-right text-ink-muted tabular-nums">
                        {formatPkr(row.netPricePkr)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-ink tabular-nums">
                        <div>{formatPkr(row.commissionAmountPkr)}</div>
                        {row.commissionType === "PERCENT" && (
                          <div className="text-[10.5px] font-normal text-ink-muted">
                            {row.commissionInputValue}%
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-available tabular-nums">
                        {formatPkr(row.paidAmountPkr)}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-ink tabular-nums">
                        {parseDecimal(row.pendingAmountPkr) > 0n
                          ? formatPkr(row.pendingAmountPkr)
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-[11.5px] text-ink-muted">
                        <div>{row.latestMethod ?? "—"}</div>
                        {row.latestReceiptNo && (
                          <div className="text-[10.5px] text-ink">
                            Ref #{row.latestReceiptNo}
                          </div>
                        )}
                      </td>
                      <td
                        className="px-3 py-2 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <PaymentProofViewerButton
                          proofPath={row.latestProofPath}
                          proofMimeType={row.latestProofMimeType}
                          signedUrl={row.latestProofSignedUrl}
                          receiptNo={row.latestReceiptNo ?? row.bookingNo}
                          paidAt={row.latestPaidAt}
                          compact
                        />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <Pill tone={pill.tone}>{pill.label}</Pill>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </ReportShell>
  );
}
