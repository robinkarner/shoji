CREATE TABLE `canvas_edges` (
	`id` text PRIMARY KEY NOT NULL,
	`canvas_id` text NOT NULL,
	`from_card_id` text NOT NULL,
	`to_card_id` text NOT NULL,
	`ends` text NOT NULL,
	`label` text,
	`color_key` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `canvas_edges_canvas` ON `canvas_edges` (`canvas_id`);--> statement-breakpoint
CREATE TABLE `labels` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`column_id` text,
	`order` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `labels_column` ON `labels` (`column_id`);--> statement-breakpoint
CREATE INDEX `labels_order` ON `labels` (`order`);--> statement-breakpoint
CREATE TABLE `recurrence_days` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`key` text NOT NULL,
	`done_at` integer,
	`skipped` integer,
	`moved_date` text,
	`moved_start` text,
	`moved_end` text,
	`moved_time_range_id` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `recurrence_days_series` ON `recurrence_days` (`series_id`);--> statement-breakpoint
CREATE TABLE `recurrences` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`title` text NOT NULL,
	`column_id` text NOT NULL,
	`slot_id` text,
	`kind` text,
	`label_id` text,
	`counts` integer,
	`unit` text NOT NULL,
	`every` integer NOT NULL,
	`weekdays` text,
	`times_per_week` integer,
	`month_by` text,
	`from` text NOT NULL,
	`until` text,
	`count` integer,
	`pause` text,
	`time_range_id` text,
	`start` text,
	`end` text,
	`goal` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `recurrences_series` ON `recurrences` (`series_id`);--> statement-breakpoint
CREATE INDEX `recurrences_column` ON `recurrences` (`column_id`);--> statement-breakpoint
ALTER TABLE `canvas_cards` ADD `shape` text;--> statement-breakpoint
ALTER TABLE `columns` ADD `slot_mode` text;--> statement-breakpoint
ALTER TABLE `items` ADD `kind` text;--> statement-breakpoint
ALTER TABLE `items` ADD `label_id` text;--> statement-breakpoint
ALTER TABLE `items` ADD `recurrence_id` text;--> statement-breakpoint
CREATE INDEX `items_recurrence` ON `items` (`recurrence_id`);