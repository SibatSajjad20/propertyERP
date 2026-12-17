import { notFound } from "next/navigation";
import { getCustomerProfile } from "@/features/customers/queries";
import { CustomerProfileScreen } from "@/features/customers/components/customer-profile-screen";
import {
  getTransferFeeSetting,
  listTransferableUnitsForClient,
} from "@/features/transfers/queries";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";

export const maxDuration = 30;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getCustomerProfile(id);
  if (!profile) {
    return { title: "Client Not Found" };
  }
  return {
    title: `${profile.client.fullName} — Client Profile`,
  };
}

export default async function CustomerProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "customers.read");

  const { id } = await params;
  const [profile, transferableUnits, transferFeePkr] = await Promise.all([
    getCustomerProfile(id),
    listTransferableUnitsForClient(id),
    getTransferFeeSetting(),
  ]);

  if (!profile) {
    notFound();
  }

  return (
    <CustomerProfileScreen
      profile={profile}
      role={session.user.role}
      transferableUnits={transferableUnits}
      transferFeePkr={transferFeePkr}
    />
  );
}
