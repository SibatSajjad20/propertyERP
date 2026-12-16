import { getCachedInventoryFilterOptions } from "@/features/units/queries";
import { getSelectableUnits } from "@/features/sales/queries";
import { getClientPrefill } from "@/features/customers/queries";
import { ReservationWizard } from "@/features/sales/components/reservation-wizard";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";

export const metadata = {
  title: "New Reservation",
};

export default async function NewReservationPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireSession();
  assertCan(session.user.role, "reservations.create");

  const params = await searchParams;
  const unitId = typeof params.unitId === "string" ? params.unitId : undefined;
  const clientId = typeof params.clientId === "string" ? params.clientId : undefined;

  const [options, units, clientPrefill] = await Promise.all([
    getCachedInventoryFilterOptions(),
    unitId ? getSelectableUnits({ unitId }) : Promise.resolve([]),
    clientId ? getClientPrefill(clientId) : null,
  ]);

  return (
    <ReservationWizard
      units={units}
      floors={options.floors}
      categories={options.categories}
      preselectedUnitId={unitId}
      initialClient={clientPrefill?.initialClient}
      initialNextOfKin={clientPrefill?.initialNextOfKin}
    />
  );
}
