/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ClockCountdown } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/ui/panel";
import { DefinitionList } from "@/components/ui/definition-list";
import { FormSection } from "@/components/ui/form-section";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PaymentMethod, ReservationPaymentType } from "@/db/schema/enums";
import { formatUnitDisplayCode } from "@/lib/area";
import { cn } from "@/lib/cn";
import { formatPkr } from "@/lib/money";
import { toast } from "sonner";
import { createReservation } from "../actions";
import {
  PaymentProofUpload,
  type PaymentProofValue,
} from "@/features/documents/components/payment-proof-upload";
import { type ClientInput, type NextOfKinInput } from "../schema";
import {
  clientFieldIssues,
  fieldErrorsForPrefix,
  instrumentStepIssues,
  isKinStarted,
  kinFieldIssues,
} from "../buyer-validation";
import { ClientForm } from "./client-form";
import { StepIssueList } from "./step-issue-list";
import { UnitSelector, type SelectableUnit } from "./unit-selector";

interface ReservationWizardProps {
  units: SelectableUnit[];
  floors: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  preselectedUnitId?: string;
  initialClient?: Partial<ClientInput>;
  initialNextOfKin?: Partial<NextOfKinInput>;
}

const DURATION_PRESETS = [
  { label: "24 Hours (1 Day)", days: 1 },
  { label: "3 Days", days: 3 },
  { label: "7 Days (1 Week)", days: 7 },
  { label: "15 Days", days: 15 },
  { label: "30 Days (1 Month)", days: 30 },
];

