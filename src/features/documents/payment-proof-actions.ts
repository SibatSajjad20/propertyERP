"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  commissionPayments,
  payments,
  reservationPayments,
  sales,
} from "@/db/schema/sales";
import { unitTransfers } from "@/db/schema/transfers";
import { requireSession } from "@/lib/auth";
import { errorMessage, ValidationError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { getSupabaseServer, isStorageConfigured } from "@/lib/supabase-server";
import {
  CLIENT_DOCUMENTS_BUCKET,
  MAX_DOCUMENT_BYTES,
  SIGNED_READ_SECONDS,
} from "./constants";
import { isValidPaymentProofPath } from "./storage-paths";

const ALLOWED_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

const createProofUploadSchema = z.object({
  mimeType: z.enum(ALLOWED_MIMES, {
    message: "Proof must be a JPG, PNG, WebP image or PDF",
  }),
  fileExt: z.string().trim().min(1).max(10).optional(),
  sizeBytes: z
    .number()
    .int()
    .positive("File cannot be empty")
    .max(MAX_DOCUMENT_BYTES, "Proof file must be 5 MB or smaller"),
});

function extFromMime(mime: (typeof ALLOWED_MIMES)[number], fallback?: string) {
  const cleaned = (fallback ?? "").replace(/^\./, "").toLowerCase();
  if (cleaned === "jpeg") return "jpg";
  if (["jpg", "png", "webp", "pdf"].includes(cleaned)) return cleaned;
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "pdf";
}

export async function createPaymentProofUploadUrl(input: unknown) {
  try {
    const session = await requireSession();
    assertCan(session.user.role, "payments.create");

    if (!isStorageConfigured()) {
      throw new ValidationError(
        "Document storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
      );
    }

    const parsed = createProofUploadSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid payment proof file",
      );
    }

    const ext = extFromMime(parsed.data.mimeType, parsed.data.fileExt);
    const storagePath = `payment-proofs/${randomUUID()}.${ext}`;

    const supabase = getSupabaseServer();
    const { data, error } = await supabase.storage
      .from(CLIENT_DOCUMENTS_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      throw new ValidationError(error?.message ?? "Could not prepare proof upload");
    }

    return {
      ok: true as const,
      storagePath,
      signedUrl: data.signedUrl,
      mimeType: parsed.data.mimeType,
    };
  } catch (err) {
    return {
      ok: false as const,
      error: errorMessage(err),
    };
  }
}

export async function getPaymentProofSignedUrl(storagePath: string) {
  try {
    const session = await requireSession();
    assertCan(session.user.role, "payments.read");

    if (!isValidPaymentProofPath(storagePath)) {
      throw new ValidationError("Invalid payment proof path");
    }

    const bound =
      (
        await db
          .select({ id: payments.id })
          .from(payments)
          .where(eq(payments.proofPath, storagePath))
          .limit(1)
      )[0] ||
      (
        await db
          .select({ id: reservationPayments.id })
          .from(reservationPayments)
          .where(eq(reservationPayments.proofPath, storagePath))
          .limit(1)
      )[0] ||
      (
        await db
          .select({ id: sales.id })
          .from(sales)
          .where(eq(sales.proofPath, storagePath))
          .limit(1)
      )[0] ||
      (
        await db
          .select({ id: commissionPayments.id })
          .from(commissionPayments)
          .where(eq(commissionPayments.proofPath, storagePath))
          .limit(1)
      )[0] ||
      (
        await db
          .select({ id: unitTransfers.id })
          .from(unitTransfers)
          .where(eq(unitTransfers.feeProofPath, storagePath))
          .limit(1)
      )[0];

    if (!bound) {
      throw new ValidationError("Payment proof is not linked to a recorded payment.");
    }

    if (!isStorageConfigured()) {
      throw new ValidationError("Document storage is not configured");
    }

    const supabase = getSupabaseServer();
    const { data, error } = await supabase.storage
      .from(CLIENT_DOCUMENTS_BUCKET)
      .createSignedUrl(storagePath, SIGNED_READ_SECONDS);

    if (error || !data?.signedUrl) {
      throw new ValidationError(error?.message ?? "Could not load payment proof");
    }

    return { ok: true as const, url: data.signedUrl };
  } catch (err) {
    return {
      ok: false as const,
      error: errorMessage(err),
    };
  }
}
