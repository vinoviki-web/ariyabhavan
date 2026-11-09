CREATE TYPE "public"."allocation_end" AS ENUM('COMPLETED', 'RELEASED', 'MOVED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."placement" AS ENUM('WHOLE', 'A', 'B');--> statement-breakpoint
CREATE TYPE "public"."token_source" AS ENUM('WHATSAPP', 'WALKIN', 'OFFLINE');--> statement-breakpoint
CREATE TYPE "public"."token_status" AS ENUM('WAITING', 'HELD', 'ARRIVED', 'SEATED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_id" uuid NOT NULL,
	"table_id" integer NOT NULL,
	"placement" "placement" NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" uuid,
	"end_reason" "allocation_end"
);
--> statement-breakpoint
CREATE TABLE "daily_counters" (
	"business_date" date PRIMARY KEY NOT NULL,
	"last_number" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "floor_meta" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suggestion_rejections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_id" uuid NOT NULL,
	"table_id" integer NOT NULL,
	"reason" text NOT NULL,
	"floor_version" bigint NOT NULL,
	"rejected_by" uuid,
	"rejected_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"number" integer NOT NULL,
	"phone" text NOT NULL,
	"name" text,
	"party_size" integer NOT NULL,
	"sharing" boolean NOT NULL,
	"source" "token_source" NOT NULL,
	"status" "token_status" DEFAULT 'WAITING' NOT NULL,
	"queued_at" timestamp with time zone NOT NULL,
	"paper_ref" text,
	"arrived_at" timestamp with time zone,
	"arrived_by" uuid,
	"seated_at" timestamp with time zone,
	"seated_by" uuid,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "party_size_positive" CHECK ("tokens"."party_size" >= 1)
);
--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD COLUMN "manual_occupied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD COLUMN "manual_occupied_by" uuid;--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD COLUMN "reserved_for_token_id" uuid;--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD COLUMN "reserved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD COLUMN "reserved_by" uuid;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_token_id_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_table_id_restaurant_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."restaurant_tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_created_by_staff_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_ended_by_staff_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestion_rejections" ADD CONSTRAINT "suggestion_rejections_token_id_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestion_rejections" ADD CONSTRAINT "suggestion_rejections_table_id_restaurant_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."restaurant_tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestion_rejections" ADD CONSTRAINT "suggestion_rejections_rejected_by_staff_users_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_arrived_by_staff_users_id_fk" FOREIGN KEY ("arrived_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_seated_by_staff_users_id_fk" FOREIGN KEY ("seated_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_cancelled_by_staff_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_created_by_staff_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "allocations_active_seat_uq" ON "allocations" USING btree ("table_id","placement") WHERE "allocations"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "allocations_token_idx" ON "allocations" USING btree ("token_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tokens_day_number_uq" ON "tokens" USING btree ("business_date","number");--> statement-breakpoint
CREATE UNIQUE INDEX "tokens_active_phone_uq" ON "tokens" USING btree ("phone") WHERE "tokens"."status" in ('WAITING', 'HELD', 'ARRIVED', 'SEATED');--> statement-breakpoint
CREATE INDEX "tokens_status_idx" ON "tokens" USING btree ("status");--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_manual_occupied_by_staff_users_id_fk" FOREIGN KEY ("manual_occupied_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_reserved_for_token_id_tokens_id_fk" FOREIGN KEY ("reserved_for_token_id") REFERENCES "public"."tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_reserved_by_staff_users_id_fk" FOREIGN KEY ("reserved_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;