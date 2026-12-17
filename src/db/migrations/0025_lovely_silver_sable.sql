CREATE TABLE "booking_parties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "booking_parties_sort_order_chk" CHECK ("booking_parties"."sort_order" >= 0 AND "booking_parties"."sort_order" <= 4)
);
--> statement-breakpoint
CREATE TABLE "sale_parties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sale_parties_sort_order_chk" CHECK ("sale_parties"."sort_order" >= 0 AND "sale_parties"."sort_order" <= 4)
);
--> statement-breakpoint
ALTER TABLE "booking_parties" ADD CONSTRAINT "booking_parties_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_parties" ADD CONSTRAINT "booking_parties_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_parties" ADD CONSTRAINT "sale_parties_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_parties" ADD CONSTRAINT "sale_parties_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_parties_booking_client_idx" ON "booking_parties" USING btree ("booking_id","client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "booking_parties_booking_sort_idx" ON "booking_parties" USING btree ("booking_id","sort_order");--> statement-breakpoint
CREATE INDEX "booking_parties_client_id_idx" ON "booking_parties" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_parties_sale_client_idx" ON "sale_parties" USING btree ("sale_id","client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_parties_sale_sort_idx" ON "sale_parties" USING btree ("sale_id","sort_order");--> statement-breakpoint
CREATE INDEX "sale_parties_client_id_idx" ON "sale_parties" USING btree ("client_id");--> statement-breakpoint
INSERT INTO "booking_parties" ("booking_id", "client_id", "sort_order")
SELECT "id", "client_id", 0 FROM "bookings"
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "sale_parties" ("sale_id", "client_id", "sort_order")
SELECT "id", "client_id", 0 FROM "sales"
ON CONFLICT DO NOTHING;