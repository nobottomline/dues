CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text,
	`name` text,
	`parent_id` text,
	`kind` text NOT NULL,
	`archived_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `entries` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`method_id` text,
	`occurred_on` text NOT NULL,
	`occurred_at` text,
	`posted_on` text,
	`state` text DEFAULT 'posted' NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`merchant_minor` integer,
	`merchant_currency` text,
	`description` text NOT NULL,
	`counterparty` text,
	`mcc` text,
	`bank_category` text,
	`bank_ref` text,
	`cashback_minor` integer,
	`payee` text,
	`note` text,
	`import_id` text,
	`fingerprint` text NOT NULL,
	`raw` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `money_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`method_id`) REFERENCES `payment_methods`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`import_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entries_account_fingerprint_unique` ON `entries` (`account_id`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `entries_occurred_idx` ON `entries` (`occurred_on`);--> statement-breakpoint
CREATE TABLE `import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`format` text NOT NULL,
	`file_name` text,
	`file_hash` text NOT NULL,
	`account_id` text,
	`period_from` text,
	`period_to` text,
	`rows_total` integer NOT NULL,
	`rows_new` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `money_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_batches_file_unique` ON `import_batches` (`file_hash`,`account_id`);--> statement-breakpoint
CREATE TABLE `money_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'current' NOT NULL,
	`institution` text,
	`currency` text NOT NULL,
	`identifiers` text DEFAULT '[]' NOT NULL,
	`archived_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rules` (
	`id` text PRIMARY KEY NOT NULL,
	`field` text DEFAULT 'text' NOT NULL,
	`op` text DEFAULT 'contains' NOT NULL,
	`value` text NOT NULL,
	`direction` text DEFAULT 'any' NOT NULL,
	`purpose` text,
	`category_id` text,
	`party_id` text,
	`payee` text,
	`priority` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `splits` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`purpose` text NOT NULL,
	`category_id` text,
	`party_id` text,
	`transfer_group` text,
	`payment_id` text,
	`manual` integer DEFAULT false NOT NULL,
	`rule_id` text,
	`note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `splits_entry_idx` ON `splits` (`entry_id`);--> statement-breakpoint
CREATE INDEX `splits_transfer_idx` ON `splits` (`transfer_group`);--> statement-breakpoint
CREATE UNIQUE INDEX `splits_payment_unique` ON `splits` (`payment_id`) WHERE "splits"."payment_id" is not null;--> statement-breakpoint
ALTER TABLE `payment_methods` ADD `account_id` text REFERENCES money_accounts(id);