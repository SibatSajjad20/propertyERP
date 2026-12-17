"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import type { TransferRequestStatus, UserRole } from "@/db/schema/enums";
import { BreadcrumbSet } from "@/components/app-shell/breadcrumb-set";
import { PageHeader } from "@/components/page-header";
import { Pill } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatPkr } from "@/lib/money";
import type { TransferListItem } from "../queries";

const STATUS_LABEL: Record<TransferRequestStatus, string> = {
  PENDING_APPROVAL: "Pending approval",
  APPROVED: "Approved",
  SIGNED_UPLOADED: "Signed uploaded",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export function TransfersScreen({
  requests,
}: {
  requests: TransferListItem[];
  role: UserRole;
}) {
  const [status, setStatus] = React.useState<TransferRequestStatus | "ALL">("ALL");
  const visible =
    status === "ALL" ? requests : requests.filter((row) => row.status === status);
  const pending = requests.filter((row) => row.status === "PENDING_APPROVAL").length;

  return (
    <div className="space-y-6">
      <BreadcrumbSet parent={["Sales"]} current="Transfers" />
      <PageHeader
        title="Unit transfers"
        description="Admin approval, printed transfer agreement, and a signed upload before ownership moves."
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-ink-muted">
          {pending} pending approval · {requests.length} total
        </p>
        <Select
          value={status}
          onValueChange={(value) => setStatus(value as typeof status)}
        >
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {visible.length === 0 ? (
        <p className="rounded-[12px] border border-border bg-surface p-5 text-[13px] text-ink-muted">
          No transfer requests in this view.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-border bg-surface">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-subtle text-[12px] text-ink-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Transfer</th>
                <th className="px-4 py-2.5 font-medium">Unit</th>
                <th className="px-4 py-2.5 font-medium">From</th>
                <th className="px-4 py-2.5 font-medium">To</th>
                <th className="px-4 py-2.5 font-medium">Fee</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/transfers/${row.id}` as Route}
                      className="font-medium text-primary hover:underline"
                    >
                      {row.transferNo}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="unit-code">{row.unitCode}</span>
                    <span className="text-ink-muted"> · {row.floorName}</span>
                  </td>
                  <td className="px-4 py-2.5">{row.fromName}</td>
                  <td className="px-4 py-2.5">{row.toName}</td>
                  <td className="px-4 py-2.5 tabular-nums">
                    {formatPkr(row.feeAmountPkr)}
                  </td>
                  <td className="px-4 py-2.5">
                    <Pill>{STATUS_LABEL[row.status]}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
