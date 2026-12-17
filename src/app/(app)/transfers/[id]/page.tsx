import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { getTransferDetail } from "@/features/transfers/queries";
import { TransferDetailScreen } from "@/features/transfers/components/transfer-detail-screen";

export const metadata: Metadata = {
  title: "Transfer detail",
};

export const maxDuration = 30;

export default async function TransferDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "transfers.read");
  const { id } = await params;
  const data = await getTransferDetail(id);
  if (!data) notFound();
  return <TransferDetailScreen data={data} role={session.user.role} />;
}
