/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/ui/panel";
import { FormSection } from "@/components/ui/form-section";
import { DefinitionList, DefinitionRow } from "@/components/ui/definition-list";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { effectivePricingArea } from "@/lib/area";
import { formatPkr, summarizePricing } from "@/lib/money";
import { cn } from "@/lib/cn";
import { toast } from "sonner";
import type { UserRole, PaymentMethod } from "@/db/schema/enums";
import {
  PaymentProofUpload,
  type PaymentProofValue,
} from "@/features/documents/components/payment-proof-upload";
import {
  ClientDocumentFields,
  KinDocumentFields,
  type DocSlotMap,
} from "@/features/documents/components/document-fields";
import type { ExistingDocument } from "@/features/documents/components/document-upload";
import { collectPending, flushPendingUploads } from "@/features/documents/upload-client";
import { createDirectSale } from "../actions";
import { CNIC_REGEX, formatCnic, type ClientInput, type NextOfKinInput } from "../schema";
import { ClientForm } from "./client-form";
import { UnitSelector, type SelectableUnit } from "./unit-selector";

interface DirectSaleScreenProps {
  units: SelectableUnit[];
  floors: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  role: UserRole;
  preselectedUnitId?: string;
  preselectedClientId?: string;
  initialClient?: Partial<ClientInput>;
  initialNextOfKin?: Partial<NextOfKinInput>;
}

