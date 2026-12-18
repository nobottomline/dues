CREATE TABLE `avatars` (
	`kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`mime` text NOT NULL,
	`data` blob NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`kind`, `owner_id`),
	CONSTRAINT "avatars_kind_check" CHECK("avatars"."kind" in ('user', 'workspace'))
);
