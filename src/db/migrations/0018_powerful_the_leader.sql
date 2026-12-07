CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_expires_at_idx" ON "session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "units_sold_at_idx" ON "units" USING btree ("sold_at");--> statement-breakpoint
CREATE INDEX "audit_log_entity_created_at_idx" ON "audit_log" USING btree ("entity","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_action_created_at_idx" ON "audit_log" USING btree ("action","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_one_active_per_unit_idx" ON "bookings" USING btree ("unit_id") WHERE "bookings"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "installments_status_due_date_idx" ON "installments" USING btree ("status","due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_idempotency_key_idx" ON "payments" USING btree ("idempotency_key") WHERE "payments"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "reservations_status_expires_at_idx" ON "reservations" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reservations_one_active_per_unit_idx" ON "reservations" USING btree ("unit_id") WHERE "reservations"."status" = 'ACTIVE';--> statement-breakpoint
CREATE UNIQUE INDEX "sales_one_active_per_unit_idx" ON "sales" USING btree ("unit_id") WHERE "sales"."status" = 'ACTIVE';