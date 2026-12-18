CREATE TABLE `__new_share_links` (
	`id` text PRIMARY KEY NOT NULL,
	`claim_id` text NOT NULL,
	`hash` text NOT NULL,
	`expires_at` text,
	`derived` integer DEFAULT false NOT NULL,
	`full` integer DEFAULT false NOT NULL,
	`revoked_at` text,
	`last_opened_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`claim_id`) REFERENCES `claims`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- Links made so far keep their end date and cannot be shown again.
INSERT INTO `__new_share_links`("id", "claim_id", "hash", "expires_at", "derived", "full", "revoked_at", "last_opened_at", "created_at", "updated_at") SELECT "id", "claim_id", "hash", "expires_at", 0, 0, NULL, "last_opened_at", "created_at", "updated_at" FROM `share_links`;--> statement-breakpoint
DROP TABLE `share_links`;--> statement-breakpoint
ALTER TABLE `__new_share_links` RENAME TO `share_links`;--> statement-breakpoint
CREATE UNIQUE INDEX `share_links_hash_unique` ON `share_links` (`hash`);--> statement-breakpoint
CREATE INDEX `share_links_claim_idx` ON `share_links` (`claim_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `share_links_live_unique` ON `share_links` (`claim_id`) WHERE "share_links"."derived" = 1 and "share_links"."revoked_at" is null;--> statement-breakpoint
CREATE TABLE `share_link_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`link_id` text NOT NULL,
	`kind` text NOT NULL,
	`at` text NOT NULL,
	`last_at` text NOT NULL,
	`count` integer DEFAULT 1 NOT NULL,
	`locale` text,
	`device` text,
	`user_agent` text,
	`place` text,
	`ip` text,
	`network` text,
	FOREIGN KEY (`link_id`) REFERENCES `share_links`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `share_link_events_link_idx` ON `share_link_events` (`link_id`,`at`);--> statement-breakpoint
-- Requests are numbered 1, 2, 3… in the order they were made.
ALTER TABLE `claims` ADD `number` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `claims` SET `number` = (SELECT n FROM (SELECT `id`, row_number() OVER (ORDER BY `created_at`, `requested_on`, `id`) AS n FROM `claims`) AS ordered WHERE ordered.`id` = `claims`.`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `claims_number_unique` ON `claims` (`number`);--> statement-breakpoint
ALTER TABLE `parties` ADD `locale` text;--> statement-breakpoint
ALTER TABLE `parties` ADD `payment_details` text;
