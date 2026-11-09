CREATE TYPE "public"."report_kind" AS ENUM('DAY', 'WEEK', 'MONTH');--> statement-breakpoint
CREATE TABLE "report_snapshots" (
	"kind" "report_kind" NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_snapshots_kind_period_start_pk" PRIMARY KEY("kind","period_start")
);
