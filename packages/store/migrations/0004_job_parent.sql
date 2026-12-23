-- FEAT-024: the job a job belongs to, added in place like 0003. drizzle-kit would rebuild the
-- table; SQLite accepts a nullable foreign key on ADD COLUMN, and existing rows take NULL.
ALTER TABLE `job` ADD COLUMN `parent_job_id` text REFERENCES `job`(`id`) ON UPDATE restrict ON DELETE restrict;
--> statement-breakpoint
CREATE INDEX `job_parent_job_id_idx` ON `job` (`parent_job_id`);
