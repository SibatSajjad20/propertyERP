import "server-only";

import { listPendingDiscountApprovals } from "@/features/sales/queries";
import { listMergeRequests } from "@/features/units/merge-queries";
import { listTransfers } from "@/features/transfers/queries";

export async function listAdminRequests() {
  const [discounts, merges, transfers] = await Promise.all([
    listPendingDiscountApprovals(),
    listMergeRequests("PENDING"),
    listTransfers(),
  ]);

  return {
    discounts,
    merges,
    transfers: transfers.filter((row) => row.status === "PENDING_APPROVAL"),
  };
}
