DROP INDEX "bookings_one_active_per_unit_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_one_active_per_unit_idx" ON "bookings" USING btree ("unit_id") WHERE "bookings"."status" in ('ACTIVE', 'PENDING_DISCOUNT');
