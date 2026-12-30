ALTER TABLE `entries` ADD `repeat_days` integer;--> statement-breakpoint
CREATE INDEX `entries_repeat_idx` ON `entries` (`repeat_days`) WHERE "entries"."repeat_days" is not null;