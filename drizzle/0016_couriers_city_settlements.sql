CREATE TABLE `couriers` (
	`name` text PRIMARY KEY NOT NULL,
	`kind` text DEFAULT 'internal' NOT NULL,
	`fee_per_delivered` real DEFAULT 0 NOT NULL,
	`fee_per_return` real DEFAULT 0 NOT NULL,
	`zone` text DEFAULT 'casablanca' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`courier` text NOT NULL,
	`amount` real NOT NULL,
	`expected` real NOT NULL,
	`fees` real DEFAULT 0 NOT NULL,
	`order_count` integer NOT NULL,
	`reference` text,
	`note` text,
	`account` text NOT NULL,
	`actor` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `orders` ADD `city` text;--> statement-breakpoint
INSERT OR IGNORE INTO `couriers`(`name`,`kind`,`fee_per_delivered`,`fee_per_return`,`zone`,`active`,`sort`) VALUES
 ('Ayman','internal',0,0,'casablanca',1,1),
 ('Saad','internal',0,0,'casablanca',1,2),
 ('Wael','internal',0,0,'casablanca',1,3),
 ('Simo','internal',0,0,'casablanca',1,4),
 ('Amine','internal',0,0,'casablanca',1,5),
 ('TAWSSIL','company',33,0,'hors-casablanca',1,6);
