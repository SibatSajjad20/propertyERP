import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listAdminRequests } from "@/features/requests/queries";
import { RequestsScreen } from "@/features/requests/components/requests-screen";

export const metadata: Metadata = {
  title: "Requests",
};

export default async function RequestsPage() {
  const session = await requireSession();
  if (!can(session.user.role, "requests.read")) {
    redirect("/inventory");
  }

  const data = await listAdminRequests();
  return (
    <RequestsScreen
      discounts={data.discounts}
      merges={data.merges}
      transfers={data.transfers}
    />
  );
}
