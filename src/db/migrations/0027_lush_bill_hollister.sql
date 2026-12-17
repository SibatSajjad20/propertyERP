CREATE TYPE "public"."biometric_finger" AS ENUM('RIGHT_THUMB', 'LEFT_THUMB', 'RIGHT_INDEX', 'LEFT_INDEX');--> statement-breakpoint
CREATE TYPE "public"."biometric_verification_purpose" AS ENUM('DOCUMENT_APPROVAL', 'BOOKING_RETURN', 'BUYBACK', 'TRANSFER_APPROVAL', 'TRANSFER_COMPLETION', 'RESERVATION_CANCEL', 'IDENTITY_CHECK');--> statement-breakpoint
CREATE TYPE "public"."biometric_verification_status" AS ENUM('CHALLENGE', 'VERIFIED', 'CONSUMED', 'OVERRIDDEN', 'FAILED', 'EXPIRED');--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'BIOMETRIC_ENROLL';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'BIOMETRIC_REVOKE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'BIOMETRIC_VERIFY';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'BIOMETRIC_VERIFY_FAIL';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'BIOMETRIC_OVERRIDE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DOCUMENT_APPROVE';--> statement-breakpoint
CREATE TABLE "biometric_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"biometric_id" uuid,
	"purpose" "biometric_verification_purpose" NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"status" "biometric_verification_status" DEFAULT 'CHALLENGE' NOT NULL,
	"challenge_nonce" text NOT NULL,
	"challenge_expires_at" timestamp NOT NULL,
	"verified_expires_at" timestamp,
	"consumed_at" timestamp,
	"consumed_by_action" text,
	"matched_finger" "biometric_finger",
	"match_score" integer,
	"match_threshold" integer NOT NULL,
	"probe_quality" integer,
	"probe_nfiq" integer,
	"probe_template_sha256" text,
	"device_serial" text,
	"override_reason" text,
	"failure_reason" text,
	"initiated_by" text NOT NULL,
	"verified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_biometrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_type" "document_owner_type" DEFAULT 'CLIENT' NOT NULL,
	"client_id" uuid NOT NULL,
	"kin_id" uuid,
	"finger_position" "biometric_finger" NOT NULL,
	"template_format" text DEFAULT 'ISO_19794_2' NOT NULL,
	"template_encrypted" text NOT NULL,
	"template_sha256" text NOT NULL,
	"quality_score" integer NOT NULL,
	"nfiq" integer NOT NULL,
	"image_width" integer,
	"image_height" integer,
	"device_serial" text NOT NULL,
	"document_id" uuid,
	"enrolled_by" text,
	"enrolled_at" timestamp DEFAULT now() NOT NULL,
	"revoked_at" timestamp,
	"revoked_by" text,
	"revoke_reason" text
);
--> statement-breakpoint
CREATE TABLE "client_document_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"kin_id" uuid,
	"verification_id" uuid,
	"approval_method" text NOT NULL,
	"override_reason" text,
	"notes" text,
	"document_snapshot" jsonb NOT NULL,
	"approved_by" text NOT NULL,
	"approved_at" timestamp DEFAULT now() NOT NULL,
	"superseded_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "biometric_verifications" ADD CONSTRAINT "biometric_verifications_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biometric_verifications" ADD CONSTRAINT "biometric_verifications_biometric_id_client_biometrics_id_fk" FOREIGN KEY ("biometric_id") REFERENCES "public"."client_biometrics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biometric_verifications" ADD CONSTRAINT "biometric_verifications_initiated_by_user_id_fk" FOREIGN KEY ("initiated_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_biometrics" ADD CONSTRAINT "client_biometrics_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_biometrics" ADD CONSTRAINT "client_biometrics_kin_id_next_of_kin_id_fk" FOREIGN KEY ("kin_id") REFERENCES "public"."next_of_kin"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_biometrics" ADD CONSTRAINT "client_biometrics_document_id_client_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."client_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_biometrics" ADD CONSTRAINT "client_biometrics_enrolled_by_user_id_fk" FOREIGN KEY ("enrolled_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_biometrics" ADD CONSTRAINT "client_biometrics_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_document_approvals" ADD CONSTRAINT "client_document_approvals_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_document_approvals" ADD CONSTRAINT "client_document_approvals_kin_id_next_of_kin_id_fk" FOREIGN KEY ("kin_id") REFERENCES "public"."next_of_kin"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_document_approvals" ADD CONSTRAINT "client_document_approvals_verification_id_biometric_verifications_id_fk" FOREIGN KEY ("verification_id") REFERENCES "public"."biometric_verifications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_document_approvals" ADD CONSTRAINT "client_document_approvals_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "biometric_verifications_lookup_idx" ON "biometric_verifications" USING btree ("client_id","purpose","entity_id","status");--> statement-breakpoint
CREATE INDEX "biometric_verifications_initiator_idx" ON "biometric_verifications" USING btree ("initiated_by","created_at");--> statement-breakpoint
CREATE INDEX "biometric_verifications_probe_sha_idx" ON "biometric_verifications" USING btree ("probe_template_sha256");--> statement-breakpoint
CREATE INDEX "client_biometrics_client_active_idx" ON "client_biometrics" USING btree ("client_id","revoked_at");--> statement-breakpoint
CREATE INDEX "client_biometrics_kin_active_idx" ON "client_biometrics" USING btree ("kin_id","revoked_at");--> statement-breakpoint
CREATE INDEX "client_biometrics_sha256_idx" ON "client_biometrics" USING btree ("template_sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "client_biometrics_active_client_finger_idx" ON "client_biometrics" USING btree ("client_id","finger_position") WHERE "client_biometrics"."revoked_at" IS NULL AND "client_biometrics"."owner_type" = 'CLIENT';--> statement-breakpoint
CREATE UNIQUE INDEX "client_biometrics_active_kin_finger_idx" ON "client_biometrics" USING btree ("kin_id","finger_position") WHERE "client_biometrics"."revoked_at" IS NULL AND "client_biometrics"."owner_type" = 'KIN';--> statement-breakpoint
CREATE INDEX "client_document_approvals_client_idx" ON "client_document_approvals" USING btree ("client_id","superseded_at");