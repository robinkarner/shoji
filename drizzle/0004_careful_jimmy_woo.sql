CREATE TABLE `asset_refs` (
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`asset_id` text NOT NULL,
	PRIMARY KEY(`owner_kind`, `owner_id`, `asset_id`)
);
--> statement-breakpoint
CREATE INDEX `asset_refs_asset` ON `asset_refs` (`asset_id`);--> statement-breakpoint
CREATE INDEX `asset_refs_owner` ON `asset_refs` (`owner_kind`,`owner_id`);--> statement-breakpoint
CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`mime` text NOT NULL,
	`bytes` integer NOT NULL,
	`width` integer,
	`height` integer,
	`preview` text,
	`origin` text NOT NULL,
	`alt` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `assets_kind` ON `assets` (`kind`);--> statement-breakpoint
CREATE INDEX `assets_created` ON `assets` (`created_at`);