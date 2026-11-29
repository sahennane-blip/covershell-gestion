CREATE TABLE `associate_contribution_events` (
	`id` text PRIMARY KEY NOT NULL,
	`contribution_id` text NOT NULL,
	`action` text NOT NULL,
	`account` text NOT NULL,
	`detail` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `associate_contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`operation_date` text NOT NULL,
	`category` text NOT NULL,
	`amount` real NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`deleted_at` text
);
