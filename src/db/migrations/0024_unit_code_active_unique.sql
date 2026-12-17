DROP INDEX IF EXISTS "units_property_unit_code_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "units_property_unit_code_active_idx" ON "units" USING btree ("property_id","unit_code") WHERE "archived_at" is null;
