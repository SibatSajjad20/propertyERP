"use server";

import { searchInstallmentsClients } from "@/features/installments/queries";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";

export async function searchLedgerClientsAction(q?: string) {
  const session = await requireSession();
  assertCan(session.user.role, "reports.read");
  return searchInstallmentsClients(q);
}
