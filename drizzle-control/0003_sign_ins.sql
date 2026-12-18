CREATE TABLE `passkey_details` (
	`passkey_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_user_agent` text,
	`created_client` text,
	`user_handle` text,
	`last_used_at` text,
	`last_used_user_agent` text,
	`last_used_client` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `passkey_details_user_idx` ON `passkey_details` (`user_id`);--> statement-breakpoint
CREATE TABLE `session_details` (
	`session_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`method` text,
	`passkey_id` text,
	`client` text,
	`last_seen_at` text,
	`last_ip` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `session_details_user_idx` ON `session_details` (`user_id`);