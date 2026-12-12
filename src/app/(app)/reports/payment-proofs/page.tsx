import { PaymentProofsReportScreen } from "@/features/reports/components/payment-proofs-report-screen";
import { getPaymentProofsReport } from "@/features/reports/payment-proofs-queries";
import { getReportFilterOptions } from "@/features/reports/queries";
import { reportFiltersSchema } from "@/features/reports/schema";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";

export const metadata = {
  title: "Payment Proofs — Sardar's Mall ERP",
};

export default async function PaymentProofsReportPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "reports.read");

  const raw = await searchParams;
  const stringified: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") stringified[k] = v;
  }

  const filters = reportFiltersSchema.parse(stringified);
  const [data, filterOptions] = await Promise.all([
    getPaymentProofsReport(filters),
    getReportFilterOptions(),
  ]);

  return <PaymentProofsReportScreen data={data} filterOptions={filterOptions} />;
}
