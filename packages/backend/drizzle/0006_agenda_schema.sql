CREATE TYPE "public"."appt_status" AS ENUM('pendiente', 'confirmada', 'cancelada', 'realizada', 'no_show');
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "slot_duration_min" integer DEFAULT 30 NOT NULL;
--> statement-breakpoint
ALTER TABLE "appointments" DROP COLUMN IF EXISTS "google_event_id";
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "duration_min" integer DEFAULT 30 NOT NULL;
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "canceled_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "status" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "status" SET DATA TYPE appt_status USING "status"::appt_status;
--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "status" SET DEFAULT 'pendiente';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "agent_availability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"weekday" integer NOT NULL,
	"start_min" integer NOT NULL,
	"end_min" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "materia_abogado" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"materia" "materia" NOT NULL,
	"agent_id" uuid NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_availability" ADD CONSTRAINT "agent_availability_agent_id_users_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "materia_abogado" ADD CONSTRAINT "materia_abogado_agent_id_users_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "avail_agent_idx" ON "agent_availability" USING btree ("agent_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "materia_abogado_idx" ON "materia_abogado" USING btree ("materia","agent_id");
