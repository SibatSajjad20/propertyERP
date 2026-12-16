"use client";

import * as React from "react";
import Link from "next/link";
import {
  DownloadSimple,
  FileText,
  MagnifyingGlass,
  Plus,
  Printer,
  UploadSimple,
} from "@phosphor-icons/react";
import { Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatStrip, StatCell } from "@/components/ui/stat-strip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { AgreementCandidate, AgreementListItem } from "../queries";
import { UploadSignedAgreementDialog } from "./upload-signed-agreement-dialog";

interface AgreementsScreenProps {
  agreements: AgreementListItem[];
  candidates: AgreementCandidate[];
  preselectedBookingId?: string;
  preselectedSaleId?: string;
}

export function AgreementsScreen({
  agreements: initialAgreements,
  candidates = [],
}: AgreementsScreenProps) {
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [uploadDialogOpen, setUploadDialogOpen] = React.useState(false);
  const [uploadTargetAgreementId, setUploadTargetAgreementId] = React.useState<
    string | null
  >(null);

  const agreementOptions = React.useMemo(
    () =>
      initialAgreements.map((a) => ({
        id: a.id,
        agreementNo: a.agreementNo,
        unitDisplay: a.unitDisplay,
        clientName: a.clientName,
        hasSignedCopy: a.hasSignedCopy,
        signedFileName: a.signedFileName,
      })),
    [initialAgreements],
  );

  const candidateOptions = React.useMemo(() => {
    const existingBookingIds = new Set(
      initialAgreements.map((a) => a.bookingId).filter(Boolean),
    );
    const existingSaleIds = new Set(
      initialAgreements.map((a) => a.saleId).filter(Boolean),
    );
    return candidates
      .filter((c) =>
        c.kind === "BOOKING" ? !existingBookingIds.has(c.id) : !existingSaleIds.has(c.id),
      )
      .map((c) => ({
        kind: c.kind,
        id: c.id,
        refNo: c.refNo,
        unitDisplay: c.unitDisplay,
        clientName: c.clientName,
      }));
  }, [candidates, initialAgreements]);

  function openUploadDialog(agreementId: string | null = null) {
    setUploadTargetAgreementId(agreementId);
    setUploadDialogOpen(true);
  }

  const signedCount = initialAgreements.filter(
    (a) => a.status === "SIGNED_UPLOADED",
  ).length;
  const generatedCount = initialAgreements.filter((a) => a.status === "GENERATED").length;

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return initialAgreements.filter((a) => {
      if (statusFilter !== "ALL" && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.agreementNo.toLowerCase().includes(q) ||
        a.clientName.toLowerCase().includes(q) ||
        a.clientCnic.toLowerCase().includes(q) ||
        a.unitCode.toLowerCase().includes(q) ||
        a.unitDisplay.toLowerCase().includes(q)
      );
    });
  }, [initialAgreements, search, statusFilter]);

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5">
      <PageHeader
        title="Agreements"
        description="Maintain customer-wise Sale & Purchase Agreements linked to bookings and units. View, download, print, and upload signed copies."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              onClick={() => openUploadDialog(null)}
              disabled={agreementOptions.length === 0 && candidateOptions.length === 0}
            >
              <UploadSimple weight="light" className="size-4" />
              Upload Signed Agreement
            </Button>
            <Button variant="primary" size="md" asChild>
              <Link href="/agreements/new">
                <Plus weight="light" className="size-4" />
                New Agreement
              </Link>
            </Button>
          </div>
        }
      />

      {/* KPI StatStrip */}
      <StatStrip columns={4}>
        <StatCell
          label="Total Agreements"
          value={initialAgreements.length}
          subLine="customer records"
        />
        <StatCell
          label="Signed & Uploaded"
          value={signedCount}
          subLine="executed copies on file"
          valueClassName="text-available"
        />
        <StatCell
          label="Awaiting Signature"
          value={generatedCount}
          subLine="generated from template"
          valueClassName="text-reserved"
        />
        <StatCell
          label="Eligible Candidates"
          value={candidates.length}
          subLine="ready for agreement"
        />
      </StatStrip>

      {/* Filter Toolbar */}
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
            placeholder="Search agreement #, customer, CNIC, or unit…"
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
                    ({initialAgreements.length})
                  </span>
                </span>
              ),
            },
            {
              value: "SIGNED_UPLOADED",
              label: (
                <span>
                  Signed &amp; Uploaded{" "}
                  <span className="ml-1 text-[11px] opacity-70">({signedCount})</span>
                </span>
              ),
            },
            {
              value: "GENERATED",
              label: (
                <span>
                  Awaiting Sign{" "}
                  <span className="ml-1 text-[11px] opacity-70">({generatedCount})</span>
                </span>
              ),
            },
          ]}
        />
      </div>

      {/* Customer-wise Agreements Table */}
      <div className="overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted select-none">
              <tr>
                <th className="px-4 font-medium">Agreement #</th>
                <th className="px-4 font-medium">Customer</th>
                <th className="px-4 font-medium">Linked Unit / Booking</th>
                <th className="px-4 font-medium">Agreement Date</th>
                <th className="px-4 font-medium">Status</th>
                <th className="px-4 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      title="No agreements found"
                      description='Click "New Agreement" to generate a Sale & Purchase Agreement from the official template.'
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
                  <tr
                    key={row.id}
                    className="h-[44px] transition-colors hover:bg-[#F8FAFC]"
                  >
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/agreements/${row.id}` as never}
                        className="font-sans font-semibold text-primary tabular-nums hover:underline"
                      >
                        {row.agreementNo}
                      </Link>
                      <p className="text-[11px] text-ink-muted">
                        Completion: {row.anticipatedCompletionDate}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-ink">{row.clientName}</p>
                      <p className="font-sans text-[11px] text-ink-muted tabular-nums">
                        {row.clientCnic} · {row.clientPhone}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/units/${row.unitId}` as never}
                        className="unit-code font-medium text-ink hover:text-primary hover:underline"
                      >
                        {row.unitDisplay}
                      </Link>
                      <p className="text-[11px] text-ink-muted">
                        {row.floorName} · {row.categoryName}
                        {row.bookingNo ? ` · ${row.bookingNo}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-ink tabular-nums">
                      {new Date(row.agreementDate).toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </td>
                    <td className="px-4 py-2.5">
                      {row.status === "SIGNED_UPLOADED" ? (
                        <Pill tone="available">Signed Uploaded</Pill>
                      ) : row.status === "GENERATED" ? (
                        <Pill tone="accent">Generated</Pill>
                      ) : (
                        <Pill tone="muted">Draft</Pill>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button variant="secondary" size="sm" asChild>
                          <a
                            href={`/api/documents/agreement/${row.id}/pdf`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="View / Print Agreement PDF"
                          >
                            <Printer weight="light" className="size-3.5" />
                            View / Print
                          </a>
                        </Button>
                        <Button variant="secondary" size="iconSm" asChild>
                          <a
                            href={`/api/documents/agreement/${row.id}/pdf?download=1`}
                            title="Download Agreement PDF"
                            aria-label={`Download ${row.agreementNo} PDF`}
                          >
                            <DownloadSimple weight="light" className="size-3.5" />
                          </a>
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openUploadDialog(row.id)}
                          title={
                            row.hasSignedCopy
                              ? "Replace scanned signed agreement"
                              : "Upload scanned signed agreement"
                          }
                        >
                          <UploadSimple weight="light" className="size-3.5" />
                          {row.hasSignedCopy ? "Replace Signed" : "Upload Signed"}
                        </Button>
                        <Button variant="secondary" size="sm" asChild>
                          <Link href={`/agreements/${row.id}` as never}>
                            <FileText weight="light" className="size-3.5" />
                            Manage
                          </Link>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      <UploadSignedAgreementDialog
        open={uploadDialogOpen}
        onOpenChange={setUploadDialogOpen}
        agreements={agreementOptions}
        candidates={candidateOptions}
        initialAgreementId={uploadTargetAgreementId}
      />
    </div>
  );
}
