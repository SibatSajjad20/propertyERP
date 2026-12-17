import { describe, expect, it } from "vitest";
import {
  effectivePricingArea,
  formatUnitDisplayCode,
  formatUnitNumberLabel,
  isResidentialApartment,
} from "@/lib/area";
import { computeTotalPrice, parseDecimal } from "@/lib/money";
import { generateSchedule, resolveChargeAmount } from "@/features/sales/calculator";
import { createBookingSchema } from "@/features/sales/schema";
import {
  calculateInstallmentSurcharge,
  summarizeBookingSurcharges,
} from "@/features/installments/surcharge";

describe("Gross Area Pricing & Apartment Display Format", () => {
  it("computes total unit price strictly from Gross Square Feet × Rate per Sq. Ft.", () => {
    const gross = "649.00";
    const net = "498.00";
    const rate = "24000.00";
    const area = effectivePricingArea(gross, net);
    expect(area).toBe("649.00");
    // 649 * 24,000 = 15,576,000
    expect(computeTotalPrice(rate, area)).toBe("15576000.00");
  });

  it("falls back to net area only when gross area is null or empty", () => {
    expect(effectivePricingArea(null, "303.00")).toBe("303.00");
    expect(effectivePricingArea("", "303.00")).toBe("303.00");
    expect(computeTotalPrice("106000.00", effectivePricingArea(null, "303.00"))).toBe(
      "32118000.00",
    );
  });

  it("formats residential apartment unit codes as 'Apartment No. <unitCode>'", () => {
    expect(isResidentialApartment("10F-RA1", "1-BED")).toBe(true);
    expect(isResidentialApartment("GF-S6", "Mall Shops")).toBe(false);
    expect(formatUnitDisplayCode("10F-RA1", "1-BED")).toBe("Apartment No. 10F-RA1");
    expect(formatUnitNumberLabel("10F-RA1", "APARTMENT BLOCK-01", "1-BED")).toBe(
      "Apartment No. 10F-RA1",
    );
    expect(formatUnitDisplayCode("GF-S6", "Mall Shops")).toBe("GF-S6");
  });
});

