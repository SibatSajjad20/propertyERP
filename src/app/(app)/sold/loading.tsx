import { Skeleton } from "@/components/ui/skeleton";

export default function SoldLoading() {
  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5" aria-live="polite">
      {/* PageHeader Skeleton */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-36 rounded-[8px]" />
      </div>

      {/* KPI StatStrip Skeleton (3 cells) */}
      <div className="grid grid-cols-1 divide-y divide-line overflow-hidden rounded-[12px] border border-border bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex flex-col justify-between space-y-2 p-5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>

      {/* Filter Toolbar Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-9 w-80 max-w-full rounded-[8px]" />
        <Skeleton className="h-9 w-64 rounded-[8px]" />
      </div>

      {/* Table Skeleton */}
      <div className="overflow-hidden rounded-[12px] border border-border bg-surface">
        <div className="flex h-[38px] items-center gap-6 border-b border-line bg-[#FAFBFC] px-4">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="ml-auto h-3.5 w-24" />
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-20" />
        </div>
        <div className="divide-y divide-line">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex h-12 items-center gap-6 px-4">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="ml-auto h-4 w-24" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
