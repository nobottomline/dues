CREATE INDEX `entries_account_occurred_idx` ON `entries` (`account_id`,`occurred_on`);--> statement-breakpoint
CREATE INDEX `splits_reimburse_idx` ON `splits` (`reimburse_by_id`) WHERE "splits"."reimburse_by_id" is not null;--> statement-breakpoint
CREATE INDEX `splits_share_of_idx` ON `splits` (`share_of`) WHERE "splits"."share_of" is not null;