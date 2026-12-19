"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { agreements, bookings, sales } from "@/db/schema/sales";
import { CLIENT_DOCUMENTS_BUCKET } from "@/features/documents/constants";
import { isValidAgreementPath } from "@/features/documents/storage-paths";
import { allocateAgreementNumber } from "@/features/sales/document-numbers";
import { requireSession } from "@/lib/auth";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { getSupabaseServer, isStorageConfigured } from "@/lib/supabase-server";
import {
  completeSignedAgreementUploadSchema,
  createAgreementSchema,
  createSignedAgreementUploadUrlSchema,
  updateAgreementSchema,
} from "./schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function nextAgreementNumber(tx: Tx): Promise<string> {
  return allocateAgreementNumber(tx, new Date());
}

export async function createAgreement(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "agreements.manage");

  const parsed = createAgreementSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid agreement data",
    );
  }
  const data = parsed.data;

  const created = await db.transaction(async (tx) => {
    let unitId: string;
    let clientId: string;
    const bookingId = data.bookingId || null;
    const saleId = data.saleId || null;

    if (bookingId) {
      const [bk] = await tx
        .select({
          unitId: bookings.unitId,
          clientId: bookings.clientId,
          status: bookings.status,
        })
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1);
      if (!bk) throw new NotFoundError("Linked booking not found");
      if (bk.status === "PENDING_DISCOUNT") {
        throw new ValidationError(
          "Agreements cannot be created until the discount is approved.",
        );
      }
      unitId = bk.unitId;
      clientId = bk.clientId;
    } else if (saleId) {
      const [sl] = await tx
        .select({ unitId: sales.unitId, clientId: sales.clientId })
        .from(sales)
        .where(eq(sales.id, saleId))
        .limit(1);
      if (!sl) throw new NotFoundError("Linked sale not found");
      unitId = sl.unitId;
      clientId = sl.clientId;
    } else {
      throw new ValidationError("Select a booking or sale record");
    }

    const agreementNo = await nextAgreementNumber(tx);
    const agreementDate = data.agreementDate ? new Date(data.agreementDate) : new Date();

    const [row] = await tx
      .insert(agreements)
      .values({
        agreementNo,
        bookingId,
        saleId,
        unitId,
        clientId,
        sellerName: data.sellerName,
        agreementDate,
        anticipatedCompletionDate: data.anticipatedCompletionDate,
        buyerNationality: data.buyerNationality,
        nomineeNationality: data.nomineeNationality,
        witness1Name: data.witness1Name?.trim() || null,
        witness2Name: data.witness2Name?.trim() || null,
        notes: data.notes?.trim() || null,
        status: "GENERATED",
        createdBy: session.user.id,
      })
      .returning();

    if (!row) throw new ValidationError("Failed to create agreement");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "agreement",
      entityId: row.id,
      action: "AGREEMENT_CREATE",
      before: null,
      after: {
        agreementNo: row.agreementNo,
        bookingId,
        saleId,
        unitId,
        clientId,
      },
    });

    return row;
  });

  revalidatePath("/agreements");
  revalidatePath(`/agreements/${created.id}`);
  revalidatePath(`/clients/${created.clientId}`);
  return {
    id: created.id,
    agreementNo: created.agreementNo,
  };
}

