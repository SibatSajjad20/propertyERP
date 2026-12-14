"use client";

import type { Route } from "next";
import Link from "next/link";
import { cn } from "@/lib/cn";

export const REPORT_TABS: ReadonlyArray<{ href: Route; label: string }> = [
  { href: "/reports/summary" as Route, label: "Summary" },
  { href: "/reports/sold" as Route, label: "Sold" },
  { href: "/reports/booked" as Route, label: "Booked" },
  { href: "/reports/reserved" as Route, label: "Reserved" },
  { href: "/reports/installments" as Route, label: "Installment Logistics" },
  { href: "/reports/payment-proofs" as Route, label: "Payment Proofs" },
  { href: "/reports/commissions" as Route, label: "Commissions" },
  { href: "/reports/client-ledger" as Route, label: "Client ledger" },
];

export interface ReportTabsProps {
  pathname: string;
  className?: string;
}

export function ReportTabs({ pathname, className }: ReportTabsProps) {
  return (
    <nav
      aria-label="Report sections"
      className={cn(
        "flex max-w-full [scrollbar-width:none] items-center gap-1 overflow-x-auto border-b border-line [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {REPORT_TABS.map((tab) => {
        const active =
          pathname === tab.href ||
          (tab.href === "/reports/summary" && pathname === "/reports");
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3.5 py-2 text-[13px] font-medium whitespace-nowrap transition-colors",
              active
                ? "border-primary font-semibold text-ink"
                : "border-transparent text-ink-muted hover:border-line-strong hover:text-ink",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
