DROP INDEX IF EXISTS "users_email_idx";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_idx" ON "users" USING btree ("email") WHERE "users"."deleted_at" IS NULL;