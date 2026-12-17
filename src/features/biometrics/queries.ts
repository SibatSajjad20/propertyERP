import "server-only";

import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema/auth";
import {
  biometricVerifications,
  clientBiometrics,
  clientDocumentApprovals,
} from "@/db/schema/biometrics";
import type { BiometricFinger, DocumentOwnerType } from "@/db/schema/enums";
import { clientDocuments, clients } from "@/db/schema/sales";
import { missingClientDocTypes, missingKinDocTypes } from "@/features/documents/required";

export interface EnrolledBiometricItem {
  id: string;
  ownerType: DocumentOwnerType;
  clientId: string;
  kinId: string | null;
  fingerPosition: BiometricFinger;
  qualityScore: number;
  nfiq: number;
  deviceSerial: string;
  documentId: string | null;
  enrolledAt: Date;
  enrolledByName: string | null;
}

export async function listActiveBiometricsForClient(
  clientId: string,
): Promise<EnrolledBiometricItem[]> {
  return listActiveBiometricsForClients([clientId]);
}

export async function listActiveBiometricsForClients(
  clientIds: string[],
): Promise<EnrolledBiometricItem[]> {
  const ids = [...new Set(clientIds.filter(Boolean))];
  if (ids.length === 0) return [];

  return db
    .select({
      id: clientBiometrics.id,
      ownerType: clientBiometrics.ownerType,
      clientId: clientBiometrics.clientId,
      kinId: clientBiometrics.kinId,
      fingerPosition: clientBiometrics.fingerPosition,
      qualityScore: clientBiometrics.qualityScore,
      nfiq: clientBiometrics.nfiq,
      deviceSerial: clientBiometrics.deviceSerial,
      documentId: clientBiometrics.documentId,
      enrolledAt: clientBiometrics.enrolledAt,
      enrolledByName: user.name,
    })
    .from(clientBiometrics)
    .leftJoin(user, eq(clientBiometrics.enrolledBy, user.id))
    .where(
      and(inArray(clientBiometrics.clientId, ids), isNull(clientBiometrics.revokedAt)),
    )
    .orderBy(desc(clientBiometrics.enrolledAt));
}

export interface BiometricGateClientSummary {
  clientId: string;
  fullName: string;
  cnic: string;
  enrolledFingers: BiometricFinger[];
}

export interface BiometricGateSummary {
  hasEnrolledBiometrics: boolean;
  clients: BiometricGateClientSummary[];
}

export async function getBiometricGateSummary(
  clientIds: string[],
): Promise<BiometricGateSummary> {
  const ids = [...new Set(clientIds.filter(Boolean))];
  if (ids.length === 0) {
    return { hasEnrolledBiometrics: false, clients: [] };
  }

  const [clientRows, bioRows] = await Promise.all([
    db
      .select({
        id: clients.id,
        fullName: clients.fullName,
        cnic: clients.cnic,
      })
      .from(clients)
      .where(inArray(clients.id, ids)),
    db
      .select({
        clientId: clientBiometrics.clientId,
        fingerPosition: clientBiometrics.fingerPosition,
      })
      .from(clientBiometrics)
      .where(
        and(
          inArray(clientBiometrics.clientId, ids),
          eq(clientBiometrics.ownerType, "CLIENT"),
          isNull(clientBiometrics.revokedAt),
        ),
      ),
  ]);

  const fingersByClient = new Map<string, BiometricFinger[]>();
  for (const row of bioRows) {
    const list = fingersByClient.get(row.clientId) ?? [];
    list.push(row.fingerPosition);
    fingersByClient.set(row.clientId, list);
  }

  const summaries: BiometricGateClientSummary[] = clientRows.map((c) => ({
    clientId: c.id,
    fullName: c.fullName,
    cnic: c.cnic,
    enrolledFingers: fingersByClient.get(c.id) ?? [],
  }));

  return {
    hasEnrolledBiometrics: bioRows.length > 0,
    clients: summaries,
  };
}

export type DocumentApprovalStatus = "APPROVED" | "STALE" | "PENDING";

export interface DocumentApprovalState {
  status: DocumentApprovalStatus;
  hasRequiredDocs: boolean;
  missingLabels: string[];
  hasEnrolledBiometric: boolean;
  approvalMethod: string | null;
  overrideReason: string | null;
  approvedAt: Date | null;
  approvedByName: string | null;
  notes: string | null;
}

