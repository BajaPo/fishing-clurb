CREATE TABLE "attendee_rentals" (
	"attendee_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"price_cents" integer NOT NULL,
	CONSTRAINT "attendee_rentals_attendee_id_item_id_pk" PRIMARY KEY("attendee_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "attendees" (
	"id" serial PRIMARY KEY NOT NULL,
	"rsvp_id" integer NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"activity" text NOT NULL,
	"is_16_plus" boolean NOT NULL,
	"license" text,
	"gear" text,
	"wants_help" boolean DEFAULT false NOT NULL,
	"checked_in_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "emails" (
	"id" serial PRIMARY KEY NOT NULL,
	"dedupe_key" text NOT NULL,
	"to" text NOT NULL,
	"subject" text NOT NULL,
	"html" text NOT NULL,
	"text" text NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unsubscribe_url" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"claimed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emails_dedupe_key_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "login_tokens" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outings" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"spot_id" integer NOT NULL,
	"audience" text DEFAULT 'public' NOT NULL,
	"group_name" text DEFAULT '' NOT NULL,
	"invite_code" text DEFAULT '' NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"target_species" text DEFAULT '' NOT NULL,
	"trout_target" boolean DEFAULT false NOT NULL,
	"what_to_bring" text DEFAULT '' NOT NULL,
	"meeting_notes" text DEFAULT '' NOT NULL,
	"fish_capacity" integer NOT NULL,
	"total_capacity" integer NOT NULL,
	"waitlist_enabled" boolean DEFAULT true NOT NULL,
	"license_mode" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"closed_override_for" text DEFAULT '' NOT NULL,
	"pending_notice" text,
	"notice_version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"resets_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rental_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"price_cents" integer,
	"quantity" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rsvps" (
	"id" serial PRIMARY KEY NOT NULL,
	"outing_id" text NOT NULL,
	"token" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"offer_expires_at" timestamp with time zone,
	"waiver_version" integer,
	"waiver_accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rsvps_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spots" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"county" text DEFAULT '' NOT NULL,
	"map_url" text DEFAULT '' NOT NULL,
	"water_type" text NOT NULL,
	"seating" text NOT NULL,
	"seating_notes" text DEFAULT '' NOT NULL,
	"parking_notes" text DEFAULT '' NOT NULL,
	"access_notes" text DEFAULT '' NOT NULL,
	"season_start" text DEFAULT '' NOT NULL,
	"season_end" text DEFAULT '' NOT NULL,
	"opens_at" text DEFAULT '' NOT NULL,
	"closes_at" text DEFAULT '' NOT NULL,
	"rules" text DEFAULT '' NOT NULL,
	"rules_url" text DEFAULT '' NOT NULL,
	"admin_notes" text DEFAULT '' NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"last_verified" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscribers" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"topics" text[] NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscribers_email_unique" UNIQUE("email"),
	CONSTRAINT "subscribers_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "attendee_rentals" ADD CONSTRAINT "attendee_rentals_attendee_id_attendees_id_fk" FOREIGN KEY ("attendee_id") REFERENCES "public"."attendees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendee_rentals" ADD CONSTRAINT "attendee_rentals_item_id_rental_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."rental_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendees" ADD CONSTRAINT "attendees_rsvp_id_rsvps_id_fk" FOREIGN KEY ("rsvp_id") REFERENCES "public"."rsvps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outings" ADD CONSTRAINT "outings_spot_id_spots_id_fk" FOREIGN KEY ("spot_id") REFERENCES "public"."spots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rsvps" ADD CONSTRAINT "rsvps_outing_id_outings_id_fk" FOREIGN KEY ("outing_id") REFERENCES "public"."outings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendees_rsvp" ON "attendees" USING btree ("rsvp_id");--> statement-breakpoint
CREATE INDEX "emails_status" ON "emails" USING btree ("status");--> statement-breakpoint
CREATE INDEX "outings_starts_at" ON "outings" USING btree ("starts_at");--> statement-breakpoint
CREATE INDEX "rsvps_outing" ON "rsvps" USING btree ("outing_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rsvps_one_active_per_email" ON "rsvps" USING btree ("outing_id","email") WHERE status in ('confirmed','waitlisted','offered');