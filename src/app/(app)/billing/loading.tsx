import { Skeleton } from "@/components/ui/skeleton";

export default function BillingLoading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-9 w-48" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Skeleton className="h-24 rounded-[12px]" />
        <Skeleton className="h-24 rounded-[12px]" />
        <Skeleton className="h-24 rounded-[12px]" />
        <Skeleton className="h-24 rounded-[12px]" />
      </div>
      <Skeleton className="h-96 rounded-[12px]" />
    </div>
  );
}
