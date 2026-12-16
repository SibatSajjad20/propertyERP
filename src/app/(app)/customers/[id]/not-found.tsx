import Link from "next/link";
import type { Route } from "next";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function CustomerNotFound() {
  return (
    <div className="py-12">
      <EmptyState
        title="Client not found"
        description="The requested client profile does not exist or the link is invalid."
        action={
          <Button asChild variant="secondary">
            <Link href={"/customers" as Route}>Back to Customers</Link>
          </Button>
        }
      />
    </div>
  );
}
