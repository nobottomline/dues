ALTER TABLE `entries` ADD `hand_method_id` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `hand_merchant_minor` integer;--> statement-breakpoint
ALTER TABLE `entries` ADD `hand_merchant_currency` text;--> statement-breakpoint
CREATE INDEX `entries_method_idx` ON `entries` (`method_id`) WHERE "entries"."method_id" is not null;--> statement-breakpoint
-- A card that draws on an account is charged in the account's currency,
-- whatever was set on it before cards were tied to it.
UPDATE `payment_methods` SET `currency` = (
  SELECT `currency` FROM `money_accounts` WHERE `money_accounts`.`id` = `payment_methods`.`account_id`
) WHERE `account_id` IS NOT NULL;
--> statement-breakpoint
-- Otherwise the one currency every charge on it was recorded in, if there is
-- exactly one. Cards with mixed records stay unset for the owner to choose.
UPDATE `payment_methods` SET `currency` = (
  SELECT min(`currency`) FROM `payments`
  WHERE `payments`.`method_id` = `payment_methods`.`id` AND `payments`.`status` IN ('paid', 'pending')
) WHERE `currency` IS NULL AND (
  SELECT count(DISTINCT `currency`) FROM `payments`
  WHERE `payments`.`method_id` = `payment_methods`.`id` AND `payments`.`status` IN ('paid', 'pending')
) = 1;
