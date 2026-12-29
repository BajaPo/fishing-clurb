ALTER TABLE "rental_items" ADD COLUMN "buy_more" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "rental_items" SET "buy_more" = true WHERE "name" = 'Fishing kit';
--> statement-breakpoint
UPDATE "spots" SET "admin_notes" = replace("admin_notes",
  '- Ask the refuge whether a hosted group outing needs a permit.',
  '- Done: the refuge cleared the club for April 2027 (told to us by the owner).')
WHERE "name" = 'Cash Lake, Patuxent Research Refuge';
--> statement-breakpoint
-- February draft with a placeholder date. A brand new database gets it from starter.ts instead.
INSERT INTO "outings" ("id", "title", "starts_at", "ends_at", "spot_id", "audience", "fish_capacity", "total_capacity", "status")
SELECT substr(md5(random()::text), 1, 8), 'Lake Artemesia (DATE TO CONFIRM)',
  '2027-02-27 10:00 America/New_York', '2027-02-27 14:00 America/New_York', "id", 'public', 10, 20, 'draft'
FROM "spots" WHERE "name" = 'Lake Artemesia' ORDER BY "id" LIMIT 1;
