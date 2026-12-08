CREATE TABLE `document_meta` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`own_title` text NOT NULL,
	`kind` text NOT NULL,
	`color_key` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`size` integer NOT NULL,
	`preview` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `document_meta_kind` ON `document_meta` (`kind`);--> statement-breakpoint
CREATE INDEX `document_meta_updated` ON `document_meta` (`updated_at`);--> statement-breakpoint
ALTER TABLE `documents` ADD `kind` text DEFAULT 'document' NOT NULL;--> statement-breakpoint
ALTER TABLE `documents` ADD `color_key` text;