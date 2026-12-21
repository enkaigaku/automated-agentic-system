CREATE TABLE `planning_transfers` (
	`call_id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`attempt_id` text NOT NULL,
	`instance_id` text NOT NULL,
	`config_version` text NOT NULL,
	`started_at` integer NOT NULL,
	`upstream_id` text,
	`completed_at` integer,
	`record_id` text,
	`usage` text,
	`conflict` text,
	FOREIGN KEY (`request_id`) REFERENCES `planning_requests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`instance_id`) REFERENCES `planning_bindings`(`instance_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "complete_transfer" CHECK((usage IS NULL AND completed_at IS NULL AND record_id IS NULL AND upstream_id IS NULL) OR (usage IS NOT NULL AND completed_at IS NOT NULL AND record_id IS NOT NULL AND upstream_id IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `planning_transfers_record_id_unique` ON `planning_transfers` (`record_id`);--> statement-breakpoint
CREATE INDEX `planning_transfers_request` ON `planning_transfers` (`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `planning_transfers_upstream` ON `planning_transfers` (`provider_id`,`upstream_id`);--> statement-breakpoint
ALTER TABLE `planning_bindings` ADD `config_version` text;--> statement-breakpoint
ALTER TABLE `planning_bindings` ADD `closed_at` integer;--> statement-breakpoint
ALTER TABLE `planning_bindings` ADD `usage_event_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `planning_bindings_usage_event_id_unique` ON `planning_bindings` (`usage_event_id`);