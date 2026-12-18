CREATE INDEX `entries_import_idx` ON `entries` (`import_id`);--> statement-breakpoint
CREATE INDEX `entries_order_idx` ON `entries` (`occurred_on`, coalesce(`occurred_at`, ''), `created_at`, `id`);