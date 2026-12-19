"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath, revalidateTag } from "next/cache";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { categories, floors } from "@/db/schema/property";
import {
  agreements,
  bookingParties,
  bookings,
  clients,
  invoices,
  payments,
  saleParties,
  sales,
} from "@/db/schema/sales";
import { unitTransferAssignors, unitTransfers } from "@/db/schema/transfers";
import { units } from "@/db/schema/units";
import { CLIENT_DOCUMENTS_BUCKET } from "@/features/documents/constants";
import { resolveOptionalPaymentProof } from "@/features/documents/payment-proof-helpers";
import {
  isValidPaymentProofPath,
  isValidTransferAgreementPath,
  isValidTransferProofPath,
} from "@/features/documents/storage-paths";
import { upsertClientAndKin } from "@/features/sales/client-upsert";
import {
  allocatePaymentReceiptNumber,
  allocateTransferAgreementNumber,
  allocateTransferNumber,
} from "@/features/sales/document-numbers";
import { insertBookingParties, insertSaleParties } from "@/features/sales/parties";
import {
  invalidateDashboardBundleCache,
  invalidateNavCountsCache,
} from "@/features/dashboard/queries";
import { requireSession } from "@/lib/auth";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { formatDecimal, moneyEquals, parseDecimal } from "@/lib/money";
import { assertCan } from "@/lib/permissions";
import { assertBiometricGateInTx } from "@/features/biometrics/gate";
import { getSupabaseServer, isStorageConfigured } from "@/lib/supabase-server";
import { findOpenTransferForUnit } from "./lock";
import { getTransferFeeSetting } from "./queries";
import {
  approveTransferSchema,
  cancelTransferSchema,
  completeSignedTransferUploadSchema,
  completeTransferSchema,
  createTransferProofUrlSchema,
  createTransferRequestSchema,
  rejectTransferSchema,
} from "./schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function parseInput<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: Array<{ message?: string }> } };
  },
  input: unknown,
  defaultMessage = "Invalid input data",
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? defaultMessage);
  }
  return result.data;
}

function revalidateTransferPaths(opts: {
  transferId?: string;
  unitId?: string;
  fromClientId?: string;
  toClientId?: string;
  bookingId?: string | null;
  saleId?: string | null;
}) {
  invalidateDashboardBundleCache();
  invalidateNavCountsCache();
  revalidateTag("dashboard", "max");
  revalidateTag("report-summary", "max");
  revalidatePath("/transfers");
  revalidatePath("/requests");
  revalidatePath("/clients");
  revalidatePath("/bookings");
  revalidatePath("/sold");
  revalidatePath("/reports/client-ledger");
  if (opts.transferId) revalidatePath(`/transfers/${opts.transferId}`);
  if (opts.unitId) revalidatePath(`/units/${opts.unitId}`);
  if (opts.fromClientId) revalidatePath(`/clients/${opts.fromClientId}`);
  if (opts.toClientId) revalidatePath(`/clients/${opts.toClientId}`);
  if (opts.bookingId) revalidatePath(`/bookings/${opts.bookingId}`);
  if (opts.saleId) revalidatePath(`/sold/${opts.saleId}`);
}

function extFromMime(mime: string, fallback?: string): string {
  const cleaned = (fallback ?? "").replace(/^\./, "").toLowerCase();
  if (cleaned === "jpeg") return "jpg";
  if (["jpg", "png", "webp", "pdf"].includes(cleaned)) return cleaned;
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "pdf";
}

