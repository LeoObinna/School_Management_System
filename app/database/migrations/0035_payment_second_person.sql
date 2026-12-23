-- Security audit (December 2026): the person who records a large cash
-- payment may not also confirm it. `recorded_by_id` says who entered the
-- payment; `needs_second_person` is set when it was recorded as cash
-- above the limit (₦200,000, judged on the whole counter payment, so a
-- family payment split across several bills is judged as one). Owner
-- and admin are exempt. Older payments keep both empty.
ALTER TABLE `payments` ADD COLUMN `recorded_by_id` text REFERENCES `users`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE `payments` ADD COLUMN `needs_second_person` integer NOT NULL DEFAULT 0;
