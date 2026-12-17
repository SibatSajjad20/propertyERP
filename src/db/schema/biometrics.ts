import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import {
  biometricFingerEnum,
  biometricVerificationPurposeEnum,
  biometricVerificationStatusEnum,
  documentOwnerTypeEnum,
} from "./enums";
import { clientDocuments, clients, nextOfKin } from "./sales";

export const clientBiometrics = pgTable(
  "client_biometrics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerType: documentOwnerTypeEnum("owner_type").default("CLIENT").notNull(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    kinId: uuid("kin_id").references(() => nextOfKin.id, { onDelete: "cascade" }),
    fingerPosition: biometricFingerEnum("finger_position").notNull(),
    templateFormat: text("template_format").default("ISO_19794_2").notNull(),
    templateEncrypted: text("template_encrypted").notNull(),
    templateSha256: text("template_sha256").notNull(),
    qualityScore: integer("quality_score").notNull(),
    nfiq: integer("nfiq").notNull(),
    imageWidth: integer("image_width"),
    imageHeight: integer("image_height"),
    deviceSerial: text("device_serial").notNull(),
    documentId: uuid("document_id").references(() => clientDocuments.id, {
      onDelete: "set null",
    }),
    enrolledBy: text("enrolled_by").references(() => user.id, {
      onDelete: "set null",
    }),
    enrolledAt: timestamp("enrolled_at").defaultNow().notNull(),
    revokedAt: timestamp("revoked_at"),
    revokedBy: text("revoked_by").references(() => user.id, { onDelete: "set null" }),
    revokeReason: text("revoke_reason"),
  },
  (table) => [
    index("client_biometrics_client_active_idx").on(table.clientId, table.revokedAt),
    index("client_biometrics_kin_active_idx").on(table.kinId, table.revokedAt),
    index("client_biometrics_sha256_idx").on(table.templateSha256),
    uniqueIndex("client_biometrics_active_client_finger_idx")
      .on(table.clientId, table.fingerPosition)
      .where(sql`${table.revokedAt} IS NULL AND ${table.ownerType} = 'CLIENT'`),
    uniqueIndex("client_biometrics_active_kin_finger_idx")
      .on(table.kinId, table.fingerPosition)
      .where(sql`${table.revokedAt} IS NULL AND ${table.ownerType} = 'KIN'`),
  ],
);

export const biometricVerifications = pgTable(
  "biometric_verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    biometricId: uuid("biometric_id").references(() => clientBiometrics.id, {
      onDelete: "set null",
    }),
    purpose: biometricVerificationPurposeEnum("purpose").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    status: biometricVerificationStatusEnum("status").default("CHALLENGE").notNull(),
    challengeNonce: text("challenge_nonce").notNull(),
    challengeExpiresAt: timestamp("challenge_expires_at").notNull(),
    verifiedExpiresAt: timestamp("verified_expires_at"),
    consumedAt: timestamp("consumed_at"),
    consumedByAction: text("consumed_by_action"),
    matchedFinger: biometricFingerEnum("matched_finger"),
    matchScore: integer("match_score"),
    matchThreshold: integer("match_threshold").notNull(),
    probeQuality: integer("probe_quality"),
    probeNfiq: integer("probe_nfiq"),
    probeTemplateSha256: text("probe_template_sha256"),
    deviceSerial: text("device_serial"),
    overrideReason: text("override_reason"),
    failureReason: text("failure_reason"),
    initiatedBy: text("initiated_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    verifiedAt: timestamp("verified_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("biometric_verifications_lookup_idx").on(
      table.clientId,
      table.purpose,
      table.entityId,
      table.status,
    ),
    index("biometric_verifications_initiator_idx").on(table.initiatedBy, table.createdAt),
    index("biometric_verifications_probe_sha_idx").on(table.probeTemplateSha256),
  ],
);

export type ApprovedDocumentSnapshotItem = {
  id: string;
  ownerType: "CLIENT" | "KIN";
  docType: string;
  storagePath: string;
};

export const clientDocumentApprovals = pgTable(
  "client_document_approvals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    kinId: uuid("kin_id").references(() => nextOfKin.id, { onDelete: "set null" }),
    verificationId: uuid("verification_id").references(() => biometricVerifications.id, {
      onDelete: "set null",
    }),
    approvalMethod: text("approval_method").notNull(), // "BIOMETRIC" | "ADMIN_OVERRIDE"
    overrideReason: text("override_reason"),
    notes: text("notes"),
    documentSnapshot: jsonb("document_snapshot")
      .$type<ApprovedDocumentSnapshotItem[]>()
      .notNull(),
    approvedBy: text("approved_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at").defaultNow().notNull(),
    supersededAt: timestamp("superseded_at"),
  },
  (table) => [
    index("client_document_approvals_client_idx").on(table.clientId, table.supersededAt),
  ],
);