describe("Booking Payment Schedule — Down Payment, Possession, Annual Balloon & Token", () => {
  it("resolves percentage and fixed PKR charges accurately", () => {
    expect(resolveChargeAmount("10000000.00", "PERCENT", "25")).toEqual({
      amountPkr: "2500000.00",
      effectivePercent: 25,
    });
    expect(resolveChargeAmount("10000000.00", "PERCENT", "15")).toEqual({
      amountPkr: "1500000.00",
      effectivePercent: 15,
    });
    expect(resolveChargeAmount("10000000.00", "PERCENT", "10")).toEqual({
      amountPkr: "1000000.00",
      effectivePercent: 10,
    });
    expect(resolveChargeAmount("10000000.00", "AMOUNT", "1250000")).toEqual({
      amountPkr: "1250000.00",
      effectivePercent: 12.5,
    });
  });

  it("calculates Rs 5,45,10,000 example with default PERCENT balloon on total price (25% down, 15% poss, 10% balloon = 54,51,000 -> 18,17,000/yr; 50% regular pool = 2,72,55,000)", () => {
    const schedule = generateSchedule({
      listPricePkr: "54510000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      balloonType: "PERCENT",
      balloonValue: "10",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });

    expect(schedule.isValid).toBe(true);
    expect(schedule.downPaymentPkr).toBe("13627500.00");
    expect(schedule.possessionAmountPkr).toBe("8176500.00");
    expect(schedule.balloonCount).toBe(3);
    expect(schedule.balloonPercent).toBe(10);
    expect(schedule.balloonPercentPerYear).toBe(3.33);
    expect(schedule.balloonRemainingPercent).toBe(16.67);
    // 10% of 5,45,10,000 = 54,51,000 total balloon; divided across 3 years = 18,17,000/yr
    expect(schedule.balloonTotalAmountPkr).toBe("5451000.00");
    expect(schedule.balloonAmountPerYearPkr).toBe("1817000.00");
    // Regular installment pool = 5,45,10,000 - (1,36,27,500 + 81,76,500 + 54,51,000) = 2,72,55,000
    expect(schedule.totalInstallmentsPkr).toBe("27255000.00");

    const regular = schedule.installments.filter((i) => i.type === "REGULAR");
    const balloons = schedule.installments.filter((i) => i.type === "BALLOON");
    const possessions = schedule.installments.filter((i) => i.type === "POSSESSION");

    expect(regular).toHaveLength(36);
    expect(balloons).toHaveLength(3);
    expect(possessions).toHaveLength(1);

    expect(balloons[0]?.amountPkr).toBe("1817000.00");
    expect(balloons[1]?.amountPkr).toBe("1817000.00");
    expect(balloons[2]?.amountPkr).toBe("1817000.00");

    // 2,72,55,000 / 36 = 7,57,083.33 -> rounded to nearest Rs 100 = 7,57,100.00 for first 35, remainder 7,56,500.00 on 36th
    expect(regular[0]?.amountPkr).toBe("757100.00");
    expect(regular[34]?.amountPkr).toBe("757100.00");
    expect(regular[35]?.amountPkr).toBe("756500.00");

    const scheduleSum = schedule.installments.reduce(
      (acc, i) => acc + parseDecimal(i.amountPkr),
      0n,
    );
    expect(scheduleSum + parseDecimal(schedule.downPaymentPkr)).toBe(
      parseDecimal("54510000.00"),
    );
  });

  it("applies 10% PERCENT balloon on total net price (10M price -> 2.5M down, 1.5M poss, 1.0M balloon, 5.0M regular) and preserves exact paisa invariant", () => {
    const schedule = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      balloonType: "PERCENT",
      balloonValue: "10",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });

    expect(schedule.isValid).toBe(true);
    expect(schedule.downPaymentPkr).toBe("2500000.00");
    expect(schedule.possessionAmountPkr).toBe("1500000.00");
    expect(schedule.balloonCount).toBe(3);
    expect(schedule.balloonPercent).toBe(10);
    expect(schedule.balloonPercentPerYear).toBe(3.33);
    // 10% of 10.0M = 1.0M total balloon. Divided over 3 years = 333,333.33 + 333,333.33 + 333,333.34
    expect(schedule.balloonTotalAmountPkr).toBe("1000000.00");
    expect(schedule.balloonAmountPerYearPkr).toBe("333333.33");
    // Remaining regular installments = 10.0M - 2.5M - 1.5M - 1.0M = 5.0M
    expect(schedule.totalInstallmentsPkr).toBe("5000000.00");

    const regular = schedule.installments.filter((i) => i.type === "REGULAR");
    const balloons = schedule.installments.filter((i) => i.type === "BALLOON");
    const possessions = schedule.installments.filter((i) => i.type === "POSSESSION");

    expect(regular).toHaveLength(36);
    expect(balloons).toHaveLength(3);
    expect(possessions).toHaveLength(1);

    expect(balloons[0]?.amountPkr).toBe("333333.33");
    expect(balloons[1]?.amountPkr).toBe("333333.33");
    expect(balloons[2]?.amountPkr).toBe("333333.34");

    const scheduleSum = schedule.installments.reduce(
      (acc, i) => acc + parseDecimal(i.amountPkr),
      0n,
    );
    expect(scheduleSum + parseDecimal(schedule.downPaymentPkr)).toBe(
      parseDecimal(schedule.netPricePkr),
    );
  });

  it("supports REMAINING_PERCENT secondary option (Rs 300,000 example: 25% down, 15% poss, remaining 180k -> 10% balloon = 18k -> 6k/yr; 162k regular = 4.5k/mo)", () => {
    const schedule = generateSchedule({
      listPricePkr: "300000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      balloonType: "REMAINING_PERCENT",
      balloonValue: "10",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-01-01T00:00:00Z"),
    });

    expect(schedule.isValid).toBe(true);
    expect(schedule.downPaymentPkr).toBe("75000.00");
    expect(schedule.possessionAmountPkr).toBe("45000.00");
    expect(schedule.balloonCount).toBe(3);
    expect(schedule.balloonRemainingPercent).toBe(10);
    // 18,000 / 300,000 = 6% share of total net price
    expect(schedule.balloonPercent).toBe(6);
    expect(schedule.balloonPercentPerYear).toBe(2);
    // 10% on remaining balance of 180,000 is 18,000 total balloon
    expect(schedule.balloonTotalAmountPkr).toBe("18000.00");
    // 18,000 divided by 3 years = 6,000 every year
    expect(schedule.balloonAmountPerYearPkr).toBe("6000.00");
    // Remaining for regular monthly installments = 180,000 - 18,000 = 162,000
    expect(schedule.totalInstallmentsPkr).toBe("162000.00");

    const balloons = schedule.installments.filter((i) => i.type === "BALLOON");
    expect(balloons).toHaveLength(3);
    expect(balloons[0]?.amountPkr).toBe("6000.00");
    expect(balloons[1]?.amountPkr).toBe("6000.00");
    expect(balloons[2]?.amountPkr).toBe("6000.00");

    const regular = schedule.installments.filter((i) => i.type === "REGULAR");
    expect(regular).toHaveLength(36);
    // 162,000 / 36 = 4,500.00 per month
    expect(regular[0]?.amountPkr).toBe("4500.00");

    const scheduleSum = schedule.installments.reduce(
      (acc, i) => acc + parseDecimal(i.amountPkr),
      0n,
    );
    // Exact sum invariant: 75,000 + 45,000 + 18,000 + 162,000 = 300,000.00
    expect(scheduleSum + parseDecimal(schedule.downPaymentPkr)).toBe(
      parseDecimal("300000.00"),
    );
  });

  it("supports fixed PKR amounts for down payment, possession, and total balloon, plus token deduction", () => {
    const schedule = generateSchedule({
      listPricePkr: "15576000.00",
      discountType: "PERCENT",
      discountValue: "5",
      downPaymentType: "AMOUNT",
      downPaymentValue: "3000000",
      possessionType: "AMOUNT",
      possessionValue: "2000000",
      balloonType: "AMOUNT",
      balloonValue: "1000000",
      tokenAdjustedPkr: "500000",
      plan: "QUARTERLY",
      installmentCount: 8, // 24 months = 2 years -> 2 annual balloons
      startDate: new Date("2026-04-01T00:00:00Z"),
    });

    expect(schedule.isValid).toBe(true);
    // Net price = 15,576,000 * 0.95 = 14,797,200.00
    expect(schedule.netPricePkr).toBe("14797200.00");
    expect(schedule.tokenAdjustedPkr).toBe("500000.00");
    expect(schedule.payableDownPaymentNowPkr).toBe("2500000.00");
    expect(schedule.balloonCount).toBe(2);
    expect(schedule.balloonTotalAmountPkr).toBe("1000000.00");
    expect(schedule.balloonAmountPerYearPkr).toBe("500000.00");
    // Exact paisa invariant
    const scheduleSum = schedule.installments.reduce(
      (acc, i) => acc + parseDecimal(i.amountPkr),
      0n,
    );
    expect(scheduleSum + parseDecimal(schedule.downPaymentPkr)).toBe(
      parseDecimal(schedule.netPricePkr),
    );
  });

  it("flags invalid schedule when down + balloon + possession exceeds net price (for both PERCENT and REMAINING_PERCENT)", () => {
    const percentExceeds = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "50",
      possessionType: "PERCENT",
      possessionValue: "30",
      // 50% + 30% + 25% = 105% of net price
      balloonType: "PERCENT",
      balloonValue: "25",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });
    expect(percentExceeds.isValid).toBe(false);
    expect(percentExceeds.validationError).toBeTruthy();

    const remainingExceeds = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "50",
      possessionType: "PERCENT",
      possessionValue: "30",
      // Financed balance is 20% (2M). 110% of financed balance (2.2M) > 2M
      balloonType: "REMAINING_PERCENT",
      balloonValue: "110",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });
    expect(remainingExceeds.isValid).toBe(false);
    expect(remainingExceeds.validationError).toBeTruthy();
  });

  it("accepts PERCENT, REMAINING_PERCENT, and AMOUNT balloonType values in createBookingSchema", () => {
    const basePayload = {
      unitId: "11111111-1111-4111-8111-111111111111",
      client: {
        title: "Mr" as const,
        fullName: "Test Client",
        relationPrefix: "S/O" as const,
        relationName: "Test Father",
        cnic: "35201-1234567-1",
        phone: "03001234567",
        homeAddress: "123 Main Street, Lahore",
        postalAddress: "123 Main Street, Lahore",
      },
      nextOfKin: {
        name: "Test Kin",
        relationPrefix: "S/O" as const,
        relationName: "Test Father",
        relation: "Brother",
        cnic: "35201-7654321-1",
        phone: "03007654321",
      },
      plan: "MONTHLY" as const,
      installmentCount: 36,
      startDate: "2026-03-01",
    };

    const defaultParsed = createBookingSchema.parse(basePayload);
    expect(defaultParsed.balloonType).toBe("PERCENT");
    expect(defaultParsed.postPossessionType).toBe("PERCENT");

    for (const type of ["PERCENT", "REMAINING_PERCENT", "AMOUNT"] as const) {
      const parsed = createBookingSchema.parse({
        ...basePayload,
        optionalMilestoneMode: "BALLOON",
        balloonType: type,
        balloonValue: type === "AMOUNT" ? "500000" : "10",
      });
      expect(parsed.balloonType).toBe(type);
      expect(parsed.optionalMilestoneMode).toBe("BALLOON");
    }

    const postPossParsed = createBookingSchema.parse({
      ...basePayload,
      optionalMilestoneMode: "POST_POSSESSION",
      postPossessionType: "PERCENT",
      postPossessionValue: "10",
      postPossessionDueDate: "2029-06-01",
    });
    expect(postPossParsed.optionalMilestoneMode).toBe("POST_POSSESSION");
    expect(postPossParsed.postPossessionType).toBe("PERCENT");
    expect(postPossParsed.postPossessionValue).toBe("10");
    expect(postPossParsed.postPossessionDueDate).toBe("2029-06-01");
  });

  it("supports Post-Possession Payment in PERCENT and AMOUNT modes with custom due date placed after Possession", () => {
    const customDueDate = new Date("2029-09-15T00:00:00Z");
    const percentSched = generateSchedule({
      listPricePkr: "54510000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      postPossessionType: "PERCENT",
      postPossessionValue: "10",
      postPossessionDueDate: customDueDate,
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });

    expect(percentSched.isValid).toBe(true);
    expect(percentSched.balloonCount).toBe(0);
    expect(percentSched.balloonTotalAmountPkr).toBe("0.00");
    expect(percentSched.postPossessionAmountPkr).toBe("5451000.00");
    expect(percentSched.postPossessionPercent).toBe(10);
    expect(percentSched.postPossessionDueDate?.toISOString()).toBe(
      customDueDate.toISOString(),
    );
    // 50% regular installment pool
    expect(percentSched.totalInstallmentsPkr).toBe("27255000.00");

    const postPossRows = percentSched.installments.filter(
      (i) => i.type === "POST_POSSESSION",
    );
    expect(postPossRows).toHaveLength(1);
    expect(postPossRows[0]?.label).toBe("Post-Possession Payment");
    expect(postPossRows[0]?.amountPkr).toBe("5451000.00");
    expect(postPossRows[0]?.dueDate.toISOString()).toBe(customDueDate.toISOString());

    // Must be last row after POSSESSION
    const lastRow = percentSched.installments[percentSched.installments.length - 1];
    const secondLastRow = percentSched.installments[percentSched.installments.length - 2];
    expect(secondLastRow?.type).toBe("POSSESSION");
    expect(lastRow?.type).toBe("POST_POSSESSION");

    const sumPercent = percentSched.installments.reduce(
      (acc, i) => acc + parseDecimal(i.amountPkr),
      0n,
    );
    expect(sumPercent + parseDecimal(percentSched.downPaymentPkr)).toBe(
      parseDecimal("54510000.00"),
    );

    // Fixed PKR amount mode
    const amountSched = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      postPossessionType: "AMOUNT",
      postPossessionValue: "1500000",
      postPossessionDueDate: "2029-12-01",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });

    expect(amountSched.isValid).toBe(true);
    expect(amountSched.postPossessionAmountPkr).toBe("1500000.00");
    expect(amountSched.postPossessionPercent).toBe(15);
    expect(amountSched.totalInstallmentsPkr).toBe("4500000.00");
    const sumAmount = amountSched.installments.reduce(
      (acc, i) => acc + parseDecimal(i.amountPkr),
      0n,
    );
    expect(sumAmount + parseDecimal(amountSched.downPaymentPkr)).toBe(
      parseDecimal("10000000.00"),
    );
  });

  it("supports None (neither balloon nor post-possession) allocating remaining 60% to regular installments", () => {
    const schedule = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });

    expect(schedule.isValid).toBe(true);
    expect(schedule.balloonCount).toBe(0);
    expect(schedule.balloonTotalAmountPkr).toBe("0.00");
    expect(schedule.postPossessionAmountPkr).toBe("0.00");
    expect(schedule.postPossessionDueDate).toBeNull();
    expect(schedule.totalInstallmentsPkr).toBe("6000000.00");
    expect(schedule.installments.filter((i) => i.type === "BALLOON")).toHaveLength(0);
    expect(
      schedule.installments.filter((i) => i.type === "POST_POSSESSION"),
    ).toHaveLength(0);
    expect(schedule.installments.filter((i) => i.type === "POSSESSION")).toHaveLength(1);
    const sum = schedule.installments.reduce(
      (acc, i) => acc + parseDecimal(i.amountPkr),
      0n,
    );
    expect(sum + parseDecimal(schedule.downPaymentPkr)).toBe(parseDecimal("10000000.00"));
  });

  it("flags invalid schedule when down + possession + post-possession exceeds net price", () => {
    const schedule = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "50",
      possessionType: "PERCENT",
      possessionValue: "30",
      postPossessionType: "PERCENT",
      postPossessionValue: "25",
      postPossessionDueDate: "2029-12-01",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2026-03-01T00:00:00Z"),
    });
    expect(schedule.isValid).toBe(false);
    expect(schedule.validationError).toBeTruthy();
  });

  it("supports toggling installment rounding between NEAREST_100 (default) and EXACT whole rupee (6F-RA24 case: Rs 1,83,300 vs Rs 1,83,333)", () => {
    const baseParams = {
      listPricePkr: "15024000.00",
      discountType: "AMOUNT" as const,
      discountValue: "1824000.00",
      downPaymentType: "PERCENT" as const,
      downPaymentValue: "25",
      possessionType: "PERCENT" as const,
      possessionValue: "15",
      postPossessionType: "PERCENT" as const,
      postPossessionValue: "10",
      postPossessionDueDate: "2030-02-02",
      plan: "MONTHLY" as const,
      installmentCount: 36,
      startDate: new Date("2027-01-02T00:00:00Z"),
    };

    const rounded = generateSchedule({
      ...baseParams,
      installmentRounding: "NEAREST_100",
    });
    const roundedReg = rounded.installments.filter((i) => i.type === "REGULAR");
    expect(rounded.installmentRounding).toBe("NEAREST_100");
    expect(roundedReg).toHaveLength(36);
    expect(roundedReg[0]?.amountPkr).toBe("183300.00");
    expect(roundedReg[34]?.amountPkr).toBe("183300.00");
    expect(roundedReg[35]?.amountPkr).toBe("184500.00");
    expect(
      rounded.installments.reduce((acc, i) => acc + parseDecimal(i.amountPkr), 0n) +
        parseDecimal(rounded.downPaymentPkr),
    ).toBe(parseDecimal("13200000.00"));

    const exact = generateSchedule({
      ...baseParams,
      installmentRounding: "EXACT",
    });
    const exactReg = exact.installments.filter((i) => i.type === "REGULAR");
    expect(exact.installmentRounding).toBe("EXACT");
    expect(exactReg).toHaveLength(36);
    expect(exactReg[0]?.amountPkr).toBe("183333.00");
    expect(exactReg[34]?.amountPkr).toBe("183333.00");
    expect(exactReg[35]?.amountPkr).toBe("183345.00");
    expect(
      exact.installments.reduce((acc, i) => acc + parseDecimal(i.amountPkr), 0n) +
        parseDecimal(exact.downPaymentPkr),
    ).toBe(parseDecimal("13200000.00"));
  });

  it("preserves exact paisa invariant under EXACT rounding for round-up and fractional paisa pools", () => {
    // 10,000,000 / 36 = 277,777.777... -> rounds to 277,778 for Months 1-35, 277,770 for Month 36
    const roundUp = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentPkr: "0.00",
      possessionAmountPkr: "0.00",
      plan: "MONTHLY",
      installmentCount: 36,
      installmentRounding: "EXACT",
      startDate: new Date("2027-01-01T00:00:00Z"),
    });
    const roundUpReg = roundUp.installments.filter((i) => i.type === "REGULAR");
    expect(roundUpReg[0]?.amountPkr).toBe("277778.00");
    expect(roundUpReg[34]?.amountPkr).toBe("277778.00");
    expect(roundUpReg[35]?.amountPkr).toBe("277770.00");
    expect(roundUpReg.reduce((acc, i) => acc + parseDecimal(i.amountPkr), 0n)).toBe(
      parseDecimal("10000000.00"),
    );

    // Fractional paisa balance
    const frac = generateSchedule({
      listPricePkr: "10000007.50",
      downPaymentPkr: "1000000.00",
      possessionAmountPkr: "0.00",
      plan: "MONTHLY",
      installmentCount: 7,
      installmentRounding: "EXACT",
      startDate: new Date("2027-01-01T00:00:00Z"),
    });
    expect(
      frac.installments.reduce((acc, i) => acc + parseDecimal(i.amountPkr), 0n) +
        parseDecimal(frac.downPaymentPkr),
    ).toBe(parseDecimal("10000007.50"));
  });

  it("validates installmentRounding in createBookingSchema with default NEAREST_100", () => {
    const validBase = {
      unitId: "03d919df-f595-44e4-b41f-955e32204fd5",
      client: {
        title: "Mr" as const,
        fullName: "Test Client",
        relationPrefix: "S/O" as const,
        relationName: "Test Father",
        cnic: "35201-1234567-1",
        phone: "03001234567",
        homeAddress: "123 Main Street, Lahore",
        postalAddress: "123 Main Street, Lahore",
      },
      nextOfKin: {
        name: "Test Kin",
        relationPrefix: "S/O" as const,
        relationName: "Test Client",
        relation: "Son",
        cnic: "35201-7654321-1",
        phone: "03007654321",
      },
      downPaymentType: "PERCENT" as const,
      downPaymentValue: "25",
      possessionType: "PERCENT" as const,
      possessionValue: "15",
      plan: "MONTHLY" as const,
      installmentCount: 36,
      startDate: "2027-01-02",
    };

    const parsedDefault = createBookingSchema.parse(validBase);
    expect(parsedDefault.installmentRounding).toBe("NEAREST_100");

    const parsedExact = createBookingSchema.parse({
      ...validBase,
      installmentRounding: "EXACT",
    });
    expect(parsedExact.installmentRounding).toBe("EXACT");

    const parsedInvalid = createBookingSchema.safeParse({
      ...validBase,
      installmentRounding: "INVALID",
    });
    expect(parsedInvalid.success).toBe(false);
  });
});

