DO $$ BEGIN
 CREATE TYPE "public"."provider" AS ENUM('cloud_api', 'evolution', 'meta', 'tiktok');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DROP INDEX IF EXISTS "chconn_channel_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "conv_chid_channel_idx";--> statement-breakpoint
ALTER TABLE "channel_connections" ADD COLUMN "provider" "provider" DEFAULT 'cloud_api' NOT NULL;--> statement-breakpoint
ALTER TABLE "channel_connections" ADD COLUMN "label" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "channel_connections" ADD COLUMN "identity_key" text;--> statement-breakpoint
ALTER TABLE "channel_connections" ADD COLUMN "flow_id" uuid;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "connection_id" uuid;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "channel_connections" ADD CONSTRAINT "channel_connections_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "public"."flows"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "conversations" ADD CONSTRAINT "conversations_connection_id_channel_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."channel_connections"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "chconn_identity_idx" ON "channel_connections" USING btree ("identity_key");--> statement-breakpoint
UPDATE "channel_connections" SET "provider" = CASE "channel" WHEN 'whatsapp' THEN 'cloud_api'::"provider" WHEN 'tiktok' THEN 'tiktok'::"provider" ELSE 'meta'::"provider" END;
--> statement-breakpoint
UPDATE "channel_connections" SET "label" = "channel"::text WHERE "label" = '';
--> statement-breakpoint
UPDATE "conversations" c SET "connection_id" = (SELECT cc.id FROM "channel_connections" cc WHERE cc.channel = c.channel LIMIT 1);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "conv_chid_conn_idx" ON "conversations" USING btree ("channel_identity_id","connection_id");