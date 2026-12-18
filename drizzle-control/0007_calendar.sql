CREATE TABLE `calendar_feeds` (
	`user_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`hash` text NOT NULL,
	`amounts` integer DEFAULT false NOT NULL,
	`locale` text DEFAULT 'en' NOT NULL,
	`fingerprint` text,
	`changed_at` text,
	`last_fetched_at` text,
	`last_client` text,
	`issued_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `workspace_id`),
	FOREIGN KEY (`workspace_id`,`user_id`) REFERENCES `memberships`(`workspace_id`,`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_feeds_hash_unique` ON `calendar_feeds` (`hash`);