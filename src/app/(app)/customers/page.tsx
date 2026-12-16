import { listCustomers } from "@/features/customers/queries";
import { customerFilters, type CustomerFilter } from "@/features/customers/schema";
import { CustomersScreen } from "@/features/customers/components/customers-screen";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";

export const maxDuration = 30;

export const metadata = {
  title: "Customers",
};

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "customers.read");

  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const rawFilter = typeof params.filter === "string" ? params.filter : "all";
  const filter: CustomerFilter = customerFilters.includes(rawFilter as CustomerFilter)
    ? (rawFilter as CustomerFilter)
    : "all";
  const page = typeof params.page === "string" ? Number(params.page) || 1 : 1;

  const data = await listCustomers({ q, filter, page });

  return <CustomersScreen initialData={data} initialQuery={q} initialFilter={filter} />;
}