export async function updateAgreement(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "agreements.manage");

  const parsed = updateAgreementSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid agreement data",
    );
  }
  const data = parsed.data;

  const updated = await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(agreements)
      .where(eq(agreements.id, data.id))
      .for("update");

    if (!current) throw new NotFoundError("Agreement not found");
    if (current.status === "SIGNED_UPLOADED") {
      throw new ValidationError(
        "Cannot modify an agreement after the signed copy has been uploaded.",
      );
    }

    const [row] = await tx
      .update(agreements)
      .set({
        sellerName: data.sellerName,
        agreementDate: new Date(data.agreementDate),
        anticipatedCompletionDate: data.anticipatedCompletionDate,
        buyerNationality: data.buyerNationality,
        nomineeNationality: data.nomineeNationality,
        witness1Name: data.witness1Name?.trim() || null,
        witness2Name: data.witness2Name?.trim() || null,
        notes: data.notes?.trim() || null,
        updatedAt: new Date(),
      })
      .where(eq(agreements.id, data.id))
      .returning();

    if (!row) throw new NotFoundError("Agreement not found");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "agreement",
      entityId: row.id,
      action: "UPDATE",
      before: {
        sellerName: current.sellerName,
        agreementDate: current.agreementDate,
        anticipatedCompletionDate: current.anticipatedCompletionDate,
        buyerNationality: current.buyerNationality,
        nomineeNationality: current.nomineeNationality,
        witness1Name: current.witness1Name,
        witness2Name: current.witness2Name,
        notes: current.notes,
      },
      after: {
        sellerName: row.sellerName,
        agreementDate: row.agreementDate,
        anticipatedCompletionDate: row.anticipatedCompletionDate,
        buyerNationality: row.buyerNationality,
        nomineeNationality: row.nomineeNationality,
        witness1Name: row.witness1Name,
        witness2Name: row.witness2Name,
        notes: row.notes,
      },
    });

    return row;
  });

  revalidatePath("/agreements");
  revalidatePath(`/agreements/${data.id}`);
  return { success: true, id: updated.id };
}

function extForAgreementMime(mime: string): string {
  switch (mime) {
    case "application/pdf":
      return "pdf";
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      throw new ValidationError("Unsupported file format");
  }
}

export async function createSignedAgreementUploadUrl(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "agreements.manage");

  const parsed = createSignedAgreementUploadUrlSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid upload request",
    );
  }

  if (!isStorageConfigured()) {
    throw new ValidationError("File storage is not configured.");
  }

  const ext = extForAgreementMime(parsed.data.mimeType);
  const storagePath = `agreements/${parsed.data.agreementId}/${randomUUID()}.${ext}`;
  const supabase = getSupabaseServer();

  const { data, error } = await supabase.storage
    .from(CLIENT_DOCUMENTS_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data) {
    throw new ValidationError(error?.message ?? "Failed to create upload URL");
  }

  return {
    storagePath,
    uploadUrl: data.signedUrl,
    token: data.token,
  };
}

export async function completeSignedAgreementUpload(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "agreements.manage");

  const parsed = completeSignedAgreementUploadSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid upload metadata",
    );
  }

  if (!isValidAgreementPath(parsed.data.agreementId, parsed.data.storagePath)) {
    throw new ValidationError("Invalid storage path");
  }

  if (isStorageConfigured()) {
    const supabase = getSupabaseServer();
    const { data: signed, error: signedError } = await supabase.storage
      .from(CLIENT_DOCUMENTS_BUCKET)
      .createSignedUrls([parsed.data.storagePath], 30);
    if (signedError || !signed?.[0]?.signedUrl || signed[0].error) {
      throw new ValidationError("Signed agreement file was not found in storage.");
    }
  }

  const now = new Date();
  const [updated] = await db
    .update(agreements)
    .set({
      status: "SIGNED_UPLOADED",
      signedStoragePath: parsed.data.storagePath,
      signedMimeType: parsed.data.mimeType,
      signedFileName: parsed.data.fileName,
      signedUploadedAt: now,
      signedUploadedBy: session.user.id,
      updatedAt: now,
    })
    .where(eq(agreements.id, parsed.data.agreementId))
    .returning();

  if (!updated) throw new NotFoundError("Agreement not found");

  await db.insert(auditLog).values({
    actorId: session.user.id,
    entity: "agreement",
    entityId: updated.id,
    action: "AGREEMENT_UPLOAD",
    before: null,
    after: {
      agreementNo: updated.agreementNo,
      signedFileName: parsed.data.fileName,
      status: "SIGNED_UPLOADED",
    },
  });

  revalidatePath("/agreements");
  revalidatePath(`/agreements/${updated.id}`);
  revalidatePath(`/clients/${updated.clientId}`);
  return { success: true, id: updated.id };
}
