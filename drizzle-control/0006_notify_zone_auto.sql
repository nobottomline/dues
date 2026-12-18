ALTER TABLE `notification_prefs` ADD `time_zone_auto` integer DEFAULT true NOT NULL;--> statement-breakpoint
-- Zones saved before this column existed may have been picked by hand
-- (the old model kept them fixed); only new settings follow the device.
UPDATE `notification_prefs` SET `time_zone_auto` = false;
