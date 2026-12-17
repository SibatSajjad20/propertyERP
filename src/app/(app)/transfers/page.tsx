import type { Metadata } from "next";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { listTransfers } from "@/features/transfers/queries";
import { TransfersScreen } from "@/features/transfers/components/transfers-screen";

export const metadata: Metadata = {
  title: "Unit transfers",
};

export const maxDuration = 30;

export default async function TransfersPage() {
  const session = await requireSession();
  assertCan(session.user.role, "transfers.read");
  const requests = await listTransfers();
  return <TransfersScreen requests={requests} role={session.user.role} />;
}
