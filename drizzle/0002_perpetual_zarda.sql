ALTER TABLE `orders` ADD `shopify_order_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `shopify_order_name` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `line_items` text;--> statement-breakpoint
CREATE UNIQUE INDEX `orders_shopify_order_id_unique` ON `orders` (`shopify_order_id`);