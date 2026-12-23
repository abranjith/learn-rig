-- FEAT-026: the state of each `rig build`, one row per build job.
CREATE TABLE `build` (
	`job_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`reason` text,
	`continues_at` integer,
	`dismissed_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "build_state_check" CHECK(state IN ('running', 'waiting', 'paused', 'stopped', 'finished')),
	CONSTRAINT "build_reason_check" CHECK(length(reason) BETWEEN 1 AND 64),
	CONSTRAINT "build_continues_at_check" CHECK(continues_at IS NULL OR state = 'waiting'),
	CONSTRAINT "build_dismissed_at_check" CHECK(dismissed_at IS NULL OR state = 'paused')
);
