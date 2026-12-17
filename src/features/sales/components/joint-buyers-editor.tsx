"use client";

import * as React from "react";
import { Plus, Trash } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  ClientDocumentFields,
  KinDocumentFields,
  type DocSlotMap,
} from "@/features/documents/components/document-fields";
import type { ExistingDocument } from "@/features/documents/components/document-upload";
import type { DocumentType } from "@/db/schema/enums";
import { MAX_JOINT_BUYERS } from "../schema";
import { emptyBuyerDraft, type BuyerDraft } from "../buyer-draft";
import { ClientForm, type ClientFieldErrors } from "./client-form";
import { fieldErrorsForPrefix } from "../buyer-validation";
import type { StepIssue } from "../buyer-validation";
import { cn } from "@/lib/cn";

export function JointBuyersEditor({
  extraBuyers,
  onChange,
  mode,
  errors,
  issues,
  focusIndex,
  onDocErrorClear,
}: {
  extraBuyers: BuyerDraft[];
  onChange: (next: BuyerDraft[]) => void;
  mode: "client" | "kin" | "all";
  errors?: Partial<Record<string, string>>;
  issues?: StepIssue[];
  focusIndex?: number | null;
  onDocErrorClear?: (key: string) => void;
}) {
  const [activeIndex, setActiveIndex] = React.useState(
    focusIndex != null && focusIndex >= 0 ? focusIndex : 0,
  );
  const [seenFocus, setSeenFocus] = React.useState(focusIndex);
  if (focusIndex != null && focusIndex >= 0 && focusIndex !== seenFocus) {
    setSeenFocus(focusIndex);
    setActiveIndex(focusIndex);
  }
  const isJoint = extraBuyers.length > 0;
  const safeIndex = Math.min(activeIndex, Math.max(0, extraBuyers.length - 1));
  const active = extraBuyers[safeIndex];

  function setJoint(enabled: boolean) {
    if (enabled && extraBuyers.length === 0) {
      onChange([emptyBuyerDraft()]);
      setActiveIndex(0);
      return;
    }
    if (!enabled) onChange([]);
  }

  function addBuyer() {
    if (extraBuyers.length >= MAX_JOINT_BUYERS - 1) return;
    onChange([...extraBuyers, emptyBuyerDraft()]);
    setActiveIndex(extraBuyers.length);
  }

  function removeBuyer(index: number) {
    const next = extraBuyers.filter((_, i) => i !== index);
    onChange(next);
    setActiveIndex(Math.max(0, index - 1));
  }

  function patchBuyer(index: number, patch: Partial<BuyerDraft>) {
    onChange(extraBuyers.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  }

  const activeFieldErrors: ClientFieldErrors | undefined = issues
    ? fieldErrorsForPrefix(issues, `joint_${safeIndex}_`)
    : undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-[10px] border border-line bg-subtle/40 px-4 py-3">
        <div>
          <Label htmlFor="joint-booking" className="text-[13px] font-medium text-ink">
            Joint booking
          </Label>
          <p className="mt-0.5 text-[12px] text-ink-muted">
            Add co-buyers (typically 2, maximum {MAX_JOINT_BUYERS}). Each person keeps a
            separate profile, nominee, and documents.
          </p>
        </div>
        <Switch
          id="joint-booking"
          checked={isJoint}
          onCheckedChange={setJoint}
          aria-label="Enable joint booking"
        />
      </div>

      {isJoint && active ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {extraBuyers.map((buyer, index) => (
              <button
                key={`co-buyer-${index}`}
                type="button"
                onClick={() => setActiveIndex(index)}
                className={cn(
                  "h-9 rounded-[8px] px-3.5 text-[13px] font-medium",
                  index === safeIndex
                    ? "bg-primary text-white"
                    : "text-ink-secondary border border-line bg-surface hover:bg-primary-soft",
                )}
              >
                Co-buyer {index + 2}
                {buyer.client.fullName ? ` · ${buyer.client.fullName}` : ""}
              </button>
            ))}
            {extraBuyers.length < MAX_JOINT_BUYERS - 1 ? (
              <Button type="button" variant="secondary" size="sm" onClick={addBuyer}>
                <Plus weight="light" className="size-4" />
                Add co-buyer
              </Button>
            ) : null}
          </div>

          <Panel
            title={
              mode === "kin"
                ? `Co-buyer ${safeIndex + 2} nominee`
                : `Co-buyer ${safeIndex + 2} identity`
            }
            hint="Separate client record; this unit will be marked as jointly owned"
            actions={
              extraBuyers.length > 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => removeBuyer(safeIndex)}
                >
                  <Trash weight="light" className="size-4" />
                  Remove
                </Button>
              ) : null
            }
          >
            {mode === "kin" ? (
              <div className="space-y-6">
                <ClientForm
                  client={active.client}
                  nextOfKin={active.nextOfKin}
                  onChangeClient={(client) => patchBuyer(safeIndex, { client })}
                  onChangeNextOfKin={(nextOfKin) => patchBuyer(safeIndex, { nextOfKin })}
                  showClient={false}
                  showNextOfKin
                  kinCnicRequired
                  idPrefix={`co${safeIndex}-`}
                  errors={activeFieldErrors}
                />
                <KinDocumentFields
                  clientId={active.clientId}
                  kinId={active.kinId}
                  docs={active.kinDocs}
                  errors={{
                    KIN_PHOTO: errors?.[`joint_${safeIndex}_KIN_PHOTO`],
                    CNIC_FRONT: errors?.[`joint_${safeIndex}_KIN_CNIC_FRONT`],
                    CNIC_BACK: errors?.[`joint_${safeIndex}_KIN_CNIC_BACK`],
                  }}
                  onChange={(docType: DocumentType, doc) => {
                    patchBuyer(safeIndex, {
                      kinDocs: { ...active.kinDocs, [docType]: doc },
                    });
                    const errorKey =
                      docType === "KIN_PHOTO"
                        ? `joint_${safeIndex}_KIN_PHOTO`
                        : `joint_${safeIndex}_KIN_${docType}`;
                    onDocErrorClear?.(errorKey);
                  }}
                />
              </div>
            ) : (
              <div className="space-y-6">
                <ClientForm
                  client={active.client}
                  nextOfKin={active.nextOfKin}
                  onChangeClient={(client) => patchBuyer(safeIndex, { client })}
                  onChangeNextOfKin={(nextOfKin) => patchBuyer(safeIndex, { nextOfKin })}
                  showNextOfKin={mode === "all"}
                  kinCnicRequired={mode === "all"}
                  idPrefix={`co${safeIndex}-`}
                  errors={activeFieldErrors}
                  onMatched={(match) => {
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
                    patchBuyer(safeIndex, {
                      clientId: match.clientId,
                      kinId: match.kinId,
                      clientDocs: nextClient,
                      kinDocs: nextKin,
                    });
                  }}
                />
                <ClientDocumentFields
                  clientId={active.clientId}
                  docs={active.clientDocs}
                  errors={{
                    PHOTO: errors?.[`joint_${safeIndex}_PHOTO`],
                    CNIC_FRONT: errors?.[`joint_${safeIndex}_CNIC_FRONT`],
                    CNIC_BACK: errors?.[`joint_${safeIndex}_CNIC_BACK`],
                  }}
                  onChange={(docType, doc) => {
                    patchBuyer(safeIndex, {
                      clientDocs: { ...active.clientDocs, [docType]: doc },
                    });
                    onDocErrorClear?.(`joint_${safeIndex}_${docType}`);
                  }}
                />
                {mode === "all" ? (
                  <>
                    <KinDocumentFields
                      clientId={active.clientId}
                      kinId={active.kinId}
                      docs={active.kinDocs}
                      errors={{
                        KIN_PHOTO: errors?.[`joint_${safeIndex}_KIN_PHOTO`],
                        CNIC_FRONT: errors?.[`joint_${safeIndex}_KIN_CNIC_FRONT`],
                        CNIC_BACK: errors?.[`joint_${safeIndex}_KIN_CNIC_BACK`],
                      }}
                      onChange={(docType: DocumentType, doc) => {
                        patchBuyer(safeIndex, {
                          kinDocs: { ...active.kinDocs, [docType]: doc },
                        });
                      }}
                    />
                  </>
                ) : null}
              </div>
            )}
          </Panel>
        </>
      ) : null}
    </div>
  );
}