export function DirectSaleScreen({
  units,
  floors,
  categories,
  role,
  preselectedUnitId,
  preselectedClientId,
  initialClient,
  initialNextOfKin,
}: DirectSaleScreenProps) {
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

  const [salePrice, setSalePrice] = React.useState("");
  const [priceAdjustmentReason, setPriceAdjustmentReason] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>("CASH");
  const [chequeNo, setChequeNo] = React.useState("");
  const [bank, setBank] = React.useState("");
  const [proof, setProof] = React.useState<PaymentProofValue | null>(null);
  const [notes, setNotes] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isAdvancing, setIsAdvancing] = React.useState(false);
  const advancingRef = React.useRef(false);
  const [clientId, setClientId] = React.useState<string | null>(
    preselectedClientId ?? null,
  );
  const [kinId, setKinId] = React.useState<string | null>(null);
  const [clientDocs, setClientDocs] = React.useState<DocSlotMap>({});
  const [kinDocs, setKinDocs] = React.useState<DocSlotMap>({});
  const [docErrors, setDocErrors] = React.useState<Partial<Record<string, string>>>({});

  React.useEffect(() => {
    if (selectedUnit && !salePrice) {
      setSalePrice(selectedUnit.computedPricePkr || "0.00");
    }
  }, [selectedUnit, salePrice]);

  const askingPrice = selectedUnit?.computedPricePkr || "0.00";
  const askingNum = Number(askingPrice.replace(/,/g, "")) || 0;
  const saleNum = Number(salePrice.replace(/,/g, "")) || 0;
  const concessionDelta = askingNum - saleNum;

  const isCustomPrice = Boolean(
    salePrice && Math.round(saleNum * 100) !== Math.round(askingNum * 100),
  );
  const pricingArea = selectedUnit
    ? effectivePricingArea(selectedUnit.grossAreaSqft, selectedUnit.netAreaSqft)
    : null;
  const pricingSummary = React.useMemo(
    () =>
      summarizePricing({
        listPricePkr: askingPrice,
        netPricePkr: salePrice || askingPrice,
        areaSqft: pricingArea,
        listRatePerSqftPkr: selectedUnit?.ratePerSqftPkr,
      }),
    [askingPrice, salePrice, pricingArea, selectedUnit?.ratePerSqftPkr],
  );
  const isAdmin = role === "ADMIN";

  async function handleConfirmSale() {
    if (!selectedUnit) return;
    const isClientCnicValid = CNIC_REGEX.test(formatCnic(client.cnic));
    const isKinCnicValid =
      !nextOfKin.cnic?.trim() || CNIC_REGEX.test(formatCnic(nextOfKin.cnic));

    if (client.fullName.trim().length < 2) {
      toast.error("Please enter the client's full name (at least 2 characters)");
      return;
    }
    if (client.relationName.trim().length < 2) {
      toast.error("Please enter the client's S/O or W/O name");
      return;
    }
    if (!isClientCnicValid) {
      const digits = client.cnic.replace(/\D/g, "").length;
      toast.error(
        `CNIC must be 13 digits matching format 12345-1234567-1 (currently ${digits} digits)`,
      );
      return;
    }
    if (client.phone.trim().length < 10) {
      toast.error("Please enter a valid client phone number (at least 10 digits)");
      return;
    }
    if (client.homeAddress.trim().length < 5 || client.postalAddress.trim().length < 5) {
      toast.error("Home and postal addresses must each be at least 5 characters");
      return;
    }
    if (
      nextOfKin.name.trim().length < 2 ||
      nextOfKin.relationName.trim().length < 2 ||
      nextOfKin.relation.trim().length < 2
    ) {
      toast.error("Please fill in next of kin name, S/O or W/O name, and relation");
      return;
    }
    if (nextOfKin.phone.trim().length < 10) {
      toast.error("Please enter a valid nominee phone number (at least 10 digits)");
      return;
    }
    if (!nextOfKin.cnic?.trim() || !isKinCnicValid) {
      const digits = (nextOfKin.cnic || "").replace(/\D/g, "").length;
      toast.error(
        `Nominee CNIC must be 13 digits (format 12345-1234567-1, currently ${digits} digits)`,
      );
      return;
    }

    if (isCustomPrice && !isAdmin) {
      toast.error("Custom sale price requires Administrator authorization.");
      return;
    }
    if (isCustomPrice && !priceAdjustmentReason.trim()) {
      toast.error("Please enter a reason for modifying the sale price.");
      return;
    }

    setIsSubmitting(true);
    try {
      let docUploadWarning: string | null = null;
      const pending = collectPending({ client: clientDocs, kin: kinDocs });
      if (pending.length > 0) {
        try {
          const saved = await flushPendingUploads({
            pending,
            client,
            nextOfKin,
            clientId,
            kinId,
          });
          setClientId(saved.clientId);
          if (saved.kinId) setKinId(saved.kinId);
        } catch (docErr: any) {
          const msg =
            typeof docErr?.message === "string" &&
            !docErr.message.includes("Minified React error")
              ? docErr.message
              : "Document storage is unavailable right now";
          docUploadWarning = msg;
        }
      }

      const response = await createDirectSale({
        unitId: selectedUnit.id,
        client,
        nextOfKin,
        salePricePkr: salePrice,
        priceAdjustmentReason: isCustomPrice ? priceAdjustmentReason : undefined,
        paymentMethod,
        chequeNo: chequeNo || undefined,
        bank: bank || undefined,
        proofPath: proof?.storagePath ?? null,
        proofMimeType: proof?.mimeType ?? null,
        notes: notes || undefined,
      });

      if (!response.ok) {
        toast.error(response.error || "Failed to complete direct sale");
        setIsSubmitting(false);
        return;
      }

      const result = response.data;
      if (docUploadWarning) {
        toast.warning(
          `Sale completed, but documents were not uploaded (${docUploadWarning}). You can upload them on the sale page.`,
        );
      }

      toast.success(`Unit ${selectedUnit.unitCode} sold successfully!`, {
        action: result?.id
          ? {
              label: "Download receipt",
              onClick: () => {
                window.location.href = `/api/documents/sale/${result.id}/receipt.pdf`;
              },
            }
          : undefined,
      });
      if (result?.id) {
        router.push(`/sold/${result.id}` as never);
      }
    } catch (err: any) {
      const msg =
        typeof err?.message === "string" && !err.message.includes("Minified React error")
          ? err.message
          : "Failed to complete direct sale. Please check all fields and try again.";
      toast.error(msg);
      setIsSubmitting(false);
    }
  }

  async function handleNextStep() {
    if (advancingRef.current || isSubmitting) return;
    advancingRef.current = true;
    const step = currentStep;
    setIsAdvancing(true);
    try {
      if (step === 1 && !selectedUnit) {
        toast.error("Please select a unit to sell");
        return;
      }
      if (step === 2) {
        if (
          client.fullName.trim().length < 2 ||
          client.relationName.trim().length < 2 ||
          !client.cnic.trim() ||
          client.phone.trim().length < 10
        ) {
          toast.error("Please fill in required buyer details (phone min 10 digits)");
          return;
        }
        if (!CNIC_REGEX.test(formatCnic(client.cnic))) {
          const digits = client.cnic.replace(/\D/g, "").length;
          toast.error(
            `Client CNIC must be 13 digits matching format 12345-1234567-1 (currently ${digits} digits)`,
          );
          return;
        }
        if (
          client.homeAddress.trim().length < 5 ||
          client.postalAddress.trim().length < 5
        ) {
          toast.error("Home and postal addresses must each be at least 5 characters");
          return;
        }
        if (
          nextOfKin.name.trim().length < 2 ||
          nextOfKin.relationName.trim().length < 2 ||
          nextOfKin.relation.trim().length < 2 ||
          nextOfKin.phone.trim().length < 10 ||
          !nextOfKin.cnic?.trim()
        ) {
          toast.error(
            "Please fill in required next of kin details (phone min 10 digits)",
          );
          return;
        }
        if (!CNIC_REGEX.test(formatCnic(nextOfKin.cnic))) {
          const digits = nextOfKin.cnic.replace(/\D/g, "").length;
          toast.error(
            `Nominee CNIC must be 13 digits matching format 12345-1234567-1 (currently ${digits} digits)`,
          );
          return;
        }
        setDocErrors({});
      }
      setCurrentStep(step + 1);
    } finally {
      advancingRef.current = false;
      setIsAdvancing(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5 pb-20">
      <PageHeader
        back={{ href: "/sold", label: "Sold Units" }}
        title="New Direct Sale"
        description="Mark a commercial unit as sold immediately with full upfront payment settlement."
      />

      {/* 3-Step Stepper Bar */}
      <div className="overflow-hidden rounded-[8px] border border-line bg-surface">
        <div className="grid grid-cols-3 divide-x divide-line text-[13px]">
          {[
            { num: 1, title: "Property Unit" },
            { num: 2, title: "Buyer Information" },
            { num: 3, title: "Pricing & Settlement" },
          ].map((s) => {
            const isCurrent = currentStep === s.num;
            const isDone = currentStep > s.num;
            return (
              <div
                key={s.num}
                className={cn(
                  "flex items-center gap-2.5 px-4 py-3 font-medium transition-colors",
                  isCurrent && "bg-subtle/70 font-semibold text-primary",
                  isDone && "text-ink",
                  !isCurrent && !isDone && "text-ink-muted",
                )}
              >
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-full text-[11px] font-bold tabular-nums",
                    isCurrent && "bg-primary text-white",
                    isDone && "bg-available text-white",
                    !isCurrent && !isDone && "bg-subtle text-ink-muted",
                  )}
                >
                  {isDone ? <Check weight="light" className="size-3" /> : s.num}
                </span>
                <span>{s.title}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Two-Column Grid: Form Sections (Left) & Sticky Summary (Right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: 8 cols */}
        <div className="space-y-5 lg:col-span-8">
          {/* Step 1: Unit Selector */}
          {currentStep === 1 && (
            <UnitSelector
              units={units}
              selectedUnitId={selectedUnit?.id}
              onSelectUnit={(u) => {
                setSelectedUnit(u);
                setSalePrice(u.computedPricePkr || "0.00");
              }}
              floors={floors}
              categories={categories}
            />
          )}

          {/* Step 2: Buyer Form & Documents */}
          {currentStep === 2 && (
            <Panel
              title="Buyer & Nominee Identity"
              hint="Enter primary purchaser and legal nominee contact details"
            >
              <div className="space-y-6">
                <ClientForm
                  client={client}
                  nextOfKin={nextOfKin}
                  onChangeClient={setClient}
                  onChangeNextOfKin={setNextOfKin}
                  showNextOfKin={true}
                  kinCnicRequired
                  onMatched={(match) => {
                    setClientId(match.clientId);
                    setKinId(match.kinId);
                    const nextClient: DocSlotMap = {};
                    const nextKin: DocSlotMap = {};
                    for (const doc of match.documents) {
                      const slot: ExistingDocument = {
                        id: doc.id,
                        mimeType: doc.mimeType,
                        usedExisting: true,
                      };
                      if (doc.ownerType === "CLIENT") nextClient[doc.docType] = slot;
                      else nextKin[doc.docType] = slot;
                    }
                    setClientDocs(nextClient);
                    setKinDocs(nextKin);
                  }}
                />

                <div className="border-t border-line/60 pt-4">
                  <h4 className="mb-3 text-[13px] font-semibold text-ink">
                    Client Documents{" "}
                    <span className="font-normal text-ink-muted">(Optional)</span>
                  </h4>
                  <ClientDocumentFields
                    clientId={clientId}
                    docs={clientDocs}
                    errors={{
                      PHOTO: docErrors.PHOTO,
                      CNIC_FRONT: docErrors.CNIC_FRONT,
                      CNIC_BACK: docErrors.CNIC_BACK,
                    }}
                    onChange={(docType, doc) => {
                      setClientDocs((prev) => ({ ...prev, [docType]: doc }));
                      setDocErrors((prev) => ({ ...prev, [docType]: undefined }));
                    }}
                  />
                </div>

                <div className="border-t border-line/60 pt-4">
                  <h4 className="mb-3 text-[13px] font-semibold text-ink">
                    Nominee Documents{" "}
                    <span className="font-normal text-ink-muted">(Optional)</span>
                  </h4>
                  <KinDocumentFields
                    clientId={clientId}
                    kinId={kinId}
                    docs={kinDocs}
                    errors={{
                      KIN_PHOTO: docErrors.KIN_PHOTO,
                      CNIC_FRONT: docErrors.KIN_CNIC_FRONT,
                      CNIC_BACK: docErrors.KIN_CNIC_BACK,
                    }}
                    onChange={(docType, doc) => {
                      setKinDocs((prev) => ({ ...prev, [docType]: doc }));
                      setDocErrors((prev) => ({
                        ...prev,
                        [docType === "KIN_PHOTO" ? "KIN_PHOTO" : `KIN_${docType}`]:
                          undefined,
                      }));
                    }}
                  />
                </div>
              </div>
            </Panel>
          )}

          {/* Step 3: Pricing & Settlement */}
          {currentStep === 3 && selectedUnit && (
            <Panel
              title="Sale Price & Settlement"
              hint="Configure agreed transaction price and payment instrument"
            >
              <div className="space-y-5">
                <FormSection
                  title="Valuation & Pricing"
                  description="Official asking price and negotiated final settlement amount"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="asking-p" className="mb-1 block text-[12px]">
                        Asking Price
                      </Label>
                      <div className="flex h-9 items-center rounded border border-line bg-subtle px-3 font-semibold text-ink tabular-nums">
                        {formatPkr(askingPrice)}
                      </div>
                    </div>

                    <div>
                      <Label htmlFor="sale-p" className="mb-1 block text-[12px]">
                        Final Sale Price (PKR) <span className="text-bad">*</span>
                      </Label>
                      <MoneyInput
                        id="sale-p"
                        value={salePrice}
                        onChange={(e) => setSalePrice(e.target.value)}
                        className="font-bold tabular-nums"
                      />
                    </div>
                  </div>

                  {pricingSummary.baseRatePerSqftPkr && (
                    <div className="mt-3 grid grid-cols-1 gap-3 rounded-[8px] border border-line bg-subtle/40 px-3.5 py-2.5 text-[12px] sm:grid-cols-3">
                      <div>
                        <span className="block text-[11px] text-ink-muted">
                          Rate / sq ft
                        </span>
                        <span className="font-semibold text-ink tabular-nums">
                          {formatPkr(pricingSummary.baseRatePerSqftPkr)}
                        </span>
                      </div>
                      {pricingSummary.hasDiscount && (
                        <>
                          <div>
                            <span className="block text-[11px] text-ink-muted">
                              Discount ({pricingSummary.discountPercent}%)
                            </span>
                            <span className="font-semibold text-available tabular-nums">
                              - {formatPkr(pricingSummary.discountAmountPkr)}
                            </span>
                          </div>
                          {pricingSummary.discountedRatePerSqftPkr && (
                            <div>
                              <span className="block text-[11px] text-ink-muted">
                                Discounted Rate / sq ft
                              </span>
                              <span className="font-semibold text-primary tabular-nums">
                                {formatPkr(pricingSummary.discountedRatePerSqftPkr)}
                              </span>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {isCustomPrice && (
                    <div className="mt-3 rounded-[8px] border border-amber-200 bg-amber-50 p-3">
                      <span className="block text-[12px] font-semibold text-amber-900">
                        Price Modification Note
                      </span>
                      <p className="mb-2 text-[11px] text-amber-800">
                        The agreed sale price differs from the asking price (
                        {formatPkr(askingPrice)}).
                      </p>
                      <Input
                        value={priceAdjustmentReason}
                        onChange={(e) => setPriceAdjustmentReason(e.target.value)}
                        placeholder="Reason for price negotiation or concession (Required)"
                        className="bg-white"
                      />
                    </div>
                  )}
                </FormSection>

                <FormSection
                  title="Payment Settlement"
                  description="Upfront payment method and instrument verification"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <Label className="mb-1 block text-[12px]">Payment Method</Label>
                      <Select
                        value={paymentMethod}
                        onValueChange={(val) => setPaymentMethod(val as any)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="CASH">Cash</SelectItem>
                          <SelectItem value="CHEQUE">Cheque</SelectItem>
                          <SelectItem value="BANK_TRANSFER">Online Transfer</SelectItem>
                          <SelectItem value="PAY_ORDER">Pay Order</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {(paymentMethod === "CHEQUE" ||
                      paymentMethod === "BANK_TRANSFER" ||
                      paymentMethod === "PAY_ORDER") && (
                      <>
                        <div>
                          <Label className="mb-1 block text-[12px]">
                            Cheque / Instrument No
                          </Label>
                          <Input
                            value={chequeNo}
                            onChange={(e) => setChequeNo(e.target.value)}
                            placeholder="e.g. 7861234"
                          />
                        </div>
                        <div>
                          <Label className="mb-1 block text-[12px]">Bank Name</Label>
                          <Input
                            value={bank}
                            onChange={(e) => setBank(e.target.value)}
                            placeholder="e.g. Allied Bank"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="mt-3">
                    <Label className="mb-1 block text-[12px]">Remarks / Notes</Label>
                    <Input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Walk-in investor, full payment cleared"
                    />
                  </div>

                  <div className="mt-3">
                    <PaymentProofUpload
                      value={proof}
                      onChange={setProof}
                      disabled={isSubmitting}
                    />
                  </div>
                </FormSection>
              </div>
            </Panel>
          )}
        </div>

        {/* Right Column: 4 cols (Sticky Sale Summary) */}
        <div className="lg:col-span-4">
          <div className="space-y-4 lg:sticky lg:top-6">
            <Panel title="Sale Summary" hint="Live overview of transaction state">
              <div className="space-y-4">
                <DefinitionList>
                  <DefinitionRow
                    label="Unit Code"
                    value={
                      selectedUnit ? (
                        <span className="unit-code font-semibold text-primary">
                          {selectedUnit.unitCode}
                        </span>
                      ) : (
                        "—"
                      )
                    }
                  />
                  <DefinitionRow
                    label="Floor & Category"
                    value={
                      selectedUnit
                        ? `${selectedUnit.categoryName} · ${selectedUnit.floorName}`
                        : "—"
                    }
                  />
                  <DefinitionRow
                    label="Gross Area"
                    value={pricingArea ? `${pricingArea} sq ft` : "—"}
                  />
                  <DefinitionRow
                    label="Rate / sq ft"
                    value={
                      pricingSummary.baseRatePerSqftPkr
                        ? formatPkr(pricingSummary.baseRatePerSqftPkr)
                        : "—"
                    }
                  />
                  {pricingSummary.hasDiscount &&
                    pricingSummary.discountedRatePerSqftPkr && (
                      <DefinitionRow
                        label="Discounted Rate / sq ft"
                        value={
                          <span className="font-semibold text-primary tabular-nums">
                            {formatPkr(pricingSummary.discountedRatePerSqftPkr)}
                          </span>
                        }
                      />
                    )}
                  <DefinitionRow
                    label="List Asking Price"
                    value={
                      selectedUnit?.computedPricePkr
                        ? formatPkr(selectedUnit.computedPricePkr)
                        : "—"
                    }
                  />
                  <DefinitionRow
                    label="Agreed Sale Price"
                    value={
                      salePrice ? (
                        <span className="font-semibold text-ink">
                          {formatPkr(salePrice)}
                        </span>
                      ) : (
                        "—"
                      )
                    }
                  />
                  {isCustomPrice && (
                    <DefinitionRow
                      label={concessionDelta > 0 ? "Concession" : "Premium"}
                      value={
                        <span
                          className={
                            concessionDelta > 0
                              ? "font-semibold text-bad"
                              : "font-semibold text-available"
                          }
                        >
                          {concessionDelta > 0 ? "-" : "+"}{" "}
                          {formatPkr(Math.abs(concessionDelta).toString())}
                        </span>
                      }
                    />
                  )}
                  <DefinitionRow label="Buyer Name" value={client.fullName || "—"} />
                  <DefinitionRow label="Nominee Name" value={nextOfKin.name || "—"} />
                  <DefinitionRow
                    label="Status Transition"
                    value={
                      <span className="font-semibold text-sold">AVAILABLE → SOLD</span>
                    }
                  />
                </DefinitionList>

                <div className="border-t border-line/60 pt-4">
                  <div className="flex flex-col gap-2">
                    {currentStep < 3 ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        onClick={() => void handleNextStep()}
                        loading={isAdvancing}
                        disabled={
                          isAdvancing ||
                          (currentStep === 1 && !selectedUnit) ||
                          (currentStep === 2 &&
                            (!client.fullName.trim() ||
                              !client.cnic.trim() ||
                              !nextOfKin.name.trim() ||
                              !nextOfKin.cnic?.trim()))
                        }
                        className="w-full justify-center"
                      >
                        Next Step
                        <ArrowRight weight="light" className="size-4" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        onClick={handleConfirmSale}
                        disabled={isSubmitting}
                        className="w-full justify-center"
                      >
                        <Check weight="light" className="size-4" />
                        {isSubmitting ? "Finalizing Sale..." : "Confirm & Mark Unit SOLD"}
                      </Button>
                    )}

                    {currentStep > 1 && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() => setCurrentStep((prev) => prev - 1)}
                        disabled={isAdvancing || isSubmitting}
                        className="w-full justify-center"
                      >
                        <ArrowLeft weight="light" className="size-4" />
                        Previous Step
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