export async function createTransferProofUploadUrl(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "transfers.create");
  const parsed = parseInput(createTransferProofUrlSchema, input);

  if (!isStorageConfigured()) {
    throw new ValidationError(
      "Document storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  const ext = extFromMime(parsed.mimeType, parsed.fileExt);
  let storagePath: string;
  if (parsed.kind === "SIGNED_AGREEMENT") {
    if (!parsed.transferId) {
      throw new ValidationError("Transfer id is required for the signed agreement.");
    }
    storagePath = `transfer-agreements/${parsed.transferId}/${randomUUID()}.${ext}`;
  } else {
    storagePath = `transfer-proofs/${randomUUID()}.${ext}`;
  }

  const supabase = getSupabaseServer();
  const { data, error } = await supabase.storage
    .from(CLIENT_DOCUMENTS_BUCKET)
    .createSignedUploadUrl(storagePath);
  if (error || !data) {
    throw new ValidationError(error?.message ?? "Could not prepare upload");
  }
  return { storagePath, uploadUrl: data.signedUrl, mimeType: parsed.mimeType };
}

export async function getTransferProofSignedUrl(storagePath: string) {
  const session = await requireSession();
  assertCan(session.user.role, "transfers.read");
  const path = storagePath.trim();
  const validPoa = isValidTransferProofPath(path);
  const validFee = isValidPaymentProofPath(path);
  const looksLikeAgreement = path.startsWith("transfer-agreements/");
  if (!validPoa && !validFee && !looksLikeAgreement) {
    throw new ValidationError("Invalid transfer document path");
  }

  const [assignorDoc] = await db
    .select({ id: unitTransferAssignors.id })
    .from(unitTransferAssignors)
    .where(eq(unitTransferAssignors.attorneyProofPath, path))
    .limit(1);
  const bound = assignorDoc ?? (await findTransferByDocumentPath(path));
  if (!bound) {
    throw new ValidationError("Document is not linked to a transfer.");
  }
  if (!isStorageConfigured()) {
    throw new ValidationError("Document storage is not configured");
  }
  const supabase = getSupabaseServer();
  const { data, error } = await supabase.storage
    .from(CLIENT_DOCUMENTS_BUCKET)
    .createSignedUrl(path, 5 * 60);
  if (error || !data?.signedUrl) {
    throw new ValidationError(error?.message ?? "Could not load document");
  }
  return { url: data.signedUrl };
}

async function findTransferByDocumentPath(path: string) {
  const [fee] = await db
    .select({ id: unitTransfers.id })
    .from(unitTransfers)
    .where(eq(unitTransfers.feeProofPath, path))
    .limit(1);
  if (fee) return fee;
  const [attorney] = await db
    .select({ id: unitTransfers.id })
    .from(unitTransfers)
    .where(eq(unitTransfers.toAttorneyProofPath, path))
    .limit(1);
  if (attorney) return attorney;
  const [signed] = await db
    .select({ id: unitTransfers.id })
    .from(unitTransfers)
    .where(eq(unitTransfers.signedStoragePath, path))
    .limit(1);
  if (signed) return signed;
  const [previous] = await db
    .select({ id: unitTransfers.id })
    .from(unitTransfers)
    .where(eq(unitTransfers.previousSignedStoragePath, path))
    .limit(1);
  return previous ?? null;
}

export async function createTransferRequest(input: unknown) {
  const parsed = parseInput(createTransferRequestSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "transfers.create");

  const defaultFee = await getTransferFeeSetting();
  const feePaisa = parseDecimal(parsed.feeAmountPkr);
  if (!moneyEquals(parsed.feeAmountPkr, defaultFee)) {
    assertCan(session.user.role, "transfers.approve");
    if (!parsed.feeWaiverReason || parsed.feeWaiverReason.trim().length < 5) {
      throw new ValidationError(
        "A reason is required when the transfer fee is not the company default.",
      );
    }
  }
  if (feePaisa === 0n) {
    assertCan(session.user.role, "transfers.approve");
  }

  const created = await db.transaction(async (tx) => {
    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, parsed.unitId))
      .for("update");
    if (!unit) throw new NotFoundError("Unit not found");

    const open = await findOpenTransferForUnit(tx, unit.id);
    if (open) {
      throw new ConflictError(`Unit already has open transfer ${open.transferNo}.`);
    }

    const [floor] = await tx
      .select({ name: floors.name })
      .from(floors)
      .where(eq(floors.id, unit.floorId))
      .limit(1);
    const [category] = await tx
      .select({ name: categories.name })
      .from(categories)
      .where(eq(categories.id, unit.categoryId))
      .limit(1);

    const [booking] = await tx
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.unitId, unit.id),
          inArray(bookings.status, ["ACTIVE", "COMPLETED"]),
        ),
      )
      .for("update");

    const [sale] = await tx
      .select()
      .from(sales)
      .where(and(eq(sales.unitId, unit.id), eq(sales.status, "ACTIVE")))
      .for("update");

    if (!booking && !sale) {
      throw new ValidationError(
        "Only a current booking or sold unit can be transferred.",
      );
    }
    if (unit.status !== "BOOKED" && unit.status !== "SOLD") {
      throw new ValidationError("Reserved units cannot be transferred.");
    }

    const currentPartyIds: string[] = [];
    if (booking) {
      const partyRows = await tx
        .select({ clientId: bookingParties.clientId })
        .from(bookingParties)
        .where(eq(bookingParties.bookingId, booking.id));
      if (partyRows.length > 0) {
        currentPartyIds.push(...partyRows.map((p) => p.clientId));
      } else {
        currentPartyIds.push(booking.clientId);
      }
    } else if (sale) {
      const partyRows = await tx
        .select({ clientId: saleParties.clientId })
        .from(saleParties)
        .where(eq(saleParties.saleId, sale.id));
      if (partyRows.length > 0) {
        currentPartyIds.push(...partyRows.map((p) => p.clientId));
      } else {
        currentPartyIds.push(sale.clientId);
      }
    }

    const uniquePartyIds = [...new Set(currentPartyIds)];
    if (!uniquePartyIds.includes(parsed.fromClientId)) {
      throw new ValidationError(
        "This client is not a current owner of the selected unit.",
      );
    }

    const submittedIds = parsed.assignors.map((a) => a.clientId);
    if (
      submittedIds.length !== uniquePartyIds.length ||
      uniquePartyIds.some((id) => !submittedIds.includes(id))
    ) {
      throw new ValidationError(
        "Every current owner must be included. Partial share transfers are not allowed.",
      );
    }

    const assignorClients = await tx
      .select()
      .from(clients)
      .where(inArray(clients.id, uniquePartyIds));
    const clientById = new Map(assignorClients.map((c) => [c.id, c]));

    let toClientId = parsed.existingToClientId ?? null;
    if (parsed.newBuyer) {
      const saved = await upsertClientAndKin(tx, parsed.newBuyer, parsed.newBuyerKin);
      toClientId = saved.client.id;
    }
    if (!toClientId) {
      throw new ValidationError("New buyer is required.");
    }
    const [toClient] = await tx
      .select()
      .from(clients)
      .where(eq(clients.id, toClientId))
      .limit(1);
    if (!toClient) throw new NotFoundError("New buyer not found");

    if (uniquePartyIds.includes(toClient.id)) {
      throw new ValidationError("The new buyer cannot be a current owner of this unit.");
    }
    const assignorCnics = new Set(assignorClients.map((c) => c.cnic));
    if (assignorCnics.has(toClient.cnic)) {
      throw new ValidationError("The new buyer CNIC matches a current owner.");
    }

    if (parsed.toHasAttorney) {
      if (!parsed.toAttorney || !isValidTransferProofPath(parsed.toAttorney.proofPath)) {
        throw new ValidationError("Buyer power of attorney scan is invalid.");
      }
    }
    for (const assignor of parsed.assignors) {
      if (assignor.hasAttorney) {
        if (
          !assignor.attorney ||
          !isValidTransferProofPath(assignor.attorney.proofPath)
        ) {
          throw new ValidationError("Assignor power of attorney scan is invalid.");
        }
      }
    }

    const now = new Date();
    const feeProof =
      feePaisa > 0n
        ? resolveOptionalPaymentProof(parsed.feeProofPath, parsed.feeProofMimeType)
        : { proofPath: null, proofMimeType: null, proofUploadedAt: null };
    if (feePaisa > 0n && !feeProof.proofPath) {
      throw new ValidationError("Upload payment proof for the transfer fee.");
    }

    let feePaymentId: string | null = null;
    let feeReceiptNo: string | null = null;
    if (feePaisa > 0n) {
      feeReceiptNo = await allocatePaymentReceiptNumber(tx, now);
      if (booking) {
        const [pay] = await tx
          .insert(payments)
          .values({
            bookingId: booking.id,
            receiptNo: feeReceiptNo,
            category: "TRANSFER_FEE",
            amount: parsed.feeAmountPkr,
            surchargeAmount: "0.00",
            method: parsed.feeMethod,
            chequeNo:
              parsed.feeMethod === "CASH" ? null : parsed.feeChequeNo?.trim() || null,
            bank: parsed.feeMethod === "CASH" ? null : parsed.feeBank?.trim() || null,
            reference: parsed.feeReference?.trim() || null,
            paidAt: parsed.feePaidAt ? new Date(parsed.feePaidAt) : now,
            proofPath: feeProof.proofPath,
            proofMimeType: feeProof.proofMimeType,
            proofUploadedAt: feeProof.proofUploadedAt,
            notes: "Unit transfer fee",
            receivedBy: session.user.id,
          })
          .returning({ id: payments.id });
        feePaymentId = pay?.id ?? null;
      }
    } else {
      feeReceiptNo = null;
    }

    let originalAgreementNo: string | null = null;
    let originalAgreementDate: Date = booking?.createdAt ?? sale?.soldAt ?? now;
    if (booking) {
      const [agr] = await tx
        .select({
          agreementNo: agreements.agreementNo,
          agreementDate: agreements.agreementDate,
        })
        .from(agreements)
        .where(eq(agreements.bookingId, booking.id))
        .limit(1);
      if (agr) {
        originalAgreementNo = agr.agreementNo;
        originalAgreementDate = agr.agreementDate;
      }
    } else if (sale) {
      const [agr] = await tx
        .select({
          agreementNo: agreements.agreementNo,
          agreementDate: agreements.agreementDate,
        })
        .from(agreements)
        .where(eq(agreements.saleId, sale.id))
        .limit(1);
      if (agr) {
        originalAgreementNo = agr.agreementNo;
        originalAgreementDate = agr.agreementDate;
      }
    }

    const transferNo = await allocateTransferNumber(tx, now);
    const [row] = await tx
      .insert(unitTransfers)
      .values({
        transferNo,
        unitId: unit.id,
        bookingId: booking?.id ?? null,
        saleId: sale?.id ?? null,
        fromClientId: parsed.fromClientId,
        toClientId: toClient.id,
        status: "PENDING_APPROVAL",
        unitCodeSnapshot: unit.unitCode,
        floorNameSnapshot: floor?.name ?? "",
        categoryNameSnapshot: category?.name ?? "",
        originalAgreementNo,
        originalAgreementDate,
        feeAmountPkr: parsed.feeAmountPkr,
        feeWaiverReason: parsed.feeWaiverReason ?? null,
        feeMethod: feePaisa > 0n ? parsed.feeMethod : null,
        feeChequeNo: parsed.feeChequeNo?.trim() || null,
        feeBank: parsed.feeBank?.trim() || null,
        feeReference: parsed.feeReference?.trim() || null,
        feePaidAt:
          feePaisa > 0n ? (parsed.feePaidAt ? new Date(parsed.feePaidAt) : now) : null,
        feeProofPath: feeProof.proofPath,
        feeProofMimeType: feeProof.proofMimeType,
        feeReceiptNo,
        feePaymentId,
        toTitle: toClient.title,
        toFullName: toClient.fullName,
        toRelationPrefix: toClient.relationPrefix,
        toRelationName: toClient.relationName,
        toCnic: toClient.cnic,
        toAddress: toClient.homeAddress,
        toHasAttorney: parsed.toHasAttorney,
        toAttorneyName: parsed.toAttorney?.name ?? null,
        toAttorneyRelationPrefix: parsed.toAttorney?.relationPrefix ?? null,
        toAttorneyRelationName: parsed.toAttorney?.relationName ?? null,
        toAttorneyCnic: parsed.toAttorney?.cnic ?? null,
        toAttorneyAddress: parsed.toAttorney?.address ?? null,
        toAttorneyProofPath: parsed.toAttorney?.proofPath ?? null,
        toAttorneyProofMimeType: parsed.toAttorney?.proofMimeType ?? null,
        toAttorneyProofFileName: parsed.toAttorney?.proofFileName ?? null,
        witness1Name: parsed.witness1Name ?? null,
        witness2Name: parsed.witness2Name ?? null,
        notes: parsed.notes ?? null,
        requestedBy: session.user.id,
        submittedAt: now,
      })
      .returning();
    if (!row) throw new ValidationError("Failed to create transfer request");

    await tx.insert(unitTransferAssignors).values(
      parsed.assignors.map((assignor, index) => {
        const client = clientById.get(assignor.clientId);
        if (!client) throw new NotFoundError("Assignor not found");
        return {
          transferId: row.id,
          clientId: client.id,
          sortOrder: index,
          title: client.title,
          fullName: client.fullName,
          relationPrefix: client.relationPrefix,
          relationName: client.relationName,
          cnic: client.cnic,
          address: client.homeAddress,
          hasAttorney: assignor.hasAttorney,
          attorneyName: assignor.attorney?.name ?? null,
          attorneyRelationPrefix: assignor.attorney?.relationPrefix ?? null,
          attorneyRelationName: assignor.attorney?.relationName ?? null,
          attorneyCnic: assignor.attorney?.cnic ?? null,
          attorneyAddress: assignor.attorney?.address ?? null,
          attorneyProofPath: assignor.attorney?.proofPath ?? null,
          attorneyProofMimeType: assignor.attorney?.proofMimeType ?? null,
          attorneyProofFileName: assignor.attorney?.proofFileName ?? null,
        };
      }),
    );

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "unit_transfer",
      entityId: row.id,
      action: "TRANSFER_CREATE",
      before: null,
      after: {
        transferNo,
        unitId: unit.id,
        fromClientId: parsed.fromClientId,
        toClientId: toClient.id,
        feeAmountPkr: parsed.feeAmountPkr,
        feeReceiptNo,
      },
    });

    return row;
  });

  revalidateTransferPaths({
    transferId: created.id,
    unitId: created.unitId,
    fromClientId: created.fromClientId,
    toClientId: created.toClientId,
    bookingId: created.bookingId,
    saleId: created.saleId,
  });
  return { id: created.id, transferNo: created.transferNo };
}

export async function approveTransfer(input: unknown) {
  const parsed = parseInput(approveTransferSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "transfers.approve");

  const approved = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(unitTransfers)
      .where(eq(unitTransfers.id, parsed.transferId))
      .for("update");
    if (!row) throw new NotFoundError("Transfer request not found");
    if (row.status !== "PENDING_APPROVAL") {
      throw new ValidationError("Only pending transfer requests can be approved.");
    }

    const assignors = await tx
      .select({
        clientId: unitTransferAssignors.clientId,
      })
      .from(unitTransferAssignors)
      .where(eq(unitTransferAssignors.transferId, row.id))
      .for("update");

    const assignorClientIds =
      assignors.length > 0 ? assignors.map((a) => a.clientId) : [row.fromClientId];

    const approveBioGate = await assertBiometricGateInTx(tx, {
      clientIds: assignorClientIds,
      purpose: "TRANSFER_APPROVAL",
      entityType: "unit_transfer",
      entityId: row.id,
      actorId: session.user.id,
      actorRole: session.user.role,
      consumedByAction: "approveTransfer",
      biometricVerificationId: parsed.biometricVerificationId,
      biometricOverrideReason: parsed.biometricOverrideReason,
      requireEvenIfUnenrolled: true,
    });

    if (row.bookingId) {
      const openInvoices = await tx
        .select({ id: invoices.id })
        .from(invoices)
        .where(
          and(
            eq(invoices.bookingId, row.bookingId),
            inArray(invoices.status, ["UNPAID", "PARTIAL", "OVERDUE"]),
          ),
        );
      if (openInvoices.length > 0) {
        throw new ValidationError(
          "Pay or cancel open invoices on this booking before approving the transfer.",
        );
      }
    }

    let listPrice = row.frozenListPricePkr ?? "0.00";
    let netPrice = row.frozenNetPricePkr ?? "0.00";
    let paidTotal = row.frozenPaidTotalPkr ?? "0.00";
    if (row.bookingId) {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, row.bookingId))
        .for("update");
      if (!booking) throw new NotFoundError("Booking not found");
      listPrice = booking.listPrice;
      netPrice = booking.netPrice;
      paidTotal = booking.paidTotal;
    } else if (row.saleId) {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(eq(sales.id, row.saleId))
        .for("update");
      if (!sale) throw new NotFoundError("Sale not found");
      listPrice = sale.salePrice;
      netPrice = sale.salePrice;
      paidTotal = sale.salePrice;
    }
    const balancePaisa = parseDecimal(netPrice) - parseDecimal(paidTotal);
    const agreementDate = parsed.agreementDate
      ? new Date(parsed.agreementDate)
      : new Date();
    const agreementNo = await allocateTransferAgreementNumber(tx, agreementDate);

    const [updated] = await tx
      .update(unitTransfers)
      .set({
        status: "APPROVED",
        frozenListPricePkr: listPrice,
        frozenNetPricePkr: netPrice,
        frozenPaidTotalPkr: paidTotal,
        frozenBalancePkr: formatDecimal(balancePaisa > 0n ? balancePaisa : 0n),
        agreementNo,
        agreementDate,
        witness1Name: parsed.witness1Name ?? row.witness1Name,
        witness2Name: parsed.witness2Name ?? row.witness2Name,
        notes: parsed.notes ?? row.notes,
        approvedBy: session.user.id,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(unitTransfers.id, row.id))
      .returning();
    if (!updated) throw new ValidationError("Failed to approve transfer");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "unit_transfer",
      entityId: row.id,
      action: "TRANSFER_APPROVE",
      before: { status: row.status },
      after: {
        status: "APPROVED",
        agreementNo,
        frozenPaidTotalPkr: paidTotal,
        frozenBalancePkr: formatDecimal(balancePaisa > 0n ? balancePaisa : 0n),
        biometricMode: approveBioGate.mode,
        biometricVerificationId:
          "verificationId" in approveBioGate ? approveBioGate.verificationId : null,
      },
    });
    return updated;
  });

  revalidateTransferPaths({
    transferId: approved.id,
    unitId: approved.unitId,
    fromClientId: approved.fromClientId,
    toClientId: approved.toClientId,
    bookingId: approved.bookingId,
    saleId: approved.saleId,
  });
  return { id: approved.id, agreementNo: approved.agreementNo };
}

export async function rejectTransfer(input: unknown) {
  const parsed = parseInput(rejectTransferSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "transfers.approve");

  const rejected = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(unitTransfers)
      .where(eq(unitTransfers.id, parsed.transferId))
      .for("update");
    if (!row) throw new NotFoundError("Transfer request not found");
    if (row.status !== "PENDING_APPROVAL") {
      throw new ValidationError("Only pending transfer requests can be rejected.");
    }
    const [updated] = await tx
      .update(unitTransfers)
      .set({
        status: "REJECTED",
        rejectedBy: session.user.id,
        rejectedAt: new Date(),
        rejectionReason: parsed.reason,
        updatedAt: new Date(),
      })
      .where(eq(unitTransfers.id, row.id))
      .returning();
    if (!updated) throw new ValidationError("Failed to reject transfer");
    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "unit_transfer",
      entityId: row.id,
      action: "TRANSFER_REJECT",
      before: { status: row.status },
      after: { status: "REJECTED", reason: parsed.reason },
    });
    return updated;
  });

  revalidateTransferPaths({
    transferId: rejected.id,
    unitId: rejected.unitId,
    fromClientId: rejected.fromClientId,
    toClientId: rejected.toClientId,
  });
  return { id: rejected.id };
}

export async function cancelTransfer(input: unknown) {
  const parsed = parseInput(cancelTransferSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "transfers.approve");

  const cancelled = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(unitTransfers)
      .where(eq(unitTransfers.id, parsed.transferId))
      .for("update");
    if (!row) throw new NotFoundError("Transfer request not found");
    if (row.status !== "APPROVED" && row.status !== "SIGNED_UPLOADED") {
      throw new ValidationError(
        "Only approved or signed transfers can be cancelled. Reject a pending request instead.",
      );
    }
    const [updated] = await tx
      .update(unitTransfers)
      .set({
        status: "CANCELLED",
        cancelledBy: session.user.id,
        cancelledAt: new Date(),
        cancelReason: parsed.reason,
        updatedAt: new Date(),
      })
      .where(eq(unitTransfers.id, row.id))
      .returning();
    if (!updated) throw new ValidationError("Failed to cancel transfer");
    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "unit_transfer",
      entityId: row.id,
      action: "TRANSFER_CANCEL",
      before: { status: row.status },
      after: { status: "CANCELLED", reason: parsed.reason },
    });
    return updated;
  });

  revalidateTransferPaths({
    transferId: cancelled.id,
    unitId: cancelled.unitId,
    fromClientId: cancelled.fromClientId,
    toClientId: cancelled.toClientId,
  });
  return { id: cancelled.id };
}

export async function completeSignedTransferUpload(input: unknown) {
  const parsed = parseInput(completeSignedTransferUploadSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "transfers.create");

  if (!isValidTransferAgreementPath(parsed.transferId, parsed.storagePath)) {
    throw new ValidationError("Invalid signed agreement path");
  }

  const uploaded = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(unitTransfers)
      .where(eq(unitTransfers.id, parsed.transferId))
      .for("update");
    if (!row) throw new NotFoundError("Transfer request not found");
    if (row.status !== "APPROVED" && row.status !== "SIGNED_UPLOADED") {
      throw new ValidationError("Upload the signed agreement after admin approval.");
    }
    const [updated] = await tx
      .update(unitTransfers)
      .set({
        status: "SIGNED_UPLOADED",
        previousSignedStoragePath: row.signedStoragePath,
        signedStoragePath: parsed.storagePath,
        signedMimeType: parsed.mimeType,
        signedFileName: parsed.fileName ?? null,
        signedUploadedAt: new Date(),
        signedUploadedBy: session.user.id,
        updatedAt: new Date(),
      })
      .where(eq(unitTransfers.id, row.id))
      .returning();
    if (!updated) throw new ValidationError("Failed to save signed agreement");
    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "unit_transfer",
      entityId: row.id,
      action: "TRANSFER_UPLOAD",
      before: {
        status: row.status,
        signedStoragePath: row.signedStoragePath,
      },
      after: {
        status: "SIGNED_UPLOADED",
        signedStoragePath: parsed.storagePath,
        previousSignedStoragePath: row.signedStoragePath,
      },
    });
    return updated;
  });

  revalidateTransferPaths({
    transferId: uploaded.id,
    unitId: uploaded.unitId,
    fromClientId: uploaded.fromClientId,
    toClientId: uploaded.toClientId,
  });
  return { id: uploaded.id };
}

