/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
"use client";

import * as React from "react";
import { MagnifyingGlass, CheckCircle, UserCheck } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { findClientByCnic } from "../actions";
import type { ClientInput, NextOfKinInput } from "../schema";
import { SegmentedControl } from "@/components/ui/segmented-control";

import type { DocumentType } from "@/db/schema/enums";

export type MatchedClientDocs = {
  id: string;
  ownerType: "CLIENT" | "KIN";
  clientId: string;
  kinId: string | null;
  docType: DocumentType;
  mimeType: string;
  replacedAt: Date | string | null;
};

export type ClientFieldErrors = Partial<
  Record<
    | "fullName"
    | "relationName"
    | "cnic"
    | "phone"
    | "email"
    | "mobile2"
    | "phoneOffice"
    | "phoneRes"
    | "homeAddress"
    | "postalAddress"
    | "name"
    | "kinRelationName"
    | "relation"
    | "kinPhone"
    | "kinCnic",
    string
  >
>;

interface ClientFormProps {
  client: ClientInput;
  nextOfKin?: NextOfKinInput;
  onChangeClient: (client: ClientInput) => void;
  onChangeNextOfKin?: (kin: NextOfKinInput) => void;
  showClient?: boolean;
  showNextOfKin?: boolean;
  kinCnicRequired?: boolean;
  idPrefix?: string;
  errors?: ClientFieldErrors;
  onMatched?: (match: {
    clientId: string;
    kinId: string | null;
    documents: MatchedClientDocs[];
  }) => void;
}

