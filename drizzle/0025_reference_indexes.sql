DROP INDEX `entries_occurred_idx`;--> statement-breakpoint
CREATE INDEX `entries_budget_idx` ON `entries` (`budget_id`) WHERE "entries"."budget_id" is not null;--> statement-breakpoint
CREATE INDEX `entries_hand_method_idx` ON `entries` (`hand_method_id`) WHERE "entries"."hand_method_id" is not null;--> statement-breakpoint
DROP INDEX `payments_paid_idx`;--> statement-breakpoint
CREATE INDEX `payments_order_idx` ON `payments` (`paid_on`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `payments_reimburse_idx` ON `payments` (`reimburse_by_id`) WHERE "payments"."reimburse_by_id" is not null;--> statement-breakpoint
CREATE INDEX `payments_duplicate_idx` ON `payments` (`duplicate_of_id`) WHERE "payments"."duplicate_of_id" is not null;--> statement-breakpoint
CREATE INDEX `payments_budget_idx` ON `payments` (`budget_id`) WHERE "payments"."budget_id" is not null;--> statement-breakpoint
CREATE INDEX `payments_method_idx` ON `payments` (`method_id`) WHERE "payments"."method_id" is not null;--> statement-breakpoint
DROP INDEX `splits_transfer_idx`;--> statement-breakpoint
CREATE INDEX `splits_party_idx` ON `splits` (`party_id`) WHERE "splits"."party_id" is not null;--> statement-breakpoint
CREATE INDEX `splits_transfer_idx` ON `splits` (`transfer_group`) WHERE "splits"."transfer_group" is not null;--> statement-breakpoint
CREATE INDEX `idempotency_keys_created_idx` ON `idempotency_keys` (`created_at`);--> statement-breakpoint
CREATE INDEX `share_link_events_link_last_idx` ON `share_link_events` (`link_id`,`last_at`);--> statement-breakpoint
CREATE INDEX `share_link_events_address_idx` ON `share_link_events` (`last_at`) WHERE "share_link_events"."ip" is not null or "share_link_events"."user_agent" is not null;