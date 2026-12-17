"use client";

import { finalizeUploads, prepareUploads } from "./actions";
import type { ExistingDocument } from "./components/document-upload";
import type { CapturedBiometricPayload } from "@/features/biometrics/components/fingerprint-capture-dialog";
import { enrollClientBiometric } from "@/features/biometrics/actions";
import type { ClientInput, NextOfKinInput } from "@/features/sales/schema";
import type { DocumentType } from "@/db/schema/enums";

export type PendingUpload = {
  ownerType: "CLIENT" | "KIN";
  docType: DocumentType;
  file: File;
  thumbFile?: File;
  biometric?: CapturedBiometricPayload;
};

export function collectPending(docs: {
  client: Partial<Record<DocumentType, ExistingDocument | null>>;
  kin: Partial<Record<DocumentType, ExistingDocument | null>>;
}): PendingUpload[] {
  const pending: PendingUpload[] = [];
  for (const [docType, slot] of Object.entries(docs.client) as [
    DocumentType,
    ExistingDocument | null,
  ][]) {
    if (slot?.pendingFile) {
      pending.push({
        ownerType: "CLIENT",
        docType,
        file: slot.pendingFile,
        thumbFile: slot.pendingThumb,
        biometric: slot.pendingBiometric,
      });
    }
  }
  for (const [docType, slot] of Object.entries(docs.kin) as [
    DocumentType,
    ExistingDocument | null,
  ][]) {
    if (slot?.pendingFile) {
      pending.push({
        ownerType: "KIN",
        docType,
        file: slot.pendingFile,
        thumbFile: slot.pendingThumb,
        biometric: slot.pendingBiometric,
      });
    }
  }
  return pending;
}

export function isDocReady(doc?: ExistingDocument | null) {
  return Boolean(doc?.pendingFile || (doc?.id && !doc.id.startsWith("pending:")));
}

export async function flushPendingUploads(opts: {
  pending: PendingUpload[];
  client?: ClientInput;
  nextOfKin?: NextOfKinInput;
  clientId?: string | null;
  kinId?: string | null;
}) {
  if (opts.pending.length === 0) {
    return {
      clientId: opts.clientId ?? null,
      kinId: opts.kinId ?? null,
      documents: [] as {
        id: string;
        ownerType: "CLIENT" | "KIN";
        docType: DocumentType;
        mimeType: string;
      }[],
    };
  }

  const prepared = await prepareUploads({
    client: opts.client,
    nextOfKin: opts.nextOfKin,
    clientId: opts.clientId ?? undefined,
    kinId: opts.kinId ?? undefined,
    docs: opts.pending.map((item) => ({
      ownerType: item.ownerType,
      docType: item.docType,
      mimeType: item.file.type || "image/jpeg",
      fileExt: (item.file.name.split(".").pop() || "jpg").slice(0, 8),
      sizeBytes: item.file.size,
      hasThumbnail: Boolean(item.thumbFile),
    })),
  });

  if (!prepared.ok) {
    throw new Error(prepared.error || "Could not prepare document uploads.");
  }

  await Promise.all(
    prepared.uploads.map(async (signed) => {
      const item = opts.pending.find(
        (p) => p.ownerType === signed.ownerType && p.docType === signed.docType,
      );
      if (!item) return;
      const put = await fetch(signed.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": signed.mimeType },
        body: item.file,
      });
      if (!put.ok) throw new Error("Upload failed. Try again.");
      if (signed.thumbnail && item.thumbFile) {
        const thumbPut = await fetch(signed.thumbnail.signedUrl, {
          method: "PUT",
          headers: { "Content-Type": "image/jpeg" },
          body: item.thumbFile,
        });
        if (!thumbPut.ok) throw new Error("Thumbnail upload failed. Try again.");
      }
    }),
  );

  const saved = await finalizeUploads({
    clientId: prepared.clientId,
    kinId: prepared.kinId ?? undefined,
    docs: prepared.uploads.map((signed) => {
      const item = opts.pending.find(
        (p) => p.ownerType === signed.ownerType && p.docType === signed.docType,
      );
      return {
        ownerType: signed.ownerType,
        docType: signed.docType,
        storagePath: signed.path,
        mimeType: signed.mimeType,
        sizeBytes: item?.file.size ?? 1,
        thumbnailPath: signed.thumbnail?.path,
      };
    }),
  });

  if (!saved.ok) {
    throw new Error(saved.error || "Could not finalize document uploads.");
  }

  for (const item of opts.pending) {
    if (!item.biometric) continue;
    const docRow = saved.documents.find(
      (d) => d.ownerType === item.ownerType && d.docType === item.docType,
    );
    await enrollClientBiometric({
      ownerType: item.ownerType,
      clientId: saved.clientId,
      kinId: item.ownerType === "KIN" ? saved.kinId : null,
      fingerPosition: item.biometric.fingerPosition,
      templateFormat: "ISO_19794_2",
      templateBase64: item.biometric.templateBase64,
      qualityScore: item.biometric.qualityScore,
      nfiq: item.biometric.nfiq,
      imageWidth: item.biometric.imageWidth,
      imageHeight: item.biometric.imageHeight,
      deviceSerial: item.biometric.deviceSerial,
      documentId: docRow?.id ?? null,
    });
  }

  return saved;
}
