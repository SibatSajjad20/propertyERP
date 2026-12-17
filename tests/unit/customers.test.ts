import { describe, expect, it } from "vitest";
import { can } from "@/lib/permissions";
import { listCustomersSchema, updateCustomerSchema } from "@/features/customers/schema";

describe("customers permissions", () => {
  it("allows all roles to read customers", () => {
    expect(can("ADMIN", "customers.read")).toBe(true);
    expect(can("INVENTORY_MANAGER", "customers.read")).toBe(true);
    expect(can("SALES", "customers.read")).toBe(true);
  });

  it("restricts customer editing strictly to ADMIN", () => {
    expect(can("ADMIN", "customers.manage")).toBe(true);
    expect(can("INVENTORY_MANAGER", "customers.manage")).toBe(false);
    expect(can("SALES", "customers.manage")).toBe(false);
  });
});

describe("customers schema validation", () => {
  it("parses default list filters cleanly", () => {
    const parsed = listCustomersSchema.parse({});
    expect(parsed).toEqual({
      q: "",
      filter: "all",
      page: 1,
      pageSize: 25,
    });
  });

  it("rejects invalid filter values", () => {
    const res = listCustomersSchema.safeParse({ filter: "unknown" });
    expect(res.success).toBe(false);
  });

  it("normalizes 13-digit CNIC on updateCustomerSchema", () => {
    const parsed = updateCustomerSchema.parse({
      clientId: "11111111-1111-4111-8111-111111111111",
      title: "Mr",
      fullName: "Tariq Mehmood",
      relationPrefix: "S/O",
      relationName: "Muhammad Ali",
      cnic: "3520112345671",
      phone: "03001234567",
      email: "tariq@example.com",
      homeAddress: "House 12, Street 4, F-7/2, Islamabad",
      postalAddress: "House 12, Street 4, F-7/2, Islamabad",
    });

    expect(parsed.cnic).toBe("35201-1234567-1");
  });

  it("rejects invalid clientId on updateCustomerSchema", () => {
    const res = updateCustomerSchema.safeParse({
      clientId: "not-a-uuid",
      title: "Mr",
      fullName: "Tariq Mehmood",
      relationPrefix: "S/O",
      relationName: "Muhammad Ali",
      cnic: "35201-1234567-1",
      phone: "03001234567",
      homeAddress: "House 12, Street 4, F-7/2, Islamabad",
      postalAddress: "House 12, Street 4, F-7/2, Islamabad",
    });
    expect(res.success).toBe(false);
  });

  it("rejects invalid mobile, CNIC, name, and email formats with field errors", () => {
    const res = updateCustomerSchema.safeParse({
      clientId: "11111111-1111-4111-8111-111111111111",
      title: "Mr",
      fullName: "12345",
      relationPrefix: "S/O",
      relationName: "A",
      cnic: "12345-123",
      phone: "0300123",
      mobile2: "not-a-phone",
      phoneOffice: "abc",
      email: "bad-email",
      homeAddress: "abc",
      postalAddress: "abc",
    });

    expect(res.success).toBe(false);
    if (!res.success) {
      const fields = new Set(res.error.issues.map((i) => i.path[0]));
      expect(fields).toEqual(
        new Set([
          "fullName",
          "relationName",
          "cnic",
          "phone",
          "mobile2",
          "phoneOffice",
          "email",
          "homeAddress",
          "postalAddress",
        ]),
      );
    }
  });

  it("accepts formatted Pakistani mobile, international mobile, and landline numbers", () => {
    const parsed = updateCustomerSchema.parse({
      clientId: "11111111-1111-4111-8111-111111111111",
      title: "Mr",
      fullName: "M. Asad-ur-Rehman",
      relationPrefix: "S/O",
      relationName: "Syed Jamil Ur Rehman",
      cnic: "11101-1199490-9",
      phone: "+92 334 9228440",
      mobile2: "+44 7700 900123",
      phoneOffice: "051-1234567",
      phoneRes: "091-5812345",
      email: "",
      homeAddress: "House 12, Street 4, Peshawar",
      postalAddress: "House 12, Street 4, Peshawar",
    });

    expect(parsed.email).toBeNull();
    expect(parsed.phoneOffice).toBe("051-1234567");
  });
});
