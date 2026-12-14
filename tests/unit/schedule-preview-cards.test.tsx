import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as React from "react";
import { generateSchedule } from "@/features/sales/calculator";
import { SchedulePreviewCards } from "@/features/sales/components/schedule-preview-cards";
import { formatPkr, parseDecimal } from "@/lib/money";

afterEach(() => {
  cleanup();
});

describe("SchedulePreviewCards", () => {
  it("shows a single consolidated installment row in Schedule Preview without splitting 1, 2, and 3-36", () => {
    const schedule = generateSchedule({
      listPricePkr: "50855300.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      balloonType: "PERCENT",
      balloonValue: "10",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2027-01-02T00:00:00.000Z"),
    });

    render(<SchedulePreviewCards schedule={schedule} plan="MONTHLY" />);

    expect(screen.getByText("Schedule Preview")).toBeInTheDocument();
    expect(screen.getByText("36 installments")).toBeInTheDocument();

    // Must not split into Inst #01, Inst #02, Inst #03-36 in the summary card
    expect(screen.queryByText(/Inst #01/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Inst #02/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Inst #03/i)).not.toBeInTheDocument();

    // Must show one consolidated installment line with totalInstallmentsPkr
    const installmentRow = screen
      .getByText("Monthly Installments (36 payments)")
      .closest("tr");
    expect(installmentRow).not.toBeNull();
    expect(
      within(installmentRow!).getByText(formatPkr(schedule.totalInstallmentsPkr)),
    ).toBeInTheDocument();

    // Other summary rows still present
    expect(screen.getByText("On Booking (Down Payment)")).toBeInTheDocument();
    expect(screen.getByText(formatPkr(schedule.downPaymentPkr))).toBeInTheDocument();
    expect(screen.getByText("Annual Balloons (3 payments)")).toBeInTheDocument();
    expect(
      screen.getByText(formatPkr(schedule.balloonTotalAmountPkr)),
    ).toBeInTheDocument();
    expect(screen.getByText("On Possession")).toBeInTheDocument();
    expect(screen.getByText(formatPkr(schedule.possessionAmountPkr))).toBeInTheDocument();
    expect(screen.getByText("Total Net Price")).toBeInTheDocument();
    expect(screen.getByText(formatPkr(schedule.netPricePkr))).toBeInTheDocument();
  });

  it("renders an expandable Full Schedule Preview card below that shows all months, balloons, and possession when expanded", () => {
    const schedule = generateSchedule({
      listPricePkr: "50855300.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      balloonType: "PERCENT",
      balloonValue: "10",
      plan: "MONTHLY",
      installmentCount: 36,
      startDate: new Date("2027-01-02T00:00:00.000Z"),
    });

    render(<SchedulePreviewCards schedule={schedule} plan="MONTHLY" />);

    const toggleButton = screen.getByRole("button", { name: /Full Schedule Preview/i });
    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Installment #01")).not.toBeInTheDocument();

    // Expand card
    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute("aria-expanded", "true");

    const content = document.getElementById("full-schedule-preview-content");
    expect(content).not.toBeNull();

    // All 36 regular installments + 3 balloons + 1 possession + 1 down payment = 41 rows
    const rows = within(content!).getAllByRole("row");
    // 1 header row + 41 body rows = 42 rows
    expect(rows).toHaveLength(42);

    expect(within(content!).getByText("Down Payment")).toBeInTheDocument();
    expect(within(content!).getByText("Installment #01")).toBeInTheDocument();
    expect(within(content!).getByText("Installment #36")).toBeInTheDocument();
    expect(within(content!).getByText("Year 1 Balloon Payment")).toBeInTheDocument();
    expect(within(content!).getByText("Year 2 Balloon Payment")).toBeInTheDocument();
    expect(within(content!).getByText("Year 3 Balloon Payment")).toBeInTheDocument();
    expect(within(content!).getByText("Possession Payment")).toBeInTheDocument();

    // Verify exact sum of body rows equals Net Price
    const bodyRows = rows.slice(1);
    const sumPaisa = bodyRows.reduce((acc, row) => {
      const cells = within(row).getAllByRole("cell");
      const amountText = cells[2]?.textContent ?? "";
      const cleaned = amountText.replace(/^Rs\s*/, "").replace(/,/g, "");
      return acc + parseDecimal(cleaned);
    }, 0n);
    expect(sumPaisa).toBe(parseDecimal(schedule.netPricePkr));

    // Collapse again
    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("full-schedule-preview-content")).toBeNull();
  });

  it("includes Post-Possession milestone in both summary and expanded full schedule when configured", () => {
    const schedule = generateSchedule({
      listPricePkr: "20000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      postPossessionType: "PERCENT",
      postPossessionValue: "10",
      postPossessionDueDate: "2028-06-15",
      plan: "QUARTERLY",
      installmentCount: 4,
      startDate: new Date("2027-01-01T00:00:00.000Z"),
    });

    render(<SchedulePreviewCards schedule={schedule} plan="QUARTERLY" />);

    expect(screen.getByText("Quarterly Installments (4 payments)")).toBeInTheDocument();
    expect(screen.queryByText(/Annual Balloons/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Full Schedule Preview/i }));
    const content = document.getElementById("full-schedule-preview-content");
    expect(content).not.toBeNull();

    // 1 down payment + 4 quarterly + 1 possession + 1 post-possession = 7 body rows (+ 1 header = 8)
    const rows = within(content!).getAllByRole("row");
    expect(rows).toHaveLength(8);
    expect(within(content!).getByText("Installment #01")).toBeInTheDocument();
    expect(within(content!).getByText("Installment #04")).toBeInTheDocument();
    expect(within(content!).getByText("Possession Payment")).toBeInTheDocument();
    expect(within(content!).getByText("Post-Possession Payment")).toBeInTheDocument();
    expect(within(content!).queryByText(/Balloon/i)).not.toBeInTheDocument();
  });

  it("omits balloon and post-possession rows when neither optional milestone is selected", () => {
    const schedule = generateSchedule({
      listPricePkr: "10000000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      plan: "SEMI_ANNUAL",
      installmentCount: 6,
      startDate: new Date("2027-01-01T00:00:00.000Z"),
    });

    render(<SchedulePreviewCards schedule={schedule} plan="SEMI_ANNUAL" />);

    expect(screen.getByText("Semi-Annual Installments (6 payments)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Full Schedule Preview/i }));
    const content = document.getElementById("full-schedule-preview-content");
    expect(content).not.toBeNull();

    // 1 down payment + 6 semi-annual + 1 possession = 8 body rows (+ 1 header = 9)
    const rows = within(content!).getAllByRole("row");
    expect(rows).toHaveLength(9);
    expect(within(content!).getByText("Possession Payment")).toBeInTheDocument();
    expect(within(content!).queryByText(/Balloon/i)).not.toBeInTheDocument();
    expect(within(content!).queryByText(/Post-Possession/i)).not.toBeInTheDocument();
  });

  it("shows list price, discount, price after discount, and discounted rate per sq ft when discounted", () => {
    const schedule = generateSchedule({
      listPricePkr: "38208000.00",
      discountType: "AMOUNT",
      discountValue: "4600000.00",
      downPaymentType: "PERCENT",
      downPaymentValue: "25",
      possessionType: "PERCENT",
      possessionValue: "15",
      plan: "MONTHLY",
      installmentCount: 12,
      startDate: new Date("2027-01-01T00:00:00.000Z"),
    });

    render(
      <SchedulePreviewCards
        schedule={schedule}
        plan="MONTHLY"
        bookingDate="2025-06-15"
        areaSqft="1592.00"
        listRatePerSqftPkr="24000.00"
      />,
    );

    expect(screen.getByText("Total Price (List)")).toBeInTheDocument();
    expect(screen.getByText(formatPkr("38208000.00"))).toBeInTheDocument();
    expect(screen.getByText(/Discount \(12\.04%\)/)).toBeInTheDocument();
    expect(screen.getByText(`- ${formatPkr("4600000.00")}`)).toBeInTheDocument();
    expect(screen.getByText("Price After Discount")).toBeInTheDocument();
    expect(screen.getAllByText(formatPkr("33608000.00")).length).toBeGreaterThanOrEqual(
      1,
    );
    expect(screen.getByText("Discounted Rate / sq ft")).toBeInTheDocument();
    expect(screen.getByText(/Rs 21,110\.55/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Full Schedule Preview/i }));
    const content = document.getElementById("full-schedule-preview-content");
    expect(content).not.toBeNull();
    expect(within(content!).getByText("15 Jun 2025")).toBeInTheDocument();
  });
});
