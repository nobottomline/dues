CREATE TABLE `claim_split_lines` (
	`claim_id` text NOT NULL,
	`split_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	PRIMARY KEY(`claim_id`, `split_id`),
	FOREIGN KEY (`claim_id`) REFERENCES `claims`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`split_id`) REFERENCES `splits`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `claim_split_lines_split_unique` ON `claim_split_lines` (`split_id`);--> statement-breakpoint
ALTER TABLE `splits` ADD `reimburse_by_id` text REFERENCES parties(id);