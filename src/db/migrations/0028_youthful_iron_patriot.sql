ALTER TYPE "public"."audit_action" ADD VALUE 'IMPORT_SALE_CORRECT' BEFORE 'PAYMENT_VOID';--> statement-breakpoint
ALTER TYPE "public"."sale_status" ADD VALUE 'CORRECTED';