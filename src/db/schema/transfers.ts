import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { paymentMethodEnum, transferRequestStatusEnum } from "./enums";
import { clients, payments, bookings, sales } from "./sales";
import { units } from "./units";

export const unitTransfers = pgTable(
  "unit_transfers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transferNo: text("transfer_no").notNull(),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => units.id, { onDelete: "restrict" }),
    bookingId: uuid("booking_id").references(() => bookings.id, {
      onDelete: "restrict",
    }),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "restrict" }),
    fromClientId: uuid("from_client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    toClientId: uuid("to_client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    status: transferRequestStatusEnum("status").default("PENDING_APPROVAL").notNull(),

    unitCodeSnapshot: text("unit_code_snapshot").notNull(),
    floorNameSnapshot: text("floor_name_snapshot").notNull(),
    categoryNameSnapshot: text("category_name_snapshot").notNull(),
    originalAgreementNo: text("original_agreement_no"),
    originalAgreementDate: timestamp("original_agreement_date"),

    feeAmountPkr: numeric("fee_amount_pkr", { precision: 14, scale: 2 }).notNull(),
    feeWaiverReason: text("fee_waiver_reason"),
    feeMethod: paymentMethodEnum("fee_method"),
    feeChequeNo: text("fee_cheque_no"),
    feeBank: text("fee_bank"),
    feeReference: text("fee_reference"),
    feePaidAt: timestamp("fee_paid_at"),
    feeProofPath: text("fee_proof_path"),
    feeProofMimeType: text("fee_proof_mime_type"),
    feeReceiptNo: text("fee_receipt_no"),
    feePaymentId: uuid("fee_payment_id").references(() => payments.id, {
      onDelete: "set null",
    }),

    frozenListPricePkr: numeric("frozen_list_price_pkr", { precision: 14, scale: 2 }),
    frozenNetPricePkr: numeric("frozen_net_price_pkr", { precision: 14, scale: 2 }),
    frozenPaidTotalPkr: numeric("frozen_paid_total_pkr", { precision: 14, scale: 2 }),
    frozenBalancePkr: numeric("frozen_balance_pkr", { precision: 14, scale: 2 }),

    toTitle: text("to_title").notNull(),
    toFullName: text("to_full_name").notNull(),
    toRelationPrefix: text("to_relation_prefix").notNull(),
    toRelationName: text("to_relation_name").notNull(),
    toCnic: text("to_cnic").notNull(),
    toAddress: text("to_address").notNull(),
    toHasAttorney: boolean("to_has_attorney").default(false).notNull(),
    toAttorneyName: text("to_attorney_name"),
    toAttorneyRelationPrefix: text("to_attorney_relation_prefix"),
    toAttorneyRelationName: text("to_attorney_relation_name"),
    toAttorneyCnic: text("to_attorney_cnic"),
    toAttorneyAddress: text("to_attorney_address"),
    toAttorneyProofPath: text("to_attorney_proof_path"),
    toAttorneyProofMimeType: text("to_attorney_proof_mime_type"),
    toAttorneyProofFileName: text("to_attorney_proof_file_name"),

    agreementNo: text("agreement_no"),
    agreementDate: timestamp("agreement_date"),
    witness1Name: text("witness_1_name"),
    witness2Name: text("witness_2_name"),
    notes: text("notes"),

    signedStoragePath: text("signed_storage_path"),
    signedMimeType: text("signed_mime_type"),
    signedFileName: text("signed_file_name"),
    signedUploadedAt: timestamp("signed_uploaded_at"),
    signedUploadedBy: text("signed_uploaded_by").references(() => user.id, {
      onDelete: "set null",
    }),
    previousSignedStoragePath: text("previous_signed_storage_path"),

    requestedBy: text("requested_by")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    submittedAt: timestamp("submitted_at").defaultNow().notNull(),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at"),
    rejectedBy: text("rejected_by").references(() => user.id, { onDelete: "set null" }),
    rejectedAt: timestamp("rejected_at"),
    rejectionReason: text("rejection_reason"),
    cancelledBy: text("cancelled_by").references(() => user.id, { onDelete: "set null" }),
    cancelledAt: timestamp("cancelled_at"),
    cancelReason: text("cancel_reason"),
    completedBy: text("completed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("unit_transfers_transfer_no_idx").on(table.transferNo),
    uniqueIndex("unit_transfers_agreement_no_idx")
      .on(table.agreementNo)
      .where(sql`${table.agreementNo} is not null`),
    uniqueIndex("unit_transfers_one_open_per_unit_idx")
      .on(table.unitId)
      .where(sql`${table.status} in ('PENDING_APPROVAL', 'APPROVED', 'SIGNED_UPLOADED')`),
    uniqueIndex("unit_transfers_fee_receipt_no_idx")
      .on(table.feeReceiptNo)
      .where(sql`${table.feeReceiptNo} is not null`),
    index("unit_transfers_unit_id_idx").on(table.unitId),
    index("unit_transfers_booking_id_idx").on(table.bookingId),
    index("unit_transfers_from_client_id_idx").on(table.fromClientId),
    index("unit_transfers_to_client_id_idx").on(table.toClientId),
    index("unit_transfers_status_idx").on(table.status),
    index("unit_transfers_created_at_idx").on(table.createdAt),
  ],
);

export const unitTransferAssignors = pgTable(
  "unit_transfer_assignors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => unitTransfers.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    sortOrder: integer("sort_order").notNull(),
    title: text("title").notNull(),
    fullName: text("full_name").notNull(),
    relationPrefix: text("relation_prefix").notNull(),
    relationName: text("relation_name").notNull(),
    cnic: text("cnic").notNull(),
    address: text("address").notNull(),
    hasAttorney: boolean("has_attorney").default(false).notNull(),
    attorneyName: text("attorney_name"),
    attorneyRelationPrefix: text("attorney_relation_prefix"),
    attorneyRelationName: text("attorney_relation_name"),
    attorneyCnic: text("attorney_cnic"),
    attorneyAddress: text("attorney_address"),
    attorneyProofPath: text("attorney_proof_path"),
    attorneyProofMimeType: text("attorney_proof_mime_type"),
    attorneyProofFileName: text("attorney_proof_file_name"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("unit_transfer_assignors_transfer_client_idx").on(
      table.transferId,
      table.clientId,
    ),
    uniqueIndex("unit_transfer_assignors_transfer_sort_idx").on(
      table.transferId,
      table.sortOrder,
    ),
    index("unit_transfer_assignors_client_id_idx").on(table.clientId),
  ],
);
