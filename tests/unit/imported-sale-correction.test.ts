import { describe, expect, it } from "vitest";
import {
  IMPORT_SOLD_CLIENT_CNIC,
  IMPORT_SOLD_REFERENCE,
  isImportedPlaceholderSale,
} from "@/features/import/sold-placeholder";
import { correctImportedSaleSchema } from "@/features/sales/schema";

describe("Imported sale correction", () => {
  it("recognises Excel import placeholder sales only", () => {
    expect(
      isImportedPlaceholderSale({
        bookingId: null,
        reference: IMPORT_SOLD_REFERENCE,
        clientCnic: IMPORT_SOLD_CLIENT_CNIC,
      }),
    ).toBe(true);

    expect(
      isImportedPlaceholderSale({
        bookingId: "booking-1",
        reference: IMPORT_SOLD_REFERENCE,
        clientCnic: IMPORT_SOLD_CLIENT_CNIC,
      }),
    ).toBe(false);

    expect(
      isImportedPlaceholderSale({
        bookingId: null,
        reference: "Cash sale",
        clientCnic: IMPORT_SOLD_CLIENT_CNIC,
      }),
    ).toBe(false);

    expect(
      isImportedPlaceholderSale({
        bookingId: null,
        reference: IMPORT_SOLD_REFERENCE,
        clientCnic: "35202-1234567-1",
      }),
    ).toBe(false);
  });

  it("requires a correction reason of at least 10 characters", () => {
    const unitId = "11111111-1111-4111-8111-111111111111";
    expect(() =>
      correctImportedSaleSchema.parse({
        unitId,
        expectedVersion: 1,
        reason: "too short",
      }),
    ).toThrow();

    expect(
      correctImportedSaleSchema.parse({
        unitId,
        expectedVersion: 1,
        reason: "Imported as sold by mistake",
      }).reason,
    ).toBe("Imported as sold by mistake");
  });
});
