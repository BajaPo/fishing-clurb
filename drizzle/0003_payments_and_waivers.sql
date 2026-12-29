CREATE TABLE "payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"rsvp_id" integer NOT NULL,
	"method" text NOT NULL,
	"order_id" text,
	"link_id" text,
	"url" text,
	"amount_cents" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"checked_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_order_id_unique" UNIQUE("order_id")
);
--> statement-breakpoint
CREATE TABLE "waiver_signatures" (
	"id" serial PRIMARY KEY NOT NULL,
	"attendee_id" integer,
	"outing_id" text,
	"event" text NOT NULL,
	"role" text NOT NULL,
	"guest_name" text NOT NULL,
	"signer_name" text NOT NULL,
	"signer_email" text NOT NULL,
	"emergency_name" text NOT NULL,
	"emergency_phone" text NOT NULL,
	"staying_adult" text DEFAULT '' NOT NULL,
	"signature" text NOT NULL,
	"photos_ok" boolean NOT NULL,
	"waiver_version" integer NOT NULL,
	"waiver_text" text NOT NULL,
	"signed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "waiver_signatures_attendee_id_unique" UNIQUE("attendee_id")
);
--> statement-breakpoint
DROP INDEX "rsvps_one_active_per_email";--> statement-breakpoint
ALTER TABLE "attendees" ADD COLUMN "is_adult" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "attendees" ADD COLUMN "sign_token" text DEFAULT gen_random_uuid()::text NOT NULL;--> statement-breakpoint
ALTER TABLE "rsvps" ADD COLUMN "payment_due" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_rsvp_id_rsvps_id_fk" FOREIGN KEY ("rsvp_id") REFERENCES "public"."rsvps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiver_signatures" ADD CONSTRAINT "waiver_signatures_attendee_id_attendees_id_fk" FOREIGN KEY ("attendee_id") REFERENCES "public"."attendees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiver_signatures" ADD CONSTRAINT "waiver_signatures_outing_id_outings_id_fk" FOREIGN KEY ("outing_id") REFERENCES "public"."outings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_rsvp" ON "payments" USING btree ("rsvp_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rsvps_one_active_per_email" ON "rsvps" USING btree ("outing_id","email") WHERE status in ('confirmed','awaiting_payment','waitlisted','offered');--> statement-breakpoint
ALTER TABLE "attendees" ADD CONSTRAINT "attendees_sign_token_unique" UNIQUE("sign_token");--> statement-breakpoint
UPDATE "outings" SET "title" = 'Lake Artemesia winter outing' WHERE "title" = 'Lake Artemesia (DATE TO CONFIRM)' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "spots" SET "admin_notes" = replace("admin_notes",
  '- Done: the refuge cleared the club for April 2027 (told to us by the owner).',
  '- Done: the refuge cleared the club for April 2027, and the owner confirmed April 10.')
WHERE "name" = 'Cash Lake, Patuxent Research Refuge';
--> statement-breakpoint
UPDATE "attendees" SET "is_adult" = false WHERE NOT "is_16_plus";
