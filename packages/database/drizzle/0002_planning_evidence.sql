CREATE TABLE `planning_bindings` (
	`quote_id` text PRIMARY KEY NOT NULL,
	`provider_id` text NOT NULL,
	`instance_id` text,
	`claimed_at` integer,
	FOREIGN KEY (`quote_id`) REFERENCES `planning_quotes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `planning_bindings_instance_id_unique` ON `planning_bindings` (`instance_id`);--> statement-breakpoint
CREATE TABLE `planning_calls` (
	`provider_id` text NOT NULL,
	`call_id` text NOT NULL,
	`request_id` text NOT NULL,
	PRIMARY KEY(`provider_id`, `call_id`),
	FOREIGN KEY (`request_id`) REFERENCES `planning_requests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `planning_calls_request` ON `planning_calls` (`request_id`);--> statement-breakpoint
CREATE TABLE `planning_evidence` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` text NOT NULL,
	`request_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`snapshot` text NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `planning_events`(`event_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`request_id`) REFERENCES `planning_requests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `planning_evidence_event_id_unique` ON `planning_evidence` (`event_id`);--> statement-breakpoint
CREATE INDEX `planning_evidence_request` ON `planning_evidence` (`request_id`,`kind`,`seq`);