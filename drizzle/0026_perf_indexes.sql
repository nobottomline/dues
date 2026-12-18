CREATE INDEX `entries_pending_account_idx` ON `entries` (`account_id`,`occurred_on`) WHERE "entries"."state" = 'pending';--> statement-breakpoint
CREATE INDEX `entries_manual_account_idx` ON `entries` (`account_id`,`occurred_on`) WHERE "entries"."fingerprint" glob 'manual:*';--> statement-breakpoint
CREATE INDEX `entries_currency_occurred_idx` ON `entries` (`currency`,`occurred_on`);--> statement-breakpoint
CREATE INDEX `entries_merchant_currency_idx` ON `entries` (`merchant_currency`,`occurred_on`) WHERE "entries"."merchant_currency" is not null;--> statement-breakpoint
CREATE INDEX `payments_counted_paid_idx` ON `payments` (`status`,`paid_on`) WHERE "payments"."duplicate_of_id" is null;--> statement-breakpoint
CREATE INDEX `payments_currency_paid_idx` ON `payments` (`currency`,`paid_on`);--> statement-breakpoint
CREATE INDEX `payments_face_currency_idx` ON `payments` (`face_currency`,`paid_on`) WHERE "payments"."face_currency" is not null;