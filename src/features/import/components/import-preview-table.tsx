"use client";

import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  CheckCircle,
  WarningCircle,
  XCircle,
  DownloadSimple,
  ArrowCounterClockwise,
  UploadSimple,
} from "@phosphor-icons/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatPkr } from "@/lib/money";
import type { ImportMode, ValidatedImportRow } from "../types";

interface ImportPreviewTableProps {
  fileName: string;
  mode: ImportMode;
  rows: ValidatedImportRow[];
  headers: string[];
  onCommit: () => void;
  onRemap: () => void;
  onDownloadErrors: () => void;
  committing: boolean;
}

type FilterTab = "ALL" | "VALID" | "WARNING" | "ERROR" | "SKIPPED";

const ROW_COLS =
  "grid grid-cols-[52px_96px_minmax(260px,1.8fr)_118px_72px_100px_96px_108px_104px_minmax(120px,1fr)] items-center gap-x-3";
const ROW_MIN = "min-w-[1180px]";

function modeLabel(mode: ImportMode): string {
  if (mode === "CREATE_ONLY") return "Create new only";
  if (mode === "UPSERT") return "Upsert by unit code";
  return "Create + update existing";
}

function issueText(item: ValidatedImportRow): {
  text: string;
  title: string;
  tone: string;
} {
  if (item.errors.length > 0) {
    const extra = item.errors.length > 1 ? ` (+${item.errors.length - 1} more)` : "";
    return {
      text: `${item.errors[0]}${extra}`,
      title: item.errors.join("; "),
      tone: "font-medium text-bad",
    };
  }
  if (item.warnings.length > 0) {
    const extra = item.warnings.length > 1 ? ` (+${item.warnings.length - 1} more)` : "";
    return {
      text: `${item.warnings[0]}${extra}`,
      title: item.warnings.join("; "),
      tone: "text-[#B54708]",
    };
  }
  return {
    text: "All validation checks passed",
    title: "All validation checks passed",
    tone: "text-available",
  };
}

