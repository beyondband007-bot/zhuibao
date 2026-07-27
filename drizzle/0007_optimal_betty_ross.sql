CREATE TABLE `article_images` (
	`id` text PRIMARY KEY NOT NULL,
	`package_id` text NOT NULL,
	`platform` text NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	`ratio` text NOT NULL,
	`prompt` text NOT NULL,
	`provider` text,
	`model` text,
	`task_id` text,
	`source_url` text,
	`file_path` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`error` text,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`package_id`) REFERENCES `article_packages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `article_packages` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`platforms` text DEFAULT '[]' NOT NULL,
	`product_snapshot` text NOT NULL,
	`style` text DEFAULT 'clean_commerce' NOT NULL,
	`provider` text,
	`model` text,
	`error` text,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `article_variants` (
	`id` text PRIMARY KEY NOT NULL,
	`package_id` text NOT NULL,
	`platform` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`body` text NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`package_id`) REFERENCES `article_packages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `projects` ADD `workflow` text DEFAULT 'video' NOT NULL;