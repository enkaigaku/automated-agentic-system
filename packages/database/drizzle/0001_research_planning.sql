CREATE TABLE `plan_versions` (
	`project_id` text NOT NULL,
	`version` integer NOT NULL,
	`epoch` integer NOT NULL,
	`request_id` text,
	`snapshot` text NOT NULL,
	PRIMARY KEY(`project_id`, `version`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`,`request_id`) REFERENCES `planning_requests`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "plan_version" CHECK(version>0 AND epoch>=0 AND json_extract(snapshot,'$.version') IS version)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plan_versions_request_id_unique` ON `plan_versions` (`request_id`);--> statement-breakpoint
CREATE TABLE `planning_events` (
	`event_id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`kind` text NOT NULL,
	`digest` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `planning_requests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `planning_heads` (
	`project_id` text PRIMARY KEY NOT NULL,
	`epoch` integer DEFAULT 0 NOT NULL,
	`last` integer DEFAULT 0 NOT NULL,
	`current` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "head_valid" CHECK(epoch >= 0 AND last >= 0 AND (current IS NULL OR (current=last AND current>0)))
);
--> statement-breakpoint
CREATE TABLE `planning_quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`snapshot` text NOT NULL,
	`state` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "quote_state" CHECK(state in ('open','declined','consumed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `planning_quotes_project_id_id_unique` ON `planning_quotes` (`project_id`,`id`);--> statement-breakpoint
CREATE TABLE `planning_receipts` (
	`key` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`digest` text NOT NULL,
	`response` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `planning_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`quote_id` text NOT NULL,
	`attempt_id` text NOT NULL,
	`snapshot` text NOT NULL,
	`check_pending` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`,`quote_id`) REFERENCES `planning_quotes`(`project_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "planning_amounts" CHECK(json_type(snapshot,'$.heldJpy') IS 'integer'
        AND json_extract(snapshot,'$.heldJpy') BETWEEN 0 AND 9007199254740991
        AND (json_type(snapshot,'$.settledJpy') IS 'null' OR
          (json_type(snapshot,'$.settledJpy') IS 'integer' AND json_extract(snapshot,'$.settledJpy') BETWEEN 0 AND 9007199254740991))
        AND (json_type(snapshot,'$.overrunJpy') IS 'null' OR
          (json_type(snapshot,'$.overrunJpy') IS 'integer' AND json_extract(snapshot,'$.overrunJpy') BETWEEN 0 AND 9007199254740991))),
	CONSTRAINT "request_owner" CHECK(json_extract(snapshot,'$.quote.projectId') IS project_id AND json_extract(snapshot,'$.requestId') IS id AND json_extract(snapshot,'$.quote.quoteId') IS quote_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `planning_requests_quote_id_unique` ON `planning_requests` (`quote_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `planning_requests_attempt_id_unique` ON `planning_requests` (`attempt_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `planning_one_active` ON `planning_requests` (`project_id`) WHERE json_extract(snapshot,'$.result') in ('reserved','dispatching','unknown');--> statement-breakpoint
CREATE UNIQUE INDEX `planning_requests_project_id_id_unique` ON `planning_requests` (`project_id`,`id`);