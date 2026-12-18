DROP INDEX `entries_account_occurred_idx`;--> statement-breakpoint
CREATE INDEX `accounts_order_idx` ON `accounts` (`service_id`,lower("label"));--> statement-breakpoint
CREATE INDEX `api_tokens_created_idx` ON `api_tokens` (`created_at`);--> statement-breakpoint
CREATE INDEX `api_tokens_maker_idx` ON `api_tokens` (`created_by`) WHERE "api_tokens"."created_by" is not null;--> statement-breakpoint
CREATE INDEX `categories_parent_idx` ON `categories` (`parent_id`) WHERE "categories"."parent_id" is not null;--> statement-breakpoint
CREATE INDEX `claims_order_idx` ON `claims` (`requested_on`,`created_at`);--> statement-breakpoint
CREATE INDEX `import_batches_created_idx` ON `import_batches` (`created_at`);--> statement-breakpoint
CREATE INDEX `paybacks_order_idx` ON `paybacks` (`received_on`,`created_at`);--> statement-breakpoint
CREATE INDEX `payment_methods_label_idx` ON `payment_methods` (lower("label"));--> statement-breakpoint
CREATE INDEX `payments_counted_active_idx` ON `payments` (`status`,`from_balance`,`paid_on`) WHERE "payments"."duplicate_of_id" is null;--> statement-breakpoint
CREATE INDEX `payments_reimburse_active_idx` ON `payments` (`status`,`from_balance`,`paid_on`,`created_at`,`id`,`reimburse_by_id`) WHERE "payments"."reimburse_by_id" is not null and "payments"."duplicate_of_id" is null;--> statement-breakpoint
CREATE INDEX `plans_order_idx` ON `plans` (`service_id`,`rank`,`name`);--> statement-breakpoint
CREATE INDEX `rules_order_idx` ON `rules` (`priority`,`created_at`);--> statement-breakpoint
CREATE INDEX `settlements_order_idx` ON `settlements` (`received_on`,`created_at`);--> statement-breakpoint
CREATE INDEX `share_link_events_link_kind_idx` ON `share_link_events` (`link_id`,`kind`,`count`);--> statement-breakpoint
CREATE INDEX `splits_unsorted_idx` ON `splits` (`entry_id`,`transfer_group`) WHERE "splits"."purpose" in ('spend', 'income') and "splits"."category_id" is null and "splits"."payment_id" is null;--> statement-breakpoint
CREATE INDEX `splits_category_entry_idx` ON `splits` (`category_id`,`entry_id`) WHERE "splits"."category_id" is not null;--> statement-breakpoint
CREATE INDEX `splits_non_spend_purpose_idx` ON `splits` (`purpose`,`entry_id`) WHERE "splits"."purpose" != 'spend';--> statement-breakpoint
CREATE INDEX `splits_doubt_review_idx` ON `splits` (`entry_id`,`amount_minor`) WHERE "splits"."match_doubt" = 1 and "splits"."manual" = 0;--> statement-breakpoint
CREATE INDEX `splits_payment_spend_idx` ON `splits` (`payment_id`,`entry_id`) WHERE "splits"."payment_id" is not null and "splits"."purpose" in ('spend', 'subscription', 'fee', 'refund');