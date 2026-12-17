import { describe, expect, it } from "vitest";
import {
  createBookingSchema,
  createDirectSaleSchema,
  formatCnic,
  formatJointNames,
  MAX_JOINT_BUYERS,
} from "@/features/sales/schema";

const buyer = (cnic: string, name: string) => ({
  client: {
    title: "Mr" as const,
    fullName: name,
    relationPrefix: "S/O" as const,
    relationName: "Father Name",
    cnic,
    phone: "03001234567",
    homeAddress: "House 1, Street 1, Islamabad",
    postalAddress: "House 1, Street 1, Islamabad",
  },
  nextOfKin: {
    name: `${name} Nominee`,
    relationPrefix: "S/O" as const,
    relationName: "Nominee Father",
    relation: "Brother",
    cnic: formatCnic(cnic.replace(/\d$/, (d) => String((Number(d) + 1) % 10))),
    phone: "03007654321",
    address: "Same",
  },
});

const baseBooking = {
  unitId: "11111111-1111-4111-8111-111111111111",
  client: buyer("11101-7634417-1", "Asim").client,
  nextOfKin: buyer("11101-7634417-1", "Asim").nextOfKin,
  plan: "MONTHLY" as const,
  installmentCount: 36,
  startDate: "2027-01-14",
};

describe("joint booking schema", () => {
  it("accepts a single buyer without jointBuyers", () => {
    const parsed = createBookingSchema.parse(baseBooking);
    expect(parsed.jointBuyers).toBeUndefined();
  });

  it("accepts two distinct buyers", () => {
    const parsed = createBookingSchema.parse({
      ...baseBooking,
      jointBuyers: [buyer("35201-1234567-1", "Second Buyer")],
    });
    expect(parsed.jointBuyers).toHaveLength(1);
  });

  it("rejects more than 5 buyers total", () => {
    expect(() =>
      createBookingSchema.parse({
        ...baseBooking,
        jointBuyers: [
          buyer("35201-1234567-1", "Two"),
          buyer("35201-1234567-2", "Three"),
          buyer("35201-1234567-3", "Four"),
          buyer("35201-1234567-4", "Five"),
          buyer("35201-1234567-5", "Six"),
        ],
      }),
    ).toThrow();
  });

  it("rejects duplicate CNICs", () => {
    expect(() =>
      createBookingSchema.parse({
        ...baseBooking,
        jointBuyers: [buyer("11101-7634417-1", "Clone")],
      }),
    ).toThrow(/distinct CNIC/i);
  });

  it("applies the same joint rules to direct sales", () => {
    expect(() =>
      createDirectSaleSchema.parse({
        unitId: baseBooking.unitId,
        client: baseBooking.client,
        nextOfKin: baseBooking.nextOfKin,
        salePricePkr: "1000000",
        jointBuyers: [buyer("11101-7634417-1", "Clone")],
      }),
    ).toThrow(/distinct CNIC/i);
  });

  it("caps extra buyers at 4 (5 total)", () => {
    expect(MAX_JOINT_BUYERS).toBe(5);
  });
});

describe("formatJointNames", () => {
  it("joins two names with an ampersand", () => {
    expect(formatJointNames(["Asim", "Afnan"])).toBe("Asim & Afnan");
  });

  it("uses commas then an ampersand for three or more", () => {
    expect(formatJointNames(["A", "B", "C"])).toBe("A, B & C");
  });
});
