CREATE TYPE "public"."transfer_request_status" AS ENUM('PENDING_APPROVAL', 'APPROVED', 'SIGNED_UPLOADED', 'COMPLETED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'TRANSFER_CREATE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'TRANSFER_APPROVE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'TRANSFER_REJECT';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'TRANSFER_CANCEL';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'TRANSFER_UPLOAD';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'TRANSFER_COMPLETE';--> statement-breakpoint
ALTER TYPE "public"."payment_category" ADD VALUE 'TRANSFER_FEE';--> statement-breakpoint
CREATE TABLE "unit_transfer_assignors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transfer_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	"title" text NOT NULL,
	"full_name" text NOT NULL,
	"relation_prefix" text NOT NULL,
	"relation_name" text NOT NULL,
	"cnic" text NOT NULL,
	"address" text NOT NULL,
	"has_attorney" boolean DEFAULT false NOT NULL,
	"attorney_name" text,
	"attorney_relation_prefix" text,
	"attorney_relation_name" text,
	"attorney_cnic" text,
	"attorney_address" text,
	"attorney_proof_path" text,
	"attorney_proof_mime_type" text,
	"attorney_proof_file_name" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "unit_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transfer_no" text NOT NULL,
	"unit_id" uuid NOT NULL,
	"booking_id" uuid,
	"sale_id" uuid,
	"from_client_id" uuid NOT NULL,
	"to_client_id" uuid NOT NULL,
	"status" "transfer_request_status" DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"unit_code_snapshot" text NOT NULL,
	"floor_name_snapshot" text NOT NULL,
	"category_name_snapshot" text NOT NULL,
	"original_agreement_no" text,
	"original_agreement_date" timestamp,
	"fee_amount_pkr" numeric(14, 2) NOT NULL,
	"fee_waiver_reason" text,
	"fee_method" "payment_method",
	"fee_cheque_no" text,
	"fee_bank" text,
	"fee_reference" text,
	"fee_paid_at" timestamp,
	"fee_proof_path" text,
	"fee_proof_mime_type" text,
	"fee_receipt_no" text,
	"fee_payment_id" uuid,
	"frozen_list_price_pkr" numeric(14, 2),
	"frozen_net_price_pkr" numeric(14, 2),
	"frozen_paid_total_pkr" numeric(14, 2),
	"frozen_balance_pkr" numeric(14, 2),
	"to_title" text NOT NULL,
	"to_full_name" text NOT NULL,
	"to_relation_prefix" text NOT NULL,
	"to_relation_name" text NOT NULL,
	"to_cnic" text NOT NULL,
	"to_address" text NOT NULL,
	"to_has_attorney" boolean DEFAULT false NOT NULL,
	"to_attorney_name" text,
	"to_attorney_relation_prefix" text,
	"to_attorney_relation_name" text,
	"to_attorney_cnic" text,
	"to_attorney_address" text,
	"to_attorney_proof_path" text,
	"to_attorney_proof_mime_type" text,
	"to_attorney_proof_file_name" text,
	"agreement_no" text,
	"agreement_date" timestamp,
	"witness_1_name" text,
	"witness_2_name" text,
	"notes" text,
	"signed_storage_path" text,
	"signed_mime_type" text,
	"signed_file_name" text,
	"signed_uploaded_at" timestamp,
	"signed_uploaded_by" text,
	"previous_signed_storage_path" text,
	"requested_by" text NOT NULL,
	"submitted_at" timestamp DEFAULT now() NOT NULL,
	"approved_by" text,
	"approved_at" timestamp,
	"rejected_by" text,
	"rejected_at" timestamp,
	"rejection_reason" text,
	"cancelled_by" text,
	"cancelled_at" timestamp,
	"cancel_reason" text,
	"completed_by" text,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "transfer_fee_pkr" numeric(14, 2) DEFAULT '150000.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "unit_transfer_assignors" ADD CONSTRAINT "unit_transfer_assignors_transfer_id_unit_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."unit_transfers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfer_assignors" ADD CONSTRAINT "unit_transfer_assignors_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_from_client_id_clients_id_fk" FOREIGN KEY ("from_client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_to_client_id_clients_id_fk" FOREIGN KEY ("to_client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_fee_payment_id_payments_id_fk" FOREIGN KEY ("fee_payment_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_signed_uploaded_by_user_id_fk" FOREIGN KEY ("signed_uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_rejected_by_user_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_cancelled_by_user_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_transfers" ADD CONSTRAINT "unit_transfers_completed_by_user_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "unit_transfer_assignors_transfer_client_idx" ON "unit_transfer_assignors" USING btree ("transfer_id","client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unit_transfer_assignors_transfer_sort_idx" ON "unit_transfer_assignors" USING btree ("transfer_id","sort_order");--> statement-breakpoint
CREATE INDEX "unit_transfer_assignors_client_id_idx" ON "unit_transfer_assignors" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unit_transfers_transfer_no_idx" ON "unit_transfers" USING btree ("transfer_no");--> statement-breakpoint
CREATE UNIQUE INDEX "unit_transfers_agreement_no_idx" ON "unit_transfers" USING btree ("agreement_no") WHERE "unit_transfers"."agreement_no" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "unit_transfers_one_open_per_unit_idx" ON "unit_transfers" USING btree ("unit_id") WHERE "unit_transfers"."status" in ('PENDING_APPROVAL', 'APPROVED', 'SIGNED_UPLOADED');--> statement-breakpoint
CREATE UNIQUE INDEX "unit_transfers_fee_receipt_no_idx" ON "unit_transfers" USING btree ("fee_receipt_no") WHERE "unit_transfers"."fee_receipt_no" is not null;--> statement-breakpoint
CREATE INDEX "unit_transfers_unit_id_idx" ON "unit_transfers" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "unit_transfers_booking_id_idx" ON "unit_transfers" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "unit_transfers_from_client_id_idx" ON "unit_transfers" USING btree ("from_client_id");--> statement-breakpoint
CREATE INDEX "unit_transfers_to_client_id_idx" ON "unit_transfers" USING btree ("to_client_id");--> statement-breakpoint
CREATE INDEX "unit_transfers_status_idx" ON "unit_transfers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "unit_transfers_created_at_idx" ON "unit_transfers" USING btree ("created_at");