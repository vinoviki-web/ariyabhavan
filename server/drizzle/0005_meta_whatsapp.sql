ALTER TABLE "customers" ADD COLUMN "template_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "template_consent_by" uuid;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "provider_message_id" text;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "delivery_status" text;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "template_name" text;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_template_consent_by_staff_users_id_fk" FOREIGN KEY ("template_consent_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wa_messages_provider_id_uq" ON "wa_messages" USING btree ("provider_message_id");