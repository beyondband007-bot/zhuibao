CREATE TABLE `product_candidate_images` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`url` text NOT NULL,
	`source_url` text,
	`local_path` text,
	`status` text DEFAULT 'remote' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`selected` integer DEFAULT true NOT NULL,
	`error` text,
	`created_at` integer,
	FOREIGN KEY (`candidate_id`) REFERENCES `product_candidates`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `product_candidate_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`domain` text NOT NULL,
	`snippet` text,
	`published_at` text,
	`source_rank` integer DEFAULT 0 NOT NULL,
	`created_at` integer,
	FOREIGN KEY (`candidate_id`) REFERENCES `product_candidates`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `product_candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`search_id` text NOT NULL,
	`title` text NOT NULL,
	`normalized_title` text NOT NULL,
	`brand` text,
	`category` text,
	`price_text` text,
	`description` text,
	`selling_points` text DEFAULT '[]' NOT NULL,
	`popularity_score` integer DEFAULT 0 NOT NULL,
	`confidence_score` integer DEFAULT 0 NOT NULL,
	`popularity_reason` text,
	`verified_sales` integer,
	`selected` integer DEFAULT false NOT NULL,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`search_id`) REFERENCES `product_searches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `product_searches` (
	`id` text PRIMARY KEY NOT NULL,
	`query` text NOT NULL,
	`normalized_query` text NOT NULL,
	`filters` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`provider` text DEFAULT 'qwen_web_search' NOT NULL,
	`model` text,
	`provider_request_id` text,
	`result_count` integer DEFAULT 0 NOT NULL,
	`duration_ms` integer,
	`warnings` text DEFAULT '[]' NOT NULL,
	`error` text,
	`created_at` integer,
	`updated_at` integer,
	`expires_at` integer
);
