CREATE TABLE `budget_amounts` (
	`budget_id` text NOT NULL,
	`from_month` text NOT NULL,
	`amount_minor` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`budget_id`, `from_month`),
	FOREIGN KEY (`budget_id`) REFERENCES `budgets`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "budget_amounts_amount_positive" CHECK("budget_amounts"."amount_minor" is null or "budget_amounts"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`party_id` text,
	`scope` text NOT NULL,
	`currencies` text DEFAULT '[]' NOT NULL,
	`currency` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `budgets_party_idx` ON `budgets` (`party_id`);--> statement-breakpoint
ALTER TABLE `entries` ADD `budget_id` text REFERENCES budgets(id);--> statement-breakpoint
ALTER TABLE `entries` ADD `off_budget` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `budget_id` text REFERENCES budgets(id);--> statement-breakpoint
ALTER TABLE `payments` ADD `off_budget` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- The single allowance setting becomes a budget. It had no dates, so its
-- amount holds from the ledger's first month; a payer that no longer
-- exists is dropped.
INSERT INTO `budgets`("id", "name", "party_id", "scope", "currencies", "currency")
SELECT 'allowance', NULL,
  (SELECT p."id" FROM `parties` p WHERE p."id" = json_extract(s."value", '$.partyId')),
  CASE json_extract(s."value", '$.covers') WHEN 'everything' THEN 'all' ELSE 'everyday' END,
  '[]', json_extract(s."value", '$.currency')
FROM `settings` s
WHERE s."key" = 'allowance' AND json_extract(s."value", '$.amountMinor') > 0
  AND json_extract(s."value", '$.currency') IS NOT NULL;--> statement-breakpoint
INSERT INTO `budget_amounts`("budget_id", "from_month", "amount_minor")
SELECT 'allowance',
  coalesce(
    (SELECT substr(min("d"), 1, 7) FROM (
      SELECT min("occurred_on") AS "d" FROM `entries`
      UNION ALL SELECT min("paid_on") FROM `payments`)),
    strftime('%Y-%m', 'now')),
  json_extract(s."value", '$.amountMinor')
FROM `settings` s
WHERE s."key" = 'allowance' AND EXISTS (SELECT 1 FROM `budgets` WHERE "id" = 'allowance');--> statement-breakpoint
DELETE FROM `settings` WHERE "key" = 'allowance';
