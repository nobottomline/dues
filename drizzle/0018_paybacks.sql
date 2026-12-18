CREATE TABLE `paybacks` (
	`id` text PRIMARY KEY NOT NULL,
	`party_id` text NOT NULL,
	`received_on` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`note` text,
	`created_claim_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_claim_id`) REFERENCES `claims`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "paybacks_amount_positive" CHECK("amount_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX `paybacks_party_idx` ON `paybacks` (`party_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `paybacks_created_claim_unique` ON `paybacks` (`created_claim_id`) WHERE "paybacks"."created_claim_id" is not null;--> statement-breakpoint
-- Every existing settlement becomes its own payback with the same id, in
-- the currency of its request. Older paybacks spread over several requests
-- left no link between their parts, so they cannot be regrouped.
INSERT INTO `paybacks`("id", "party_id", "received_on", "amount_minor", "currency", "note", "created_at", "updated_at")
SELECT s."id", c."party_id", s."received_on", s."amount_minor", c."currency", s."note", s."created_at", s."updated_at"
FROM `settlements` s JOIN `claims` c ON c."id" = s."claim_id";--> statement-breakpoint
-- Nothing references settlements, so the rebuild is safe with foreign keys
-- on (migrations run in a transaction, where the pragma cannot change).
CREATE TABLE `__new_settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`payback_id` text NOT NULL,
	`claim_id` text NOT NULL,
	`received_on` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`source_minor` integer NOT NULL,
	`note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`payback_id`) REFERENCES `paybacks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`claim_id`) REFERENCES `claims`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "settlements_amount_positive" CHECK("amount_minor" > 0),
	CONSTRAINT "settlements_source_positive" CHECK("source_minor" > 0)
);
--> statement-breakpoint
INSERT INTO `__new_settlements`("id", "payback_id", "claim_id", "received_on", "amount_minor", "source_minor", "note", "created_at", "updated_at")
SELECT "id", "id", "claim_id", "received_on", "amount_minor", "amount_minor", NULL, "created_at", "updated_at" FROM `settlements`;--> statement-breakpoint
DROP TABLE `settlements`;--> statement-breakpoint
ALTER TABLE `__new_settlements` RENAME TO `settlements`;--> statement-breakpoint
CREATE INDEX `settlements_claim_idx` ON `settlements` (`claim_id`);--> statement-breakpoint
CREATE INDEX `settlements_payback_idx` ON `settlements` (`payback_id`);
