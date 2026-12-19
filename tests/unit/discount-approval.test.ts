import { describe, expect, it } from "vitest";
import {
  calculateDiscount,
  MAX_SALES_DISCOUNT_PERCENT,
} from "@/features/sales/calculator";
import { approveDiscountSchema, rejectDiscountSchema } from "@/features/sales/schema";
import { bookingStatuses } from "@/db/schema/enums";

describe("discount approval", () => {
  it("flags discounts above the sales limit", () => {
    const under = calculateDiscount("1000000.00", "PERCENT", "10");
    const over = calculateDiscount("1000000.00", "PERCENT", "12");
    expect(under.requiresAdmin).toBe(false);
    expect(over.requiresAdmin).toBe(true);
    expect(MAX_SALES_DISCOUNT_PERCENT).toBe(10);
  });

  it("includes the pending discount booking status", () => {
    expect(bookingStatuses).toContain("PENDING_DISCOUNT");
  });

  it("requires a booking id to approve and a reason to reject", () => {
    expect(
      approveDiscountSchema.safeParse({
        bookingId: "cb668954-d81c-4632-93ce-cf8a3da66080",
      }).success,
    ).toBe(true);
    expect(
      rejectDiscountSchema.safeParse({
        bookingId: "cb668954-d81c-4632-93ce-cf8a3da66080",
        reason: "too short",
      }).success,
    ).toBe(false);
    expect(
      rejectDiscountSchema.safeParse({
        bookingId: "cb668954-d81c-4632-93ce-cf8a3da66080",
        reason: "Concession is too high for this unit",
      }).success,
    ).toBe(true);
  });
});
