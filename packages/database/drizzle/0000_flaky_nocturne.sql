CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`topic` text NOT NULL,
	`objective` text,
	`scope` text,
	`budget_jpy` integer,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`archived_at` integer,
	CONSTRAINT "name_required" CHECK(length(trim(name)) > 0),
	CONSTRAINT "topic_required" CHECK(length(trim(topic)) > 0),
	CONSTRAINT "objective_valid" CHECK(objective IS NULL OR length(trim(objective)) > 0),
	CONSTRAINT "scope_valid" CHECK(scope IS NULL OR length(trim(scope)) > 0),
	CONSTRAINT "budget_valid" CHECK(budget_jpy IS NULL OR (typeof(budget_jpy)='integer' AND budget_jpy BETWEEN 1 AND 999999999)),
	CONSTRAINT "version_valid" CHECK(version >= 1),
	CONSTRAINT "time_valid" CHECK(updated_at >= created_at AND (archived_at IS NULL OR archived_at = updated_at))
);
--> statement-breakpoint
CREATE INDEX `projects_list` ON `projects` ((archived_at IS NOT NULL),updated_at DESC,`id`);--> statement-breakpoint
CREATE TABLE `project_receipts` (
	`request_id` text PRIMARY KEY NOT NULL,
	`command_hash` text NOT NULL,
	`project_id` text NOT NULL,
	`committed_version` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "receipt_version" CHECK(committed_version>=1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_receipts_project_id_committed_version_unique` ON `project_receipts` (`project_id`,`committed_version`);--> statement-breakpoint
CREATE TABLE `project_artifact_refs` (
	`project_id` text NOT NULL,
	`artifact_id` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`project_id`, `artifact_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
