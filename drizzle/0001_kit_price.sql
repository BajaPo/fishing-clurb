-- The owner's price ($15) and the low end of "5 to 10 available".
-- Only touches the starter kit if nobody has edited it in admin.
UPDATE "rental_items" SET "price_cents" = 1500, "quantity" = 5, "active" = true
WHERE "name" = 'Fishing kit' AND "price_cents" IS NULL AND "quantity" = 0 AND "active" = false;
