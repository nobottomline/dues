CREATE INDEX `avatars_version_idx` ON `avatars` (`kind`,`owner_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `invites_pending_idx` ON `invites` (`expires_at`,`created_at`) WHERE "invites"."used_at" is null;--> statement-breakpoint
CREATE INDEX `invites_workspace_pending_idx` ON `invites` (`workspace_id`,`expires_at`,`created_at`) WHERE "invites"."used_at" is null;--> statement-breakpoint
CREATE INDEX `memberships_user_open_idx` ON `memberships` (`user_id`,`last_opened_at`,`created_at`,`workspace_id`,`role`);--> statement-breakpoint
CREATE INDEX `notification_channels_user_created_idx` ON `notification_channels` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `push_devices_user_created_idx` ON `push_devices` (`user_id`,`created_at`);