export function ReservationWizard({
  units,
  floors,
  categories,
  preselectedUnitId,
  initialClient,
  initialNextOfKin,
}: ReservationWizardProps) {
  const router = useRouter();
  const [selectedUnit, setSelectedUnit] = React.useState<SelectableUnit | null>(() => {
    return preselectedUnitId
      ? (units.find((u) => u.id === preselectedUnitId) ?? null)
      : null;
  });
  const [currentStep, setCurrentStep] = React.useState(
    preselectedUnitId && units.length > 0 ? 2 : 1,
  );

  const [client, setClient] = React.useState<ClientInput>({
    title: initialClient?.title ?? "Mr",
    fullName: initialClient?.fullName ?? "",
    relationPrefix: initialClient?.relationPrefix ?? "S/O",
    relationName: initialClient?.relationName ?? "",
    cnic: initialClient?.cnic ?? "",
    phone: initialClient?.phone ?? "",
    phoneOffice: initialClient?.phoneOffice ?? "",
    phoneRes: initialClient?.phoneRes ?? "",
    mobile2: initialClient?.mobile2 ?? "",
    email: initialClient?.email ?? "",
    homeAddress: initialClient?.homeAddress ?? "",
    postalAddress: initialClient?.postalAddress ?? "",
  });

  const [nextOfKin, setNextOfKin] = React.useState<NextOfKinInput>({
    name: initialNextOfKin?.name ?? "",
    relationPrefix: initialNextOfKin?.relationPrefix ?? "S/O",
    relationName: initialNextOfKin?.relationName ?? "",
    relation: initialNextOfKin?.relation ?? "",
    cnic: initialNextOfKin?.cnic ?? "",
    phone: initialNextOfKin?.phone ?? "",
    address: initialNextOfKin?.address ?? "",
  });

  const [durationDays, setDurationDays] = React.useState(7);
  const [isCustomDate, setIsCustomDate] = React.useState(false);
  const [customExpiryDate, setCustomExpiryDate] = React.useState("");
  const [includeToken, setIncludeToken] = React.useState(false);
  const [tokenPaymentType, setTokenPaymentType] =
    React.useState<ReservationPaymentType>("TOKEN");
  const [tokenAmount, setTokenAmount] = React.useState("");
  const [targetDownPayment, setTargetDownPayment] = React.useState("");
  const [tokenPaymentMethod, setTokenPaymentMethod] =
    React.useState<PaymentMethod>("CASH");
  const [tokenChequeNo, setTokenChequeNo] = React.useState("");
  const [tokenBank, setTokenBank] = React.useState("");
  const [tokenReference, setTokenReference] = React.useState("");
  const [tokenProof, setTokenProof] = React.useState<PaymentProofValue | null>(null);
  const [notes, setNotes] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [revealClientErrors, setRevealClientErrors] = React.useState(false);
  const [revealTokenErrors, setRevealTokenErrors] = React.useState(false);

  const canProceedStep1 = Boolean(selectedUnit);

  const clientStepIssues = React.useMemo(
    () => [
      ...clientFieldIssues(client, "Client", ""),
      ...kinFieldIssues(nextOfKin, "Nominee", "", { required: false }),
    ],
    [client, nextOfKin],
  );

  const tokenStepIssues = React.useMemo(() => {
    const issues: ReturnType<typeof instrumentStepIssues> = [];
    if (isCustomDate && !customExpiryDate.trim()) {
      issues.push({
        key: "customExpiryDate",
        message: "Choose a custom expiry date, or pick a hold-period preset.",
      });
    }
    if (includeToken) {
      const amount = Number(tokenAmount.replace(/,/g, ""));
      if (!tokenAmount.trim() || !Number.isFinite(amount) || amount <= 0) {
        issues.push({
          key: "tokenAmount",
          message: "Enter a token amount greater than 0, or uncheck the deposit.",
        });
      }
      issues.push(
        ...instrumentStepIssues(
          tokenPaymentMethod,
          tokenChequeNo,
          tokenBank,
          "Token payment",
        ),
      );
    }
    return issues;
  }, [
    customExpiryDate,
    includeToken,
    isCustomDate,
    tokenAmount,
    tokenBank,
    tokenChequeNo,
    tokenPaymentMethod,
  ]);

  async function handleConfirmReservation() {
    if (!selectedUnit) return;
    if (clientStepIssues.length > 0) {
      setRevealClientErrors(true);
      toast.error(clientStepIssues[0]!.message);
      setCurrentStep(2);
      return;
    }
    if (tokenStepIssues.length > 0) {
      setRevealTokenErrors(true);
      toast.error(tokenStepIssues[0]!.message);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await createReservation({
        unitId: selectedUnit.id,
        client,
        nextOfKin: isKinStarted(nextOfKin) ? nextOfKin : undefined,
        durationDays,
        customExpiryDate: isCustomDate ? customExpiryDate : undefined,
        tokenAmount: includeToken ? tokenAmount : "0",
        tokenPaymentType: includeToken ? tokenPaymentType : undefined,
        targetDownPayment:
          includeToken && targetDownPayment.trim() ? targetDownPayment : undefined,
        tokenPaymentMethod: includeToken ? tokenPaymentMethod : undefined,
        tokenChequeNo: includeToken && tokenChequeNo ? tokenChequeNo : undefined,
        tokenBank: includeToken && tokenBank ? tokenBank : undefined,
        tokenReference: includeToken && tokenReference ? tokenReference : undefined,
        tokenProofPath: includeToken && tokenProof ? tokenProof.storagePath : null,
        tokenProofMimeType: includeToken && tokenProof ? tokenProof.mimeType : null,
        notes: notes || undefined,
      });

      toast.success(`Unit ${selectedUnit.unitCode} reserved successfully!`);
      if (res?.id) {
        router.push(`/reservations/${res.id}` as never);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to create reservation");
      setIsSubmitting(false);
    }
  }

  function handleNextStep() {
    if (currentStep === 1) {
      if (!canProceedStep1) {
        toast.error("Please select a unit to hold");
        return;
      }
      setCurrentStep(2);
    } else if (currentStep === 2) {
      if (clientStepIssues.length > 0) {
        setRevealClientErrors(true);
        toast.error(clientStepIssues[0]!.message);
        document.getElementById("form-step-issues")?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
        return;
      }
      setRevealClientErrors(false);
      setCurrentStep(3);
    }
  }

  function renderActionButtons() {
    return (
      <div className="flex items-center gap-2">
        {currentStep > 1 && (
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => setCurrentStep((p) => Math.max(1, p - 1))}
            disabled={isSubmitting}
          >
            <ArrowLeft weight="light" className="size-4" />
            Previous
          </Button>
        )}

        {currentStep === 1 && (
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={handleNextStep}
            disabled={!canProceedStep1}
          >
            Next: Client Details
            <ArrowRight weight="light" className="size-4" />
          </Button>
        )}

        {currentStep === 2 && (
          <Button type="button" variant="primary" size="md" onClick={handleNextStep}>
            Next: Duration & Token
            <ArrowRight weight="light" className="size-4" />
          </Button>
        )}

        {currentStep === 3 && (
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={handleConfirmReservation}
            disabled={isSubmitting}
          >
            <Check weight="light" className="size-4" />
            {isSubmitting ? "Holding Unit..." : "Confirm Reservation"}
          </Button>
        )}
      </div>
    );
  }

  const expiryDate = React.useMemo(() => {
    if (isCustomDate && customExpiryDate) {
      return new Date(customExpiryDate).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    }
    const d = new Date();
    d.setDate(d.getDate() + durationDays);
    return d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }, [isCustomDate, customExpiryDate, durationDays]);

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        title="New Reservation"
        back={{ label: "Reservations", href: "/reservations" }}
        meta={
          [
            selectedUnit ? `Unit ${selectedUnit.unitCode}` : null,
            client.fullName.trim() ? client.fullName.trim() : null,
          ].filter(Boolean) as React.ReactNode[]
        }
        actions={renderActionButtons()}
      />

      {/* 3-Step Stepper Panel */}
      <div className="steps mb-6 flex max-w-full [scrollbar-width:none] overflow-x-auto rounded-[12px] border border-line bg-surface p-1 [&::-webkit-scrollbar]:hidden">
        {[
          { id: 1, label: "Select Unit" },
          { id: 2, label: "Client & Nominee" },
          { id: 3, label: "Duration & Confirmation" },
        ].map((step) => {
          const isDone = currentStep > step.id;
          const isCurrent = currentStep === step.id;

          return (
            <button
              key={step.id}
              type="button"
              disabled={!isDone && !isCurrent}
              onClick={() => {
                if (isDone) setCurrentStep(step.id);
              }}
              className={cn(
                "step relative flex flex-1 shrink-0 items-center gap-2.5 px-3.5 py-3 text-[13px] font-medium whitespace-nowrap transition-colors select-none",
                isDone && "cursor-pointer text-ink hover:text-primary",
                isCurrent && "font-semibold text-primary",
                !isDone && !isCurrent && "cursor-not-allowed text-ink-muted",
              )}
            >
              <span
                className={cn(
                  "n flex size-5.5 shrink-0 items-center justify-center rounded-full text-[11.5px] transition-colors",
                  isDone && "bg-primary font-bold text-white",
                  isCurrent &&
                    "border-[1.5px] border-primary bg-primary-soft/40 font-bold text-primary",
                  !isDone &&
                    !isCurrent &&
                    "border border-line-strong bg-surface text-ink-muted",
                )}
              >
                {isDone ? <Check weight="light" className="size-3" /> : step.id}
              </span>
              <span className="truncate">{step.label}</span>
              {isCurrent && (
                <span className="absolute right-3.5 bottom-[-1px] left-3.5 h-[2px] bg-primary" />
              )}
            </button>
          );
        })}
      </div>

      {/* 2-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column (8 cols): Step Content */}
        <div
          className={cn(
            selectedUnit && currentStep > 1 ? "lg:col-span-8" : "lg:col-span-12",
            "space-y-6",
          )}
        >
          {/* Step 1: Unit Selector */}
          {currentStep === 1 && (
            <Panel title="Select Unit" hint="Filter by floor, category, or code">
              <UnitSelector
                units={units}
                selectedUnitId={selectedUnit?.id}
                onSelectUnit={(u) => setSelectedUnit(u)}
                floors={floors}
                categories={categories}
              />
            </Panel>
          )}

          {/* Step 2: Client Form */}
          {currentStep === 2 && (
            <div className="space-y-6">
              {revealClientErrors ? <StepIssueList issues={clientStepIssues} /> : null}
              <Panel>
                <ClientForm
                  client={client}
                  nextOfKin={nextOfKin}
                  onChangeClient={setClient}
                  onChangeNextOfKin={setNextOfKin}
                  showNextOfKin={true}
                  kinCnicRequired={isKinStarted(nextOfKin)}
                  errors={
                    revealClientErrors
                      ? fieldErrorsForPrefix(clientStepIssues, "")
                      : undefined
                  }
                />
              </Panel>
            </div>
          )}

          {/* Step 3: Duration & Notes */}
          {currentStep === 3 && selectedUnit && (
            <div className="space-y-6">
              {revealTokenErrors ? <StepIssueList issues={tokenStepIssues} /> : null}
              <FormSection
                title="Hold Period"
                description="Select temporary hold duration before the unit expires back to available."
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    {DURATION_PRESETS.map((p) => {
                      const isSelected = !isCustomDate && durationDays === p.days;
                      return (
                        <button
                          key={p.days}
                          type="button"
                          onClick={() => {
                            setIsCustomDate(false);
                            setDurationDays(p.days);
                          }}
                          className={cn(
                            "rounded-[8px] border p-3 text-center text-[12.5px] font-medium transition-all",
                            isSelected
                              ? "border-primary bg-primary-soft/40 font-semibold text-primary shadow-xs"
                              : "border-line bg-surface text-ink hover:border-line-strong",
                          )}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2">
                    <label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={isCustomDate}
                        onChange={(e) => setIsCustomDate(e.target.checked)}
                        className="rounded border-line"
                      />
                      Specify custom expiration date & time
                    </label>

                    {isCustomDate && (
                      <div className="mt-2 max-w-xs">
                        <Input
                          type="datetime-local"
                          value={customExpiryDate}
                          onChange={(e) => setCustomExpiryDate(e.target.value)}
                          className="h-9"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </FormSection>

              <FormSection
                title="Token Payment"
                description="Optional token amount tracked in client records and deductible from down payment on booking conversion."
              >
                <div className="space-y-4">
                  <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-ink">
                    <Checkbox
                      checked={includeToken}
                      onCheckedChange={(v) => {
                        const checked = Boolean(v);
                        setIncludeToken(checked);
                        if (
                          checked &&
                          !targetDownPayment.trim() &&
                          selectedUnit?.computedPricePkr
                        ) {
                          const price = Number(
                            String(selectedUnit.computedPricePkr).replace(/,/g, ""),
                          );
                          if (Number.isFinite(price) && price > 0) {
                            setTargetDownPayment(String(Math.round(price * 0.25)));
                          }
                        }
                      }}
                    />
                    <span>Record Deposit Amount (Optional)</span>
                  </label>

                  {includeToken && (
                    <div className="grid grid-cols-1 gap-4 rounded-[8px] border border-line bg-subtle/30 p-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <Label
                          htmlFor="token-payment-type"
                          className="mb-1 block text-[12px]"
                        >
                          Deposit Type <span className="text-bad">*</span>
                        </Label>
                        <Select
                          value={tokenPaymentType}
                          onValueChange={(v) =>
                            setTokenPaymentType(v as ReservationPaymentType)
                          }
                        >
                          <SelectTrigger id="token-payment-type">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="TOKEN">Token Amount</SelectItem>
                            <SelectItem value="DOWN_PAYMENT">
                              Down Payment Amount (Partial Down Payment)
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="mt-1.5 text-[11px] text-ink-muted">
                          {tokenPaymentType === "DOWN_PAYMENT"
                            ? "Recorded as a Partial Down Payment. The receipt will mention only Down Payment (Partial Down Payment) and will be deducted from the booking down payment on conversion."
                            : "Recorded as a Token Payment for holding the unit. The receipt will be labeled Token Payment and will be deducted from the booking down payment on conversion."}
                        </p>
                      </div>

                      <div>
                        <Label htmlFor="token-amount" className="mb-1 block text-[12px]">
                          {tokenPaymentType === "DOWN_PAYMENT"
                            ? "Down Payment Amount Today (PKR)"
                            : "Token Amount Today (PKR)"}{" "}
                          <span className="text-bad">*</span>
                        </Label>
                        <MoneyInput
                          id="token-amount"
                          aria-invalid={revealTokenErrors && !tokenAmount.trim()}
                          value={tokenAmount}
                          onValueChange={setTokenAmount}
                          placeholder="e.g. 1,00,00,000"
                        />
                        {revealTokenErrors &&
                        tokenStepIssues.some((item) => item.key === "tokenAmount") ? (
                          <p className="mt-1 text-[11px] font-medium text-bad">
                            {
                              tokenStepIssues.find((item) => item.key === "tokenAmount")
                                ?.message
                            }
                          </p>
                        ) : null}
                      </div>

                      <div>
                        <Label
                          htmlFor="target-dp-amount"
                          className="mb-1 block text-[12px]"
                        >
                          Target Down Payment (PKR, Optional)
                        </Label>
                        <MoneyInput
                          id="target-dp-amount"
                          value={targetDownPayment}
                          onValueChange={setTargetDownPayment}
                          placeholder="e.g. 2,00,00,000 (25%)"
                        />
                        <p className="mt-1 text-[11px] text-ink-muted">
                          Tracks weekly token tranches toward full down payment.
                        </p>
                      </div>

                      <div>
                        <Label htmlFor="token-method" className="mb-1 block text-[12px]">
                          Payment Method <span className="text-bad">*</span>
                        </Label>
                        <Select
                          value={tokenPaymentMethod}
                          onValueChange={(v) => setTokenPaymentMethod(v as PaymentMethod)}
                        >
                          <SelectTrigger id="token-method">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="CASH">Cash</SelectItem>
                            <SelectItem value="CHEQUE">Cheque</SelectItem>
                            <SelectItem value="BANK_TRANSFER">Bank Transfer</SelectItem>
                            <SelectItem value="PAY_ORDER">Pay Order</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {tokenPaymentMethod !== "CASH" && (
                        <>
                          <div>
                            <Label
                              htmlFor="token-cheque"
                              className="mb-1 block text-[12px]"
                            >
                              Cheque / Instrument No
                            </Label>
                            <Input
                              id="token-cheque"
                              aria-invalid={
                                revealTokenErrors &&
                                tokenStepIssues.some((item) => item.field === "chequeNo")
                              }
                              value={tokenChequeNo}
                              onChange={(e) => setTokenChequeNo(e.target.value)}
                              placeholder="e.g. CHQ-123456"
                            />
                            {revealTokenErrors &&
                            tokenStepIssues.some((item) => item.field === "chequeNo") ? (
                              <p className="mt-1 text-[11px] font-medium text-bad">
                                {
                                  tokenStepIssues.find(
                                    (item) => item.field === "chequeNo",
                                  )?.message
                                }
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <Label
                              htmlFor="token-bank"
                              className="mb-1 block text-[12px]"
                            >
                              Bank Name
                            </Label>
                            <Input
                              id="token-bank"
                              aria-invalid={
                                revealTokenErrors &&
                                tokenStepIssues.some((item) => item.field === "bank")
                              }
                              value={tokenBank}
                              onChange={(e) => setTokenBank(e.target.value)}
                              placeholder="e.g. UBL Satellite Town"
                            />
                            {revealTokenErrors &&
                            tokenStepIssues.some((item) => item.field === "bank") ? (
                              <p className="mt-1 text-[11px] font-medium text-bad">
                                {
                                  tokenStepIssues.find((item) => item.field === "bank")
                                    ?.message
                                }
                              </p>
                            ) : null}
                          </div>
                        </>
                      )}

                      <div className="sm:col-span-2">
                        <Label htmlFor="token-ref" className="mb-1 block text-[12px]">
                          Token Reference (Optional)
                        </Label>
                        <Input
                          id="token-ref"
                          value={tokenReference}
                          onChange={(e) => setTokenReference(e.target.value)}
                          placeholder="Slip / receipt reference"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <PaymentProofUpload
                          value={tokenProof}
                          onChange={setTokenProof}
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </FormSection>

              <FormSection
                title="Reservation Notes"
                description="Internal remarks or client requirements for this reservation."
              >
                <Input
                  id="res-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Client visiting on weekend to review payment terms"
                  className="h-9"
                />
              </FormSection>
            </div>
          )}
        </div>

        {/* Right Column (4 cols): Sticky Hold Summary */}
        {selectedUnit && currentStep > 1 && (
          <div className="space-y-5 lg:col-span-4">
            <div className="sticky top-20 space-y-5">
              <Panel title="Hold Summary" hint="Reservation overview">
                <DefinitionList
                  items={[
                    {
                      label: "Unit Code",
                      value: (
                        <span className="font-sans font-medium text-ink tabular-nums">
                          {formatUnitDisplayCode(
                            selectedUnit.unitCode,
                            selectedUnit.categoryName,
                          )}
                        </span>
                      ),
                    },
                    {
                      label: "Floor / Block",
                      value: `${selectedUnit.floorName} · ${selectedUnit.blockName}`,
                    },
                    {
                      label: "Category",
                      value: selectedUnit.categoryName,
                    },
                    {
                      label: "List Price",
                      value: (
                        <span className="font-semibold text-ink tabular-nums">
                          {formatPkr(selectedUnit.computedPricePkr || "0")}
                        </span>
                      ),
                    },
                    {
                      label: "Hold Period",
                      value: isCustomDate ? "Custom" : `${durationDays} days`,
                    },
                    {
                      label: "Expires At",
                      value: (
                        <span className="font-sans font-medium text-primary tabular-nums">
                          {expiryDate}
                        </span>
                      ),
                    },
                    {
                      label: "Token",
                      value:
                        includeToken &&
                        tokenAmount.trim() &&
                        Number(tokenAmount.replace(/,/g, "")) > 0 ? (
                          <span className="font-semibold text-ink tabular-nums">
                            {formatPkr(tokenAmount)}{" "}
                            <span className="font-normal text-ink-muted">
                              ({tokenPaymentMethod.replace("_", " ")})
                            </span>
                          </span>
                        ) : (
                          <span className="text-ink-muted">No token (hold only)</span>
                        ),
                    },
                  ]}
                />
              </Panel>

              <div className="rounded-[10px] border border-line bg-subtle/30 p-4 text-[12px] text-ink-muted">
                <p>
                  Reserving a unit marks its status as{" "}
                  <strong className="text-ink">RESERVED</strong> and takes it off the
                  market until the expiration deadline.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
