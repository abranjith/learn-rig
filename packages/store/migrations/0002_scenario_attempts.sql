-- FEAT-012: two nullable columns with their CHECKs, added in place. drizzle-kit would rebuild
-- both tables, but migrations run with foreign keys on, so dropping scenario_submission would
-- cascade into scenario_round. SQLite accepts named CHECK constraints on ADD COLUMN.
ALTER TABLE `scenario_submission` ADD COLUMN `finished_at` integer CONSTRAINT "scenario_submission_finished_at_check" CHECK(finished_at IS NULL OR finished_at >= created_at);--> statement-breakpoint
ALTER TABLE `scenario_round` ADD COLUMN `failure` text CONSTRAINT "scenario_round_failure_check" CHECK(failure IS NULL OR json_valid(failure)) CONSTRAINT "scenario_round_failure_status_check" CHECK(status = 'failed' OR failure IS NULL);
