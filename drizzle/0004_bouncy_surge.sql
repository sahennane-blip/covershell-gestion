CREATE TABLE `artworks` (
	`ref` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`collection` text NOT NULL,
	`types` text NOT NULL,
	`file` text NOT NULL,
	`template` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `finished_units` (
	`id` text PRIMARY KEY NOT NULL,
	`artwork_ref` text NOT NULL,
	`model` text NOT NULL,
	`type` text NOT NULL,
	`location` text NOT NULL,
	`state` text NOT NULL,
	`order_id` integer,
	`origin_order_id` integer,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_events` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` integer,
	`action` text NOT NULL,
	`actor` text NOT NULL,
	`account` text NOT NULL,
	`detail` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_guard` (
	`id` text PRIMARY KEY NOT NULL,
	`value` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_orders` (
	`order_id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
