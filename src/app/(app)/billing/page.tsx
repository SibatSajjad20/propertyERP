import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { listBillingInvoices, listBillingReceipts } from "@/features/billing/queries";
import { BillingScreen } from "@/features/billing/components/billing-screen";

export const metadata = {
  title: "Receipts & Invoices",
};

export default async function BillingPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "payments.read");

  const sp = searchParams ? await searchParams : undefined;
  const [receipts, invoices] = await Promise.all([
    listBillingReceipts(),
    listBillingInvoices(),
  ]);

  return (
    <BillingScreen
      receipts={receipts}
      invoices={invoices}
      role={session.user.role}
      initialTab={sp?.tab}
    />
  );
}
