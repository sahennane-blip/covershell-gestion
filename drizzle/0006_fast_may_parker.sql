ALTER TABLE `orders` ADD `phone` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `manual_reference` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `deleted_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `orders_manual_reference_unique` ON `orders` (`manual_reference`);