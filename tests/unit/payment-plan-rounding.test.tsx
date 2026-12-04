import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import {
  PaymentPlanPanel,
  type PaymentPlanStateFields,
} from "@/features/sales/components/payment-plan-panel";
import type { InstallmentRoundingMode } from "@/features/sales/calculator";

afterEach(() => {
  cleanup();
});

function TestHarness({
  initialRounding = "NEAREST_100",
}: {
  initialRounding?: InstallmentRoundingMode;
}) {
  const [state, setState] = React.useState<PaymentPlanStateFields>({
    discountType: "AMOUNT",
    discountValue: "1824000",
    discountReason: "Approved",
    downPaymentType: "PERCENT",
    downPaymentValue: "25",
    possessionType: "PERCENT",
    possessionValue: "15",
    optionalMilestoneMode: "POST_POSSESSION",
    balloonType: "PERCENT",
    balloonValue: "0",
    postPossessionType: "PERCENT",
    postPossessionValue: "10",
    postPossessionDueDate: "2030-02-02",
    adjustTokenAmount: true,
    plan: "MONTHLY",
    installmentCount: 36,
    installmentRounding: initialRounding,
    startDate: "2027-01-02",
    paymentMethod: "CASH",
    chequeNo: "",
    bank: "",
    notes: "",
  });

  return (
    <PaymentPlanPanel
      listPricePkr="15024000.00"
      role="ADMIN"
      discountType={state.discountType}
      discountValue={state.discountValue}
      discountReason={state.discountReason}
      downPaymentType={state.downPaymentType}
      downPaymentValue={state.downPaymentValue}
      possessionType={state.possessionType}
      possessionValue={state.possessionValue}
      optionalMilestoneMode={state.optionalMilestoneMode}
      balloonType={state.balloonType}
      balloonValue={state.balloonValue}
      postPossessionType={state.postPossessionType}
      postPossessionValue={state.postPossessionValue}
      postPossessionDueDate={state.postPossessionDueDate}
      adjustTokenAmount={state.adjustTokenAmount}
      plan={state.plan}
      installmentCount={state.installmentCount}
      installmentRounding={state.installmentRounding}
      startDate={state.startDate}
      paymentMethod={state.paymentMethod}
      chequeNo={state.chequeNo}
      bank={state.bank}
      notes={state.notes}
      onChange={(fields) => setState((prev) => ({ ...prev, ...fields }))}
    />
  );
}

describe("PaymentPlanPanel installment rounding option", () => {
  it("renders both rounding options with live previews and updates frequency cards when toggled", () => {
    render(<TestHarness initialRounding="NEAREST_100" />);

    const roundBtn = screen.getByRole("button", { name: /Round to Nearest Rs 100/i });
    const exactBtn = screen.getByRole("button", { name: /No Rounding \(Exact Rupee\)/i });

    expect(roundBtn).toHaveAttribute("aria-pressed", "true");
    expect(exactBtn).toHaveAttribute("aria-pressed", "false");

    // Both options display live computed amounts for Rs 6,600,000 / 36
    expect(
      screen.getByText(/Rs 1,83,300 \/ month · Final Rs 1,84,500/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Rs 1,83,333 \/ month · Final Rs 1,83,345/),
    ).toBeInTheDocument();

    // Frequency card starts with rounded Rs 1,83,300
    expect(screen.getByText("36 × Rs 1,83,300")).toBeInTheDocument();

    // Switch to No Rounding (Exact Rupee)
    fireEvent.click(exactBtn);
    expect(exactBtn).toHaveAttribute("aria-pressed", "true");
    expect(roundBtn).toHaveAttribute("aria-pressed", "false");

    // Frequency card updates immediately to Rs 1,83,333
    expect(screen.getByText("36 × Rs 1,83,333")).toBeInTheDocument();
  });
});