export function ImportPreviewTable({
  fileName,
  mode,
  rows,
  onCommit,
  onRemap,
  onDownloadErrors,
  committing,
}: ImportPreviewTableProps) {
  const [filter, setFilter] = React.useState<FilterTab>("ALL");

  const validCount = rows.filter((r) => r.status === "VALID").length;
  const warningCount = rows.filter((r) => r.status === "WARNING").length;
  const errorCount = rows.filter((r) => r.status === "ERROR").length;
  const skippedCount = rows.filter((r) => r.status === "SKIPPED").length;
  const importableCount = validCount + warningCount;
  const countsMatch =
    validCount + warningCount + errorCount + skippedCount === rows.length;

  const filteredRows = React.useMemo(() => {
    if (filter === "VALID") return rows.filter((r) => r.status === "VALID");
    if (filter === "WARNING") return rows.filter((r) => r.status === "WARNING");
    if (filter === "ERROR") return rows.filter((r) => r.status === "ERROR");
    if (filter === "SKIPPED") return rows.filter((r) => r.status === "SKIPPED");
    return rows;
  }, [rows, filter]);

  const parentRef = React.useRef<HTMLDivElement>(null);

  // eslint-disable-next-line react-hooks/incompatible-library -- required virtualizer API
  const rowVirtualizer = useVirtualizer({
    count: filteredRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 44,
    overscan: 12,
  });

  const canCommit = importableCount > 0;

  const filters: Array<{
    id: FilterTab;
    label: string;
    count: number;
    icon?: React.ReactNode;
    active: string;
    countClass: string;
  }> = [
    {
      id: "ALL",
      label: "All",
      count: rows.length,
      active: "border-primary bg-primary-soft text-primary",
      countClass: "text-ink-muted",
    },
    {
      id: "VALID",
      label: "Valid",
      count: validCount,
      icon: <CheckCircle weight="light" className="size-4 text-available" />,
      active:
        "border-available bg-[color-mix(in_srgb,var(--available)_10%,transparent)] text-available",
      countClass: "text-available",
    },
    {
      id: "WARNING",
      label: "Warnings",
      count: warningCount,
      icon: <WarningCircle weight="light" className="size-4 text-[#B54708]" />,
      active: "border-[#B7791F] bg-[#FEF6EE] text-[#B54708]",
      countClass: "text-[#B54708]",
    },
    {
      id: "SKIPPED",
      label: "Skipped",
      count: skippedCount,
      active: "border-line-strong bg-subtle text-ink",
      countClass: "text-ink-muted",
    },
    {
      id: "ERROR",
      label: "Errors",
      count: errorCount,
      icon: <XCircle weight="light" className="size-4 text-bad" />,
      active: "border-bad bg-bad-soft text-bad",
      countClass: "text-bad",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-[12px] border border-line bg-surface p-5 shadow-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
              File
            </p>
            <p
              className="mt-0.5 truncate text-[13px] font-medium text-ink"
              title={fileName}
            >
              {fileName}
            </p>
            <p className="mt-0.5 text-[12px] text-ink-muted">{modeLabel(mode)}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {errorCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="md"
                leftIcon={<DownloadSimple weight="light" className="size-4 text-bad" />}
                onClick={onDownloadErrors}
              >
                Error rows
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<ArrowCounterClockwise weight="light" className="size-4" />}
              onClick={onRemap}
              disabled={committing}
            >
              Re-map
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              loading={committing}
              disabled={!canCommit || committing}
              leftIcon={<UploadSimple weight="light" className="size-4" />}
              onClick={onCommit}
            >
              Import {importableCount} rows
            </Button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {filters.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-[13px] font-medium transition-colors",
                filter === tab.id
                  ? tab.active
                  : "border-line bg-surface text-ink hover:bg-subtle",
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <span className={cn("font-sans text-[12px] tabular-nums", tab.countClass)}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-[12px] border border-line bg-surface shadow-card">
        <div className="overflow-x-auto">
          <div className={ROW_MIN}>
            <div
              className={cn(
                ROW_COLS,
                "border-b border-line-strong bg-subtle/50 px-5 py-2.5 text-[11px] font-medium tracking-wider text-ink-muted uppercase select-none",
              )}
            >
              <div>Row</div>
              <div>Status</div>
              <div>Validation</div>
              <div>Code</div>
              <div>Floor</div>
              <div>Category</div>
              <div className="text-right">Net area</div>
              <div className="text-right">Rate</div>
              <div>Availability</div>
              <div>Buyer / notes</div>
            </div>

            <div ref={parentRef} className="relative h-[460px] overflow-y-auto">
              {filteredRows.length === 0 ? (
                <div className="flex h-full items-center justify-center text-[13px] text-ink-muted">
                  No rows match the selected filter ({filter.toLowerCase()}).
                </div>
              ) : (
                <div
                  style={{
                    height: `${rowVirtualizer.getTotalSize()}px`,
                    width: "100%",
                    position: "relative",
                  }}
                >
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const item = filteredRows[virtualRow.index];
                    if (!item) return null;
                    const c = item.cleaned;
                    const issue = issueText(item);

                    return (
                      <div
                        key={item.rowIndex}
                        data-index={virtualRow.index}
                        ref={rowVirtualizer.measureElement}
                        className={cn(
                          ROW_COLS,
                          "absolute top-0 left-0 w-full border-b border-line px-5 py-2 text-[12px] transition-colors hover:bg-[#F8FAFC]",
                          item.status === "ERROR" && "bg-bad-soft/40",
                          item.status === "WARNING" && "bg-[#FEF6EE]/50",
                        )}
                        style={{
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        <div className="font-sans text-[11px] text-ink-muted tabular-nums">
                          #{item.rowIndex + 1}
                        </div>

                        <div>
                          {item.status === "VALID" && (
                            <Badge tone="available" showDot={true}>
                              Valid
                            </Badge>
                          )}
                          {item.status === "WARNING" && (
                            <Badge tone="reserved" showDot={true}>
                              Warning
                            </Badge>
                          )}
                          {item.status === "ERROR" && (
                            <Badge tone="bad" showDot={true}>
                              Error
                            </Badge>
                          )}
                          {item.status === "SKIPPED" && (
                            <Badge tone="muted" showDot={false}>
                              Skipped
                            </Badge>
                          )}
                        </div>

                        <div
                          className={cn("min-w-0 truncate leading-tight", issue.tone)}
                          title={issue.title}
                        >
                          {issue.text}
                        </div>

                        <div
                          className="unit-code min-w-0 truncate font-medium text-ink"
                          title={c?.unitCode}
                        >
                          {c?.unitCode || "-"}
                        </div>

                        <div className="truncate text-ink-muted">
                          {c?.floorName || "-"}
                        </div>

                        <div
                          className="min-w-0 truncate text-ink-muted"
                          title={c?.categoryName}
                        >
                          {c?.categoryName || "-"}
                        </div>

                        <div className="text-right font-sans text-ink tabular-nums">
                          {c?.netAreaSqft ? `${c.netAreaSqft}` : "-"}
                        </div>

                        <div className="text-right font-sans text-ink tabular-nums">
                          {c?.ratePerSqftPkr ? formatPkr(c.ratePerSqftPkr) : "-"}
                        </div>

                        <div>
                          <Badge
                            tone={c?.status === "SOLD" ? "sold" : "available"}
                            showDot={true}
                          >
                            {c?.status === "SOLD" ? "Sold" : "Available"}
                          </Badge>
                        </div>

                        <div
                          className="min-w-0 truncate text-[12px] text-ink-muted"
                          title={c?.buyer ?? c?.notes ?? ""}
                        >
                          {c?.buyer ? c.buyer : c?.notes ? c.notes : "-"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1 border-t border-line-strong bg-subtle/40 px-5 py-2.5 text-[12px] text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <div>
            Showing{" "}
            <span className="font-sans text-ink tabular-nums">{filteredRows.length}</span>{" "}
            of <span className="font-sans text-ink tabular-nums">{rows.length}</span> rows
          </div>
          <div className="sm:text-right">
            {countsMatch ? (
              <span
                className={
                  errorCount > 0 ? "font-medium text-ink" : "font-medium text-available"
                }
              >
                {validCount} valid · {warningCount} warnings · {errorCount} errors ·{" "}
                {skippedCount} skipped
                {errorCount > 0 ? ` · ${importableCount} can still be imported` : ""}
              </span>
            ) : (
              <span className="font-medium text-bad">
                Counts do not add up to {rows.length} data rows.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
