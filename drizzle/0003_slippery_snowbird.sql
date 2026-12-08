CREATE TABLE `canvas_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`canvas_id` text NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`x` integer NOT NULL,
	`y` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer,
	`z` text NOT NULL,
	`collapsed` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `canvas_cards_canvas` ON `canvas_cards` (`canvas_id`);--> statement-breakpoint
CREATE INDEX `canvas_cards_ref` ON `canvas_cards` (`ref_id`);--> statement-breakpoint
CREATE INDEX `canvas_cards_canvas_ref` ON `canvas_cards` (`canvas_id`,`ref_id`);--> statement-breakpoint
CREATE TABLE `canvases` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`order` integer NOT NULL,
	`column_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `canvases_order` ON `canvases` (`order`);