export function formatCnicInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 13);
  if (digits.length <= 5) {
    return digits;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  }
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function ClientForm({
  client,
  nextOfKin,
  onChangeClient,
  onChangeNextOfKin,
  showClient = true,
  showNextOfKin = true,
  kinCnicRequired = false,
  idPrefix = "",
  errors,
  onMatched,
}: ClientFormProps) {
  const [sameAsHome, setSameAsHome] = React.useState(
    Boolean(client.homeAddress && client.homeAddress === client.postalAddress),
  );
  const [isSearching, setIsSearching] = React.useState(false);
  const [foundClient, setFoundClient] = React.useState(false);

  const clientCnicDigits = (client.cnic || "").replace(/\D/g, "").length;
  const kinCnicDigits = (nextOfKin?.cnic || "").replace(/\D/g, "").length;

  async function handleSearchCnic() {
    const cnic = client.cnic.trim();
    if (!cnic) return;
    setIsSearching(true);
    try {
      const result = await findClientByCnic(cnic);
      if (result?.client) {
        setFoundClient(true);
        onChangeClient({
          title:
            ((result.client as any).title as "Mr" | "Mrs" | "Ms") ||
            (result.client.relationPrefix === "W/O" ? "Mrs" : "Mr"),
          fullName: result.client.fullName,
          relationPrefix:
            result.client.relationPrefix === "W/O"
              ? "W/O"
              : result.client.relationPrefix === "D/O"
                ? "D/O"
                : "S/O",
          relationName: result.client.relationName,
          cnic: result.client.cnic,
          phone: result.client.phone,
          phoneOffice: result.client.phoneOffice || "",
          phoneRes: result.client.phoneRes || "",
          mobile2: result.client.mobile2 || "",
          email: result.client.email || "",
          homeAddress: result.client.homeAddress,
          postalAddress: result.client.postalAddress,
        });
        if (result.nextOfKin && onChangeNextOfKin) {
          onChangeNextOfKin({
            name: result.nextOfKin.name,
            relationPrefix:
              result.nextOfKin.relationPrefix === "D/O" ||
              result.nextOfKin.relationPrefix === "W/O"
                ? result.nextOfKin.relationPrefix
                : "S/O",
            relationName: result.nextOfKin.relationName,
            relation: result.nextOfKin.relation,
            cnic: result.nextOfKin.cnic || "",
            phone: result.nextOfKin.phone,
            address: result.nextOfKin.address || "",
          });
        }
        onMatched?.({
          clientId: result.client.id,
          kinId: result.nextOfKin?.id ?? null,
          documents: result.documents ?? [],
        });
      } else {
        setFoundClient(false);
      }
    } catch (err) {
      console.error("Failed to search CNIC:", err);
    } finally {
      setIsSearching(false);
    }
  }

  function handleHomeAddressChange(val: string) {
    onChangeClient({
      ...client,
      homeAddress: val,
      postalAddress: sameAsHome ? val : client.postalAddress,
    });
  }

  function handleSameAsHomeChange(checked: boolean) {
    setSameAsHome(checked);
    if (checked) {
      onChangeClient({
        ...client,
        postalAddress: client.homeAddress,
      });
    }
  }

  const fieldId = (id: string) => `${idPrefix}${id}`;

  return (
    <div className="space-y-6">
      {showClient ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-line pb-2">
            <div>
              <h3 className="text-[14px] font-semibold text-ink">Client Information</h3>
              <p className="text-[12px] text-ink-muted">
                Enter client CNIC to search and autofill existing records.
              </p>
            </div>
            {foundClient && (
              <span className="inline-flex items-center gap-1 rounded bg-[color-mix(in_srgb,var(--available)_10%,transparent)] px-2 py-0.5 text-[11px] font-medium text-available">
                <UserCheck weight="light" className="size-3.5" />
                Existing Client Loaded
              </span>
            )}
          </div>

          {/* CNIC Lookup Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor={fieldId("client-cnic")} className="mb-1 block text-[12px]">
                CNIC <span className="text-bad">*</span>
              </Label>
              <div className="flex gap-2">
                <Input
                  id={fieldId("client-cnic")}
                  aria-invalid={Boolean(errors?.cnic)}
                  value={client.cnic}
                  onChange={(e) => {
                    const formatted = formatCnicInput(e.target.value);
                    onChangeClient({ ...client, cnic: formatted });
                    setFoundClient(false);
                  }}
                  onBlur={() => {
                    if (clientCnicDigits === 13) void handleSearchCnic();
                  }}
                  maxLength={15}
                  placeholder="12345-1234567-1"
                  className="font-sans text-[13px] tabular-nums"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={handleSearchCnic}
                  disabled={isSearching || !client.cnic.trim()}
                >
                  <MagnifyingGlass weight="light" className="size-3.5" />
                  {isSearching ? "..." : "Lookup"}
                </Button>
              </div>
              {client.cnic.trim() ? (
                <p
                  className={
                    clientCnicDigits === 13
                      ? "mt-1 text-[11px] font-medium text-available"
                      : "mt-1 text-[11px] font-medium text-bad"
                  }
                >
                  {clientCnicDigits === 13
                    ? "✓ Valid 13-digit CNIC"
                    : `${clientCnicDigits} of 13 digits entered (format: 12345-1234567-1)`}
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-ink-faint">
                  Format: 12345-1234567-1 (13 digits)
                </p>
              )}
              {errors?.cnic ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.cnic}</p>
              ) : null}
            </div>

            <div>
              <Label className="mb-1 block text-[12px]">
                Title / Salutation <span className="text-bad">*</span>
              </Label>
              <SegmentedControl
                value={client.title || "Mr"}
                onValueChange={(value) => {
                  const titleVal = value as "Mr" | "Mrs" | "Ms";
                  let rel = client.relationPrefix;
                  if (titleVal === "Mr" && rel === "W/O") rel = "S/O";
                  if (titleVal === "Mrs" && rel === "S/O") rel = "W/O";
                  if (titleVal === "Ms" && rel === "S/O") rel = "D/O";
                  onChangeClient({ ...client, title: titleVal, relationPrefix: rel });
                }}
                options={[
                  { value: "Mr", label: "Mr." },
                  { value: "Mrs", label: "Mrs." },
                  { value: "Ms", label: "Ms." },
                ]}
              />
              <p className="mt-1 text-[11px] text-ink-muted">
                Select title to establish gender and pronouns for agreement documents.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor={fieldId("client-name")} className="mb-1 block text-[12px]">
                Full Name <span className="text-bad">*</span>
              </Label>
              <Input
                id={fieldId("client-name")}
                aria-invalid={Boolean(errors?.fullName)}
                value={client.fullName}
                onChange={(e) => onChangeClient({ ...client, fullName: e.target.value })}
                placeholder="e.g. Muhammad Tariq"
              />
              {errors?.fullName ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.fullName}</p>
              ) : null}
            </div>

            <div className="min-w-0">
              <Label className="mb-1 block text-[12px]">
                Relation <span className="text-bad">*</span>
              </Label>
              <div className="flex items-center gap-2">
                <SegmentedControl
                  className="shrink-0"
                  value={client.relationPrefix}
                  onValueChange={(value) =>
                    onChangeClient({ ...client, relationPrefix: value })
                  }
                  options={[
                    { value: "S/O", label: "S/O" },
                    { value: "D/O", label: "D/O" },
                    { value: "W/O", label: "W/O" },
                  ]}
                />
                <Input
                  id={fieldId("client-relation-name")}
                  aria-invalid={Boolean(errors?.relationName)}
                  className="min-w-0 flex-1"
                  value={client.relationName}
                  onChange={(e) =>
                    onChangeClient({ ...client, relationName: e.target.value })
                  }
                  placeholder="Father / husband name"
                />
              </div>
              {errors?.relationName ? (
                <p className="mt-1 text-[11px] font-medium text-bad">
                  {errors.relationName}
                </p>
              ) : null}
            </div>
          </div>

          {/* Phone & Email Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor={fieldId("client-phone")} className="mb-1 block text-[12px]">
                Mobile <span className="text-bad">*</span>
              </Label>
              <Input
                id={fieldId("client-phone")}
                aria-invalid={Boolean(errors?.phone)}
                value={client.phone}
                onChange={(e) => onChangeClient({ ...client, phone: e.target.value })}
                placeholder="0300-1234567"
                className="tabular-nums"
              />
              {errors?.phone ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.phone}</p>
              ) : null}
            </div>

            <div>
              <Label htmlFor={fieldId("client-email")} className="mb-1 block text-[12px]">
                Email Address (Optional)
              </Label>
              <Input
                id={fieldId("client-email")}
                type="email"
                aria-invalid={Boolean(errors?.email)}
                value={client.email || ""}
                onChange={(e) => onChangeClient({ ...client, email: e.target.value })}
                placeholder="client@example.com"
              />
              {errors?.email ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.email}</p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label
                htmlFor={fieldId("client-phone-office")}
                className="mb-1 block text-[12px]"
              >
                Phone Off. (Optional)
              </Label>
              <Input
                id={fieldId("client-phone-office")}
                aria-invalid={Boolean(errors?.phoneOffice)}
                value={client.phoneOffice || ""}
                onChange={(e) =>
                  onChangeClient({ ...client, phoneOffice: e.target.value })
                }
                placeholder="042-1234567"
                className="tabular-nums"
              />
              {errors?.phoneOffice ? (
                <p className="mt-1 text-[11px] font-medium text-bad">
                  {errors.phoneOffice}
                </p>
              ) : null}
            </div>
            <div>
              <Label
                htmlFor={fieldId("client-phone-res")}
                className="mb-1 block text-[12px]"
              >
                Phone Res. (Optional)
              </Label>
              <Input
                id={fieldId("client-phone-res")}
                aria-invalid={Boolean(errors?.phoneRes)}
                value={client.phoneRes || ""}
                onChange={(e) => onChangeClient({ ...client, phoneRes: e.target.value })}
                placeholder="042-7654321"
                className="tabular-nums"
              />
              {errors?.phoneRes ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.phoneRes}</p>
              ) : null}
            </div>
            <div>
              <Label
                htmlFor={fieldId("client-mobile-2")}
                className="mb-1 block text-[12px]"
              >
                Mobile 2 (Optional)
              </Label>
              <Input
                id={fieldId("client-mobile-2")}
                aria-invalid={Boolean(errors?.mobile2)}
                value={client.mobile2 || ""}
                onChange={(e) => onChangeClient({ ...client, mobile2: e.target.value })}
                placeholder="0301-1234567"
                className="tabular-nums"
              />
              {errors?.mobile2 ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.mobile2}</p>
              ) : null}
            </div>
          </div>

          {/* Address Fields */}
          <div className="grid grid-cols-1 gap-4">
            <div>
              <Label
                htmlFor={fieldId("client-home-address")}
                className="mb-1 block text-[12px]"
              >
                Home Address <span className="text-bad">*</span>
              </Label>
              <Input
                id={fieldId("client-home-address")}
                aria-invalid={Boolean(errors?.homeAddress)}
                value={client.homeAddress}
                onChange={(e) => handleHomeAddressChange(e.target.value)}
                placeholder="House/Street, Sector/Block, City"
              />
              {errors?.homeAddress ? (
                <p className="mt-1 text-[11px] font-medium text-bad">
                  {errors.homeAddress}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor={fieldId("client-postal-address")} className="text-[12px]">
                  Postal / Correspondence Address <span className="text-bad">*</span>
                </Label>
                <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-ink-muted">
                  <Checkbox
                    checked={sameAsHome}
                    onCheckedChange={(c) => handleSameAsHomeChange(Boolean(c))}
                  />
                  Same as home address
                </label>
              </div>
              <Input
                id={fieldId("client-postal-address")}
                aria-invalid={Boolean(errors?.postalAddress)}
                value={client.postalAddress}
                onChange={(e) => {
                  setSameAsHome(false);
                  onChangeClient({ ...client, postalAddress: e.target.value });
                }}
                placeholder="Mailing address for notices and receipts"
                disabled={sameAsHome}
              />
              {errors?.postalAddress ? (
                <p className="mt-1 text-[11px] font-medium text-bad">
                  {errors.postalAddress}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Next of Kin Section */}
      {showNextOfKin && nextOfKin && onChangeNextOfKin && (
        <div className="space-y-4 pt-2">
          <div className="border-b border-line pb-2">
            <h3 className="text-[14px] font-semibold text-ink">Next of Kin / Nominee</h3>
            <p className="text-[12px] text-ink-muted">
              Emergency contact and legal nominee for the property.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor={fieldId("kin-name")} className="mb-1 block text-[12px]">
                Nominee Name <span className="text-bad">*</span>
              </Label>
              <Input
                id={fieldId("kin-name")}
                aria-invalid={Boolean(errors?.name)}
                value={nextOfKin.name}
                onChange={(e) =>
                  onChangeNextOfKin({ ...nextOfKin, name: e.target.value })
                }
                placeholder="e.g. Ayesha Tariq"
              />
              {errors?.name ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.name}</p>
              ) : null}
            </div>

            <div className="min-w-0">
              <Label className="mb-1 block text-[12px]">
                Relation <span className="text-bad">*</span>
              </Label>
              <div className="flex items-center gap-2">
                <SegmentedControl
                  className="shrink-0"
                  value={nextOfKin.relationPrefix}
                  onValueChange={(value) =>
                    onChangeNextOfKin({ ...nextOfKin, relationPrefix: value })
                  }
                  options={[
                    { value: "S/O", label: "S/O" },
                    { value: "D/O", label: "D/O" },
                    { value: "W/O", label: "W/O" },
                  ]}
                />
                <Input
                  id={fieldId("kin-relation-name")}
                  aria-invalid={Boolean(errors?.kinRelationName)}
                  className="min-w-0 flex-1"
                  value={nextOfKin.relationName}
                  onChange={(e) =>
                    onChangeNextOfKin({ ...nextOfKin, relationName: e.target.value })
                  }
                  placeholder="Father / husband name"
                />
              </div>
              {errors?.kinRelationName ? (
                <p className="mt-1 text-[11px] font-medium text-bad">
                  {errors.kinRelationName}
                </p>
              ) : null}
            </div>

            <div>
              <Label htmlFor={fieldId("kin-relation")} className="mb-1 block text-[12px]">
                Relationship to the buyer <span className="text-bad">*</span>
              </Label>
              <Input
                id={fieldId("kin-relation")}
                aria-invalid={Boolean(errors?.relation)}
                value={nextOfKin.relation}
                onChange={(e) =>
                  onChangeNextOfKin({ ...nextOfKin, relation: e.target.value })
                }
                placeholder="e.g. Spouse / Son / Brother"
              />
              {errors?.relation ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.relation}</p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor={fieldId("kin-phone")} className="mb-1 block text-[12px]">
                Nominee Phone <span className="text-bad">*</span>
              </Label>
              <Input
                id={fieldId("kin-phone")}
                aria-invalid={Boolean(errors?.kinPhone)}
                value={nextOfKin.phone}
                onChange={(e) =>
                  onChangeNextOfKin({ ...nextOfKin, phone: e.target.value })
                }
                placeholder="0300-7654321"
                className="tabular-nums"
              />
              {errors?.kinPhone ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.kinPhone}</p>
              ) : null}
            </div>

            <div>
              <Label htmlFor={fieldId("kin-cnic")} className="mb-1 block text-[12px]">
                Nominee CNIC{" "}
                {kinCnicRequired ? <span className="text-bad">*</span> : "(Optional)"}
              </Label>
              <Input
                id={fieldId("kin-cnic")}
                aria-invalid={Boolean(errors?.kinCnic)}
                value={nextOfKin.cnic || ""}
                onChange={(e) => {
                  const formatted = formatCnicInput(e.target.value);
                  onChangeNextOfKin({ ...nextOfKin, cnic: formatted });
                }}
                maxLength={15}
                placeholder="12345-1234567-2"
                className="font-sans text-[13px] tabular-nums"
              />
              {nextOfKin.cnic?.trim() ? (
                <p
                  className={
                    kinCnicDigits === 13
                      ? "mt-1 text-[11px] font-medium text-available"
                      : "mt-1 text-[11px] font-medium text-bad"
                  }
                >
                  {kinCnicDigits === 13
                    ? "✓ Valid 13-digit CNIC"
                    : `${kinCnicDigits} of 13 digits entered (format: 12345-1234567-1)`}
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-ink-faint">
                  Format: 12345-1234567-1 (13 digits{kinCnicRequired ? "" : ", optional"})
                </p>
              )}
              {errors?.kinCnic ? (
                <p className="mt-1 text-[11px] font-medium text-bad">{errors.kinCnic}</p>
              ) : null}
            </div>
          </div>

          <div>
            <Label htmlFor="kin-address" className="mb-1 block text-[12px]">
              Nominee Address (Optional)
            </Label>
            <Input
              id="kin-address"
              value={nextOfKin.address || ""}
              onChange={(e) =>
                onChangeNextOfKin({ ...nextOfKin, address: e.target.value })
              }
              placeholder="Address if different from client"
            />
          </div>
        </div>
      )}
    </div>
  );
}
