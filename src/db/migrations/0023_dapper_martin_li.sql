CREATE TYPE "public"."commission_status" AS ENUM('PENDING', 'PARTIAL', 'PAID', 'RECOVERED', 'CANCELLED');--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'COMMISSION_CREATE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'COMMISSION_PAYOUT';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'COMMISSION_VOID';--> statement-breakpoint
CREATE TABLE "commission_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"commission_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" "payment_method" NOT NULL,
	"receipt_no" text,
	"cheque_no" text,
	"bank" text,
	"paid_at" timestamp DEFAULT now() NOT NULL,
	"proof_path" text,
	"proof_mime_type" text,
	"proof_uploaded_at" timestamp,
	"notes" text,
	"paid_by" text,
	"is_voided" boolean DEFAULT false NOT NULL,
	"voided_at" timestamp,
	"voided_reason" text,
	"voided_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"broker_name" text NOT NULL,
	"broker_cnic" text NOT NULL,
	"broker_phone" text NOT NULL,
	"commission_type" "discount_type" DEFAULT 'PERCENT' NOT NULL,
	"commission_input_value" numeric(14, 2) NOT NULL,
	"commission_amount" numeric(14, 2) NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"recovered_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" "commission_status" DEFAULT 'PENDING' NOT NULL,
	"notes" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "buybacks" ADD COLUMN "gross_buyback_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "buybacks" ADD COLUMN "commission_deducted" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "commission_deducted" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_commission_id_commissions_id_fk" FOREIGN KEY ("commission_id") REFERENCES "public"."commissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_paid_by_user_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_voided_by_user_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_payments_commission_id_idx" ON "commission_payments" USING btree ("commission_id");--> statement-breakpoint
CREATE INDEX "commission_payments_paid_at_idx" ON "commission_payments" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "commission_payments_is_voided_idx" ON "commission_payments" USING btree ("is_voided");--> statement-breakpoint
CREATE UNIQUE INDEX "commissions_booking_id_idx" ON "commissions" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "commissions_unit_id_idx" ON "commissions" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "commissions_broker_cnic_idx" ON "commissions" USING btree ("broker_cnic");--> statement-breakpoint
CREATE INDEX "commissions_status_idx" ON "commissions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "commissions_created_at_idx" ON "commissions" USING btree ("created_at");