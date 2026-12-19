ALTER TYPE "public"."audit_action" ADD VALUE 'DISCOUNT_APPROVE' BEFORE 'BOOKING_CANCEL';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DISCOUNT_REJECT' BEFORE 'BOOKING_CANCEL';--> statement-breakpoint
ALTER TYPE "public"."booking_status" ADD VALUE 'PENDING_DISCOUNT' BEFORE 'ACTIVE';