"use client";

import {
  completeSignedAgreementUpload,
  createAgreement,
  createSignedAgreementUploadUrl,
} from "./actions";

export const SIGNED_AGREEMENT_MAX_BYTES = 5 * 1024 * 1024;
export const SIGNED_AGREEMENT_ALLOWED_MIMES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const SIGNED_AGREEMENT_ACCEPT = SIGNED_AGREEMENT_ALLOWED_MIMES.join(",");

export function validateSignedAgreementFile(file: File): string | null {
  if (file.size <= 0) {
    return "Selected file is empty.";
  }
  if (file.size > SIGNED_AGREEMENT_MAX_BYTES) {
    return "Signed agreement file must be under 5 MB.";
  }
  if (
    !SIGNED_AGREEMENT_ALLOWED_MIMES.includes(
      file.type as (typeof SIGNED_AGREEMENT_ALLOWED_MIMES)[number],
    )
  ) {
    return "Only PDF, JPG, PNG, or WEBP files are supported.";
  }
  return null;
}

export type SignedAgreementUploadTarget =
  | { kind: "AGREEMENT"; agreementId: string }
  | { kind: "BOOKING"; bookingId: string }
  | { kind: "SALE"; saleId: string };

export async function uploadSignedAgreementFile(
  target: SignedAgreementUploadTarget,
  file: File,
): Promise<{ agreementId: string }> {
  const validationError = validateSignedAgreementFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  let agreementId: string;
  if (target.kind === "AGREEMENT") {
    agreementId = target.agreementId;
  } else if (target.kind === "BOOKING") {
    const created = await createAgreement({ bookingId: target.bookingId });
    agreementId = created.id;
  } else {
    const created = await createAgreement({ saleId: target.saleId });
    agreementId = created.id;
  }

  const uploadMeta = await createSignedAgreementUploadUrl({
    agreementId,
    mimeType: file.type,
    fileName: file.name,
    sizeBytes: file.size,
  });

  const putRes = await fetch(uploadMeta.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });

  if (!putRes.ok) {
    throw new Error("Failed to upload signed agreement to storage.");
  }

  await completeSignedAgreementUpload({
    agreementId,
    storagePath: uploadMeta.storagePath,
    mimeType: file.type,
    fileName: file.name,
  });

  return { agreementId };
}
