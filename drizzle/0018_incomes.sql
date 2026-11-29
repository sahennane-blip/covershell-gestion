CREATE TABLE `incomes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`operation_date` text NOT NULL,
	`label` text NOT NULL,
	`category` text NOT NULL,
	`amount` real NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`deleted_at` text
);
