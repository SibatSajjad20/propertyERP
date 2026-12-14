import { CommissionsReportScreen } from "@/features/reports/components/commissions-report-screen";
import { getCommissionsReport, getReportFilterOptions } from "@/features/reports/queries";
import { reportFiltersSchema } from "@/features/reports/schema";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";

export const metadata = {
  title: "Commissions Report — Sardar's Mall ERP",
};

export default async function CommissionsReportPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "reports.read");
  assertCan(session.user.role, "commissions.read");

  const raw = await searchParams;
  const stringified: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") stringified[k] = v;
  }

  const filters = reportFiltersSchema.parse(stringified);
  const [data, filterOptions] = await Promise.all([
    getCommissionsReport(filters),
    getReportFilterOptions(),
  ]);

  return <CommissionsReportScreen data={data} filterOptions={filterOptions} />;
}
