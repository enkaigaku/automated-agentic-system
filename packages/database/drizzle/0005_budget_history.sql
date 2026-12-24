CREATE TABLE `research_budget_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`version` integer NOT NULL,
	`prior` integer,
	`amount` integer NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "research_change_valid" CHECK("research_budget_changes"."amount" BETWEEN 1 AND 999999999)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `research_budget_changes_project_id_version_unique` ON `research_budget_changes` (`project_id`,`version`);