describe("Surcharge Policy (30-day grace, 0.05%/day beyond day 30, Waive/Remove)", () => {
  it("charges Rs 0 when overdue 30 days or fewer", () => {
    const res = calculateInstallmentSurcharge(
      {
        amount: "100000.00",
        paidAmount: "0.00",
        dueDate: new Date("2026-01-01T00:00:00Z"),
        status: "OVERDUE",
      },
      new Date("2026-01-31T00:00:00Z"), // exactly 30 days
    );
    expect(res.daysPastDue).toBe(30);
    expect(res.chargeableDays).toBe(0);
    expect(res.netDuePkr).toBe("0.00");
  });

  it("charges 0.05% per day ONLY on days beyond the 30-day grace period", () => {
    const res = calculateInstallmentSurcharge(
      {
        amount: "100000.00",
        paidAmount: "0.00",
        dueDate: new Date("2026-01-01T00:00:00Z"),
        status: "OVERDUE",
      },
      new Date("2026-02-05T00:00:00Z"), // 35 days -> 5 chargeable days
    );
    expect(res.daysPastDue).toBe(35);
    expect(res.chargeableDays).toBe(5);
    // 100,000 * 0.05% * 5 = 250.00
    expect(res.rawAccruedPkr).toBe("250.00");
    expect(res.netDuePkr).toBe("250.00");
  });

  it("computes surcharge on unpaid remainder for partially paid installments and respects waivers & paid surcharge", () => {
    const res = calculateInstallmentSurcharge(
      {
        amount: "100000.00",
        paidAmount: "40000.00", // unpaid = 60,000
        dueDate: new Date("2026-01-01T00:00:00Z"),
        status: "PARTIAL",
        surchargeWaivedAmount: "100.00",
        surchargePaidAmount: "50.00",
      },
      new Date("2026-02-10T00:00:00Z"), // 40 days -> 10 chargeable days
    );
    // 60,000 * 0.05% * 10 = 300.00; minus 100 waived, minus 50 paid = 150.00
    expect(res.rawAccruedPkr).toBe("300.00");
    expect(res.waivedPkr).toBe("100.00");
    expect(res.paidPkr).toBe("50.00");
    expect(res.netDuePkr).toBe("150.00");
  });

  it("zeros out surcharge when waived or booking is exempt (Surcharge Remove Policy)", () => {
    const summary = summarizeBookingSurcharges(
      [
        {
          amount: "200000.00",
          paidAmount: "0.00",
          dueDate: new Date("2026-01-01T00:00:00Z"),
          status: "OVERDUE",
        },
      ],
      true, // bookingSurchargeExempt
      new Date("2026-03-01T00:00:00Z"),
    );
    expect(summary.totalNetDuePkr).toBe("0.00");
    expect(parseDecimal(summary.totalWaivedPkr)).toBeGreaterThan(0n);
  });

  it("keeps surcharge due after principal-only payoff (PAID freeze at paidAt)", () => {
    const res = calculateInstallmentSurcharge(
      {
        amount: "100000.00",
        paidAmount: "100000.00",
        dueDate: new Date("2026-01-01T00:00:00Z"),
        status: "PAID",
        paidAt: new Date("2026-02-05T00:00:00Z"),
      },
      new Date("2026-04-01T00:00:00Z"),
    );
    expect(res.chargeableDays).toBe(5);
    expect(res.rawAccruedPkr).toBe("250.00");
    expect(res.netDuePkr).toBe("250.00");
    expect(res.unpaidPrincipalPkr).toBe("0.00");
  });
});
