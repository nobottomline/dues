ALTER TABLE `budget_amounts` ADD `start_day` integer CONSTRAINT "budget_amounts_start_day" CHECK("start_day" is null or "start_day" between 1 and 31);--> statement-breakpoint
UPDATE `budget_amounts` SET `start_day` = 1 WHERE `amount_minor` IS NULL;
