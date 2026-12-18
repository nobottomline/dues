ALTER TABLE `entries` ADD `from_manual` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `hand_description` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `hand_payee` text;