export async function getClientDocumentApprovalState(
  clientId: string,
  kinId?: string | null,
): Promise<DocumentApprovalState> {
  const [docs, approvals, bios] = await Promise.all([
    db
      .select({
        id: clientDocuments.id,
        ownerType: clientDocuments.ownerType,
        kinId: clientDocuments.kinId,
        docType: clientDocuments.docType,
        storagePath: clientDocuments.storagePath,
      })
      .from(clientDocuments)
      .where(
        and(eq(clientDocuments.clientId, clientId), isNull(clientDocuments.replacedAt)),
      ),
    db
      .select({
        id: clientDocumentApprovals.id,
        approvalMethod: clientDocumentApprovals.approvalMethod,
        overrideReason: clientDocumentApprovals.overrideReason,
        notes: clientDocumentApprovals.notes,
        documentSnapshot: clientDocumentApprovals.documentSnapshot,
        approvedAt: clientDocumentApprovals.approvedAt,
        approvedByName: user.name,
      })
      .from(clientDocumentApprovals)
      .leftJoin(user, eq(clientDocumentApprovals.approvedBy, user.id))
      .where(
        and(
          eq(clientDocumentApprovals.clientId, clientId),
          isNull(clientDocumentApprovals.supersededAt),
        ),
      )
      .orderBy(desc(clientDocumentApprovals.approvedAt))
      .limit(1),
    db
      .select({ id: clientBiometrics.id })
      .from(clientBiometrics)
      .where(
        and(
          eq(clientBiometrics.clientId, clientId),
          eq(clientBiometrics.ownerType, "CLIENT"),
          isNull(clientBiometrics.revokedAt),
        ),
      )
      .limit(1),
  ]);

  const presence = docs.map((d) => ({
    ownerType: d.ownerType,
    docType: d.docType,
    replacedAt: null,
  }));
  const missingClient = missingClientDocTypes(presence);
  const missingKin = kinId ? missingKinDocTypes(presence) : [];
  const hasRequiredDocs = missingClient.length === 0 && missingKin.length === 0;
  const missingLabels = [
    ...missingClient.map((t) => t.replaceAll("_", " ")),
    ...missingKin.map((t) => `Nominee ${t.replaceAll("_", " ")}`),
  ];

  const latest = approvals[0] ?? null;
  if (!latest) {
    return {
      status: "PENDING",
      hasRequiredDocs,
      missingLabels,
      hasEnrolledBiometric: bios.length > 0,
      approvalMethod: null,
      overrideReason: null,
      approvedAt: null,
      approvedByName: null,
      notes: null,
    };
  }

  const currentSignature = docs
    .map((d) => `${d.id}:${d.storagePath}`)
    .sort()
    .join("|");
  const snapshotSignature = latest.documentSnapshot
    .map((d) => `${d.id}:${d.storagePath}`)
    .sort()
    .join("|");

  const isExactMatch =
    currentSignature.length > 0 && currentSignature === snapshotSignature;

  return {
    status: isExactMatch ? "APPROVED" : "STALE",
    hasRequiredDocs,
    missingLabels,
    hasEnrolledBiometric: bios.length > 0,
    approvalMethod: latest.approvalMethod,
    overrideReason: latest.overrideReason,
    approvedAt: latest.approvedAt,
    approvedByName: latest.approvedByName ?? null,
    notes: latest.notes,
  };
}

export async function listBiometricVerificationsForEntity(
  entityType: string,
  entityId: string,
) {
  return db
    .select({
      id: biometricVerifications.id,
      clientId: biometricVerifications.clientId,
      clientName: clients.fullName,
      purpose: biometricVerifications.purpose,
      status: biometricVerifications.status,
      matchedFinger: biometricVerifications.matchedFinger,
      matchScore: biometricVerifications.matchScore,
      matchThreshold: biometricVerifications.matchThreshold,
      deviceSerial: biometricVerifications.deviceSerial,
      overrideReason: biometricVerifications.overrideReason,
      consumedByAction: biometricVerifications.consumedByAction,
      verifiedAt: biometricVerifications.verifiedAt,
      consumedAt: biometricVerifications.consumedAt,
      initiatedByName: user.name,
    })
    .from(biometricVerifications)
    .innerJoin(clients, eq(biometricVerifications.clientId, clients.id))
    .leftJoin(user, eq(biometricVerifications.initiatedBy, user.id))
    .where(
      and(
        eq(biometricVerifications.entityType, entityType),
        eq(biometricVerifications.entityId, entityId),
        inArray(biometricVerifications.status, ["CONSUMED", "OVERRIDDEN", "VERIFIED"]),
      ),
    )
    .orderBy(desc(biometricVerifications.createdAt))
    .limit(20);
}
