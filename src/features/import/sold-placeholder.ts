export const IMPORT_SOLD_CLIENT_CNIC = "99999-0000000-1";
export const IMPORT_SOLD_CLIENT_NAME = "Excel Import";
export const IMPORT_SOLD_REFERENCE = "Excel import SOLD";

export function isImportedPlaceholderSale(sale: {
  bookingId?: string | null;
  reference?: string | null;
  clientCnic?: string | null;
}): boolean {
  if (sale.bookingId) return false;
  return (
    sale.reference === IMPORT_SOLD_REFERENCE &&
    sale.clientCnic === IMPORT_SOLD_CLIENT_CNIC
  );
}