export async function completeTransfer(input: unknown) {
  const parsed = parseInput(completeTransferSchema, input);
  const session = await requireSession();
  assertCan(session.user.role, "transfers.approve");

  const completed = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(unitTransfers)
      .where(eq(unitTransfers.id, parsed.transferId))
      .for("update");
    if (!row) throw new NotFoundError("Transfer request not found");
    if (row.status !== "SIGNED_UPLOADED") {
      throw new ValidationError(
        "Confirm the signed transfer agreement before completing the transfer.",
      );
    }
    if (!row.signedStoragePath) {
      throw new ValidationError("Signed transfer agreement is missing.");
    }

    const completeBioGate = await assertBiometricGateInTx(tx, {
      clientIds: [row.toClientId],
      purpose: "TRANSFER_COMPLETION",
      entityType: "unit_transfer",
      entityId: row.id,
      actorId: session.user.id,
      actorRole: session.user.role,
      consumedByAction: "completeTransfer",
      biometricVerificationId: parsed.biometricVerificationId,
      biometricOverrideReason: parsed.biometricOverrideReason,
      requireEvenIfUnenrolled: true,
    });

    const [unit] = await tx
      .select()
      .from(units)
      .where(eq(units.id, row.unitId))
      .for("update");
    if (!unit) throw new NotFoundError("Unit not found");

    if (row.bookingId) {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, row.bookingId))
        .for("update");
      if (!booking) throw new NotFoundError("Booking not found");
      await tx
        .update(bookings)
        .set({ clientId: row.toClientId, updatedAt: new Date() })
        .where(eq(bookings.id, booking.id));
      await tx.delete(bookingParties).where(eq(bookingParties.bookingId, booking.id));
      await insertBookingParties(tx, booking.id, [row.toClientId]);
    }

    if (row.saleId) {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(eq(sales.id, row.saleId))
        .for("update");
      if (!sale) throw new NotFoundError("Sale not found");
      await tx
        .update(sales)
        .set({ clientId: row.toClientId })
        .where(eq(sales.id, sale.id));
      await tx.delete(saleParties).where(eq(saleParties.saleId, sale.id));
      await insertSaleParties(tx, sale.id, [row.toClientId]);
    }

    await tx
      .update(units)
      .set({
        ownershipGroup: row.toFullName,
        updatedAt: new Date(),
      })
      .where(eq(units.id, unit.id));

    const now = new Date();
    const [updated] = await tx
      .update(unitTransfers)
      .set({
        status: "COMPLETED",
        completedBy: session.user.id,
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(unitTransfers.id, row.id))
      .returning();
    if (!updated) throw new ValidationError("Failed to complete transfer");

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "unit_transfer",
      entityId: row.id,
      action: "TRANSFER_COMPLETE",
      before: {
        status: row.status,
        fromClientId: row.fromClientId,
        toClientId: row.toClientId,
      },
      after: {
        status: "COMPLETED",
        fromClientId: row.fromClientId,
        toClientId: row.toClientId,
        completedAt: now.toISOString(),
        biometricMode: completeBioGate.mode,
        biometricVerificationId:
          "verificationId" in completeBioGate ? completeBioGate.verificationId : null,
      },
    });
    return updated;
  });

  revalidateTransferPaths({
    transferId: completed.id,
    unitId: completed.unitId,
    fromClientId: completed.fromClientId,
    toClientId: completed.toClientId,
    bookingId: completed.bookingId,
    saleId: completed.saleId,
  });
  return { id: completed.id };
}

export async function getDefaultTransferFeeAction() {
  const session = await requireSession();
  assertCan(session.user.role, "transfers.read");
  return getTransferFeeSetting();
}
