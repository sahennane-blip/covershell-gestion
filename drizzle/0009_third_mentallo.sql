ALTER TABLE `expenses` ADD `operation_date` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `revision` integer DEFAULT 0 NOT NULL;