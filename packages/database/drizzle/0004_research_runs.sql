CREATE TABLE `research_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created_at` integer NOT NULL,
	`snapshot` text NOT NULL,
	`spent` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "research_money" CHECK("research_runs"."spent">=0)
);
--> statement-breakpoint
CREATE INDEX `research_by_project` ON `research_runs` (`project_id`,`created_at`);