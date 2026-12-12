ALTER TABLE "payments" ADD COLUMN "proof_path" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "proof_mime_type" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "proof_uploaded_at" timestamp;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD COLUMN "proof_path" text;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD COLUMN "proof_mime_type" text;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD COLUMN "proof_uploaded_at" timestamp;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "proof_path" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "proof_mime_type" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "proof_uploaded_at" timestamp;