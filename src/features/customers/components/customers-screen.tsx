"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  MagnifyingGlass,
  CheckCircle,
  CaretLeft,
  CaretRight,
  X,
} from "@phosphor-icons/react";
import type { Route } from "next";
import { PageHeader } from "@/components/page-header";
import { Badge, Pill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { formatPkr } from "@/lib/money";
import type { CustomerListItem, CustomerListResult } from "../queries";
import type { CustomerFilter } from "../schema";

export interface CustomersScreenProps {
  initialData: CustomerListResult;
  initialQuery: string;
  initialFilter: CustomerFilter;
}

const FILTER_OPTIONS: Array<{ value: CustomerFilter; label: string }> = [
  { value: "all", label: "All Clients" },
  { value: "overdue", label: "Overdue" },
  { value: "booked", label: "Booked" },
  { value: "reserved", label: "Reserved" },
  { value: "sold", label: "Sold" },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function ClientAvatar({ photoUrl, name }: { photoUrl: string | null; name: string }) {
  return (
    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-border bg-subtle">
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt={name}
          className="size-full object-cover"
          loading="lazy"
        />
      ) : (
        <span className="text-[12px] font-semibold text-ink-muted">
          {getInitials(name)}
        </span>
      )}
    </div>
  );
}

export function CustomersScreen({
  initialData,
  initialQuery,
  initialFilter,
}: CustomersScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [searchValue, setSearchValue] = React.useState(initialQuery);
  const [isPending, startTransition] = React.useTransition();

  const updateUrl = React.useCallback(
    (updates: { q?: string; filter?: CustomerFilter; page?: number }) => {
      const params = new URLSearchParams(searchParams.toString());
      if (updates.q !== undefined) {
        if (updates.q.trim()) {
          params.set("q", updates.q.trim());
        } else {
          params.delete("q");
        }
        params.delete("page");
      }
      if (updates.filter !== undefined) {
        if (updates.filter === "all") {
          params.delete("filter");
        } else {
          params.set("filter", updates.filter);
        }
        params.delete("page");
      }
      if (updates.page !== undefined) {
        if (updates.page <= 1) {
          params.delete("page");
        } else {
          params.set("page", String(updates.page));
        }
      }
      const qs = params.toString();
      const target = (qs ? `${pathname}?${qs}` : pathname) as Route;
      startTransition(() => {
        router.push(target);
      });
    },
    [pathname, router, searchParams],
  );

  // Debounced search
  React.useEffect(() => {
    if (searchValue.trim() === initialQuery.trim()) return;
    const timer = window.setTimeout(() => {
      updateUrl({ q: searchValue });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchValue, initialQuery, updateUrl]);

  const totalPages = Math.max(1, Math.ceil(initialData.total / initialData.pageSize));

  const handleRowClick = (row: CustomerListItem) => {
    router.push(`/clients/${row.id}` as Route);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Clients"
        description="View every client profile, associated units, installment dues, invoices, receipts, agreements, and documents."
      />

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <MagnifyingGlass
            weight="light"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
          />
          <Input
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            placeholder="Search by name, CNIC, phone, or email..."
            className="pr-8 pl-9"
            aria-label="Search clients"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => {
                setSearchValue("");
                updateUrl({ q: "" });
              }}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:text-ink"
              aria-label="Clear search"
            >
              <X weight="light" className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = initialFilter === opt.value;
            const count = initialData.counts[opt.value];
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateUrl({ filter: opt.value })}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 py-1.5 text-[12.5px] font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-surface text-ink-muted hover:border-line hover:text-ink",
                )}
              >
                <span>{opt.label}</span>
                <span
                  className={cn(
                    "rounded-[5px] px-1.5 py-0.25 text-[11px] tabular-nums",
                    active
                      ? "bg-white/20 text-white"
                      : opt.value === "overdue" && count > 0
                        ? "bg-danger/10 text-danger"
                        : "bg-subtle text-ink-muted",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Clients Table */}
      <div
        className={cn(
          "overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-opacity",
          isPending && "opacity-70",
        )}
      >
        {initialData.items.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="No clients found"
              description={
                initialQuery || initialFilter !== "all"
                  ? "Try clearing your search or switching the status filter."
                  : "Clients will appear here automatically once a reservation, booking, or sale is created."
              }
              action={
                initialQuery || initialFilter !== "all" ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchValue("");
                      updateUrl({ q: "", filter: "all" });
                    }}
                  >
                    Reset filters
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line bg-subtle/60 text-[11.5px] font-semibold tracking-wide text-ink-muted uppercase">
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">CNIC &amp; Phone</th>
                  <th className="px-4 py-3">Associated Units</th>
                  <th className="px-4 py-3 text-right">Total Value</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-right">Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {initialData.items.map((row) => {
                  const fullName = `${row.title ? `${row.title} ` : ""}${row.fullName}`;
                  const visibleUnits = row.units.slice(0, 3);
                  const extraUnits = Math.max(0, row.units.length - visibleUnits.length);

                  return (
                    <tr
                      key={row.id}
                      onClick={() => handleRowClick(row)}
                      className="cursor-pointer transition-colors hover:bg-subtle/60"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ClientAvatar photoUrl={row.photoUrl} name={fullName} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{fullName}</p>
                            <p className="truncate text-[12px] text-ink-muted">
                              {row.relationPrefix} {row.relationName}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <p className="font-medium text-ink">{row.cnic}</p>
                        <p className="text-[12px] text-ink-muted">{row.phone}</p>
                      </td>
                      <td className="px-4 py-3">
                        {row.units.length === 0 ? (
                          <span className="text-[12px] text-ink-muted">No units</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {visibleUnits.map((u) => (
                              <Pill
                                key={u.unitId}
                                tone={u.isJoint ? "joint" : undefined}
                                className="unit-code text-[11.5px] font-medium"
                              >
                                {u.unitCode}
                              </Pill>
                            ))}
                            {extraUnits > 0 && (
                              <span className="text-[11.5px] font-medium text-ink-muted">
                                +{extraUnits} more
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-ink tabular-nums">
                        {formatPkr(row.totalValue)}
                      </td>
                      <td className="px-4 py-3 text-right text-ink tabular-nums">
                        {formatPkr(row.totalPaid)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-ink tabular-nums">
                        {formatPkr(row.balance)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.overdueCount > 0 ? (
                          <div className="inline-flex flex-col items-end gap-0.5">
                            <Badge tone="bad" className="tabular-nums">
                              {formatPkr(row.overdueAmount)}
                            </Badge>
                            <span className="text-[11px] text-bad tabular-nums">
                              {row.overdueCount}{" "}
                              {row.overdueCount === 1 ? "installment" : "installments"}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[12px] text-ink-muted">
                            <CheckCircle
                              weight="light"
                              className="size-3.5 text-available"
                            />
                            Up to date
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {initialData.total > 0 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-[12.5px] text-ink-muted">
            <span className="tabular-nums">
              Showing{" "}
              <strong className="font-medium text-ink">
                {(initialData.page - 1) * initialData.pageSize + 1}
              </strong>
              –
              <strong className="font-medium text-ink">
                {Math.min(initialData.page * initialData.pageSize, initialData.total)}
              </strong>{" "}
              of <strong className="font-medium text-ink">{initialData.total}</strong>{" "}
              clients
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={initialData.page <= 1}
                  onClick={() => updateUrl({ page: initialData.page - 1 })}
                >
                  <CaretLeft weight="light" className="size-3.5" />
                  Previous
                </Button>
                <span className="px-2 tabular-nums">
                  Page {initialData.page} of {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={initialData.page >= totalPages}
                  onClick={() => updateUrl({ page: initialData.page + 1 })}
                >
                  Next
                  <CaretRight weight="light" className="size-3.5" />
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
