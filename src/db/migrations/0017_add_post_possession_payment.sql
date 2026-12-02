ALTER TYPE "public"."installment_type" ADD VALUE IF NOT EXISTS 'POST_POSSESSION';--> statement-breakpoint
ALTER TYPE "public"."payment_category" ADD VALUE IF NOT EXISTS 'POST_POSSESSION' BEFORE 'BALLOON';--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "post_possession_type" "discount_type" DEFAULT 'PERCENT' NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "post_possession_input_value" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "post_possession_amount" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "post_possession_due_date" timestamp;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "import_batches_created_at_idx" ON "import_batches" USING btree ("created_at");