ALTER TYPE "public"."audit_action" ADD VALUE 'RESERVATION_PAYMENT_RECORD';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'RESERVATION_PAYMENT_VOID';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DOWN_PAYMENT_ADJUST';--> statement-breakpoint
CREATE TABLE "reservation_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reservation_id" uuid NOT NULL,
	"receipt_no" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" "payment_method" NOT NULL,
	"cheque_no" text,
	"bank" text,
	"reference" text,
	"paid_at" timestamp DEFAULT now() NOT NULL,
	"notes" text,
	"received_by" text,
	"is_voided" boolean DEFAULT false NOT NULL,
	"voided_at" timestamp,
	"voided_reason" text,
	"voided_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "target_down_payment" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD CONSTRAINT "reservation_payments_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD CONSTRAINT "reservation_payments_received_by_user_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD CONSTRAINT "reservation_payments_voided_by_user_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reservation_payments_receipt_no_idx" ON "reservation_payments" USING btree ("receipt_no");--> statement-breakpoint
CREATE INDEX "reservation_payments_reservation_id_idx" ON "reservation_payments" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "reservation_payments_paid_at_idx" ON "reservation_payments" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "reservation_payments_is_voided_idx" ON "reservation_payments" USING btree ("is_voided");--> statement-breakpoint
INSERT INTO "reservation_payments" ("reservation_id", "receipt_no", "amount", "method", "cheque_no", "bank", "reference", "paid_at", "notes", "received_by", "created_at", "updated_at")
SELECT
  r."id",
  COALESCE(NULLIF(r."token_receipt_no", ''), 'SM-TOK-LEGACY-' || LEFT(r."id"::text, 8)),
  r."token_amount",
  COALESCE(r."token_payment_method", 'CASH'::"payment_method"),
  r."token_cheque_no",
  r."token_bank",
  r."token_reference",
  COALESCE(r."token_paid_at", r."created_at"),
  r."notes",
  r."created_by",
  r."created_at",
  r."updated_at"
FROM "reservations" r
WHERE r."token_amount" > 0
ON CONFLICT ("receipt_no") DO NOTHING;