import { ValidationError } from "@/lib/errors";
import { isValidPaymentProofPath } from "./storage-paths";

export function resolveOptionalPaymentProof(
  proofPath?: string | null,
  proofMimeType?: string | null,
): {
  proofPath: string | null;
  proofMimeType: string | null;
  proofUploadedAt: Date | null;
} {
  const cleanPath = proofPath?.trim() || null;
  if (!cleanPath) {
    return { proofPath: null, proofMimeType: null, proofUploadedAt: null };
  }
  if (!isValidPaymentProofPath(cleanPath)) {
    throw new ValidationError("Invalid payment proof path");
  }
  return {
    proofPath: cleanPath,
    proofMimeType: proofMimeType?.trim() || null,
    proofUploadedAt: new Date(),
  };
}
