CREATE TABLE `idx_bridge` (
	`rig_uuid` text NOT NULL,
	`bridge_id` text NOT NULL,
	`label` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`rig_uuid`, `bridge_id`),
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_bridge_bridge_id_check" CHECK(length(bridge_id) BETWEEN 1 AND 128),
	CONSTRAINT "idx_bridge_position_check" CHECK(position >= 0)
);
--> statement-breakpoint
CREATE TABLE `idx_bridge_entry` (
	`rig_uuid` text NOT NULL,
	`node_id` text NOT NULL,
	`bridge_id` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content_hash` text NOT NULL,
	`file_path` text NOT NULL,
	PRIMARY KEY(`rig_uuid`, `node_id`, `bridge_id`),
	FOREIGN KEY (`rig_uuid`,`bridge_id`) REFERENCES `idx_bridge`(`rig_uuid`,`bridge_id`) ON UPDATE restrict ON DELETE cascade,
	FOREIGN KEY (`rig_uuid`,`node_id`) REFERENCES `idx_node`(`rig_uuid`,`node_id`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_bridge_entry_status_check" CHECK(status IN ('draft', 'reviewed')),
	CONSTRAINT "idx_bridge_entry_content_hash_check" CHECK(length(content_hash) BETWEEN 8 AND 100)
);
--> statement-breakpoint
CREATE TABLE `idx_id_alias` (
	`rig_uuid` text NOT NULL,
	`entity` text NOT NULL,
	`alias_id` text NOT NULL,
	`canonical_id` text NOT NULL,
	PRIMARY KEY(`rig_uuid`, `entity`, `alias_id`),
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_id_alias_entity_check" CHECK(entity IN ('node', 'item')),
	CONSTRAINT "idx_id_alias_alias_id_check" CHECK(length(alias_id) BETWEEN 1 AND 128),
	CONSTRAINT "idx_id_alias_canonical_id_check" CHECK(canonical_id <> alias_id),
	CONSTRAINT "idx_id_alias_canonical_id_2_check" CHECK(length(canonical_id) BETWEEN 1 AND 128)
);
--> statement-breakpoint
CREATE TABLE `idx_layer` (
	`rig_uuid` text NOT NULL,
	`node_id` text NOT NULL,
	`level` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content_hash` text NOT NULL,
	`word_count` integer NOT NULL,
	`beat_count` integer NOT NULL,
	`uncited_beat_count` integer DEFAULT 0 NOT NULL,
	`generated_at` integer NOT NULL,
	`job_id` text,
	`file_path` text NOT NULL,
	PRIMARY KEY(`rig_uuid`, `node_id`, `level`),
	FOREIGN KEY (`rig_uuid`,`node_id`) REFERENCES `idx_node`(`rig_uuid`,`node_id`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_layer_level_check" CHECK(level BETWEEN 0 AND 4),
	CONSTRAINT "idx_layer_status_check" CHECK(status IN ('draft', 'reviewed')),
	CONSTRAINT "idx_layer_content_hash_check" CHECK(length(content_hash) BETWEEN 8 AND 100),
	CONSTRAINT "idx_layer_word_count_check" CHECK(word_count >= 0),
	CONSTRAINT "idx_layer_beat_count_check" CHECK(beat_count >= 0),
	CONSTRAINT "idx_layer_uncited_beat_count_check" CHECK(uncited_beat_count BETWEEN 0 AND beat_count)
);
--> statement-breakpoint
CREATE TABLE `idx_node` (
	`rig_uuid` text NOT NULL,
	`node_id` text NOT NULL,
	`track_id` text NOT NULL,
	`role` text DEFAULT 'concept' NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`position` integer NOT NULL,
	`is_retired` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`rig_uuid`, `node_id`),
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE cascade,
	FOREIGN KEY (`rig_uuid`,`track_id`) REFERENCES `idx_track`(`rig_uuid`,`track_id`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_node_node_id_check" CHECK(length(node_id) BETWEEN 1 AND 128),
	CONSTRAINT "idx_node_role_check" CHECK(role IN ('concept', 'overview', 'boss')),
	CONSTRAINT "idx_node_position_check" CHECK(position >= 0),
	CONSTRAINT "idx_node_is_retired_check" CHECK(is_retired IN (0, 1))
);
--> statement-breakpoint
CREATE INDEX `idx_idx_node_track` ON `idx_node` (`rig_uuid`,`track_id`,`position`);--> statement-breakpoint
CREATE TABLE `idx_practice_item` (
	`rig_uuid` text NOT NULL,
	`item_id` text NOT NULL,
	`node_id` text NOT NULL,
	`level` integer,
	`bridge_id` text,
	`role` text NOT NULL,
	`kind` text NOT NULL,
	`is_reviewable` integer NOT NULL,
	`is_retired` integer DEFAULT false NOT NULL,
	`tested_beat_id` text,
	`content_hash` text NOT NULL,
	`file_path` text NOT NULL,
	PRIMARY KEY(`rig_uuid`, `item_id`),
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE cascade,
	FOREIGN KEY (`rig_uuid`,`node_id`) REFERENCES `idx_node`(`rig_uuid`,`node_id`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_practice_item_item_id_check" CHECK(length(item_id) BETWEEN 1 AND 128),
	CONSTRAINT "idx_practice_item_level_check" CHECK(level BETWEEN 0 AND 4),
	CONSTRAINT "idx_practice_item_bridge_id_check" CHECK(length(bridge_id) BETWEEN 1 AND 128),
	CONSTRAINT "idx_practice_item_role_check" CHECK(role IN ('follow_up', 'flashcard', 'scenario')),
	CONSTRAINT "idx_practice_item_kind_check" CHECK(length(kind) BETWEEN 1 AND 64),
	CONSTRAINT "idx_practice_item_is_reviewable_check" CHECK(is_reviewable IN (0, 1)),
	CONSTRAINT "idx_practice_item_is_retired_check" CHECK(is_retired IN (0, 1)),
	CONSTRAINT "idx_practice_item_tested_beat_id_check" CHECK(length(tested_beat_id) BETWEEN 1 AND 128),
	CONSTRAINT "idx_practice_item_content_hash_check" CHECK(length(content_hash) BETWEEN 8 AND 100),
	CONSTRAINT "idx_practice_item_follow_up_check" CHECK(role <> 'follow_up' OR (level IS NOT NULL AND tested_beat_id IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_idx_practice_item_draw` ON `idx_practice_item` (`rig_uuid`,`node_id`,`level`,`role`) WHERE is_retired = 0;--> statement-breakpoint
CREATE TABLE `idx_prerequisite` (
	`rig_uuid` text NOT NULL,
	`node_id` text NOT NULL,
	`requires_node_id` text NOT NULL,
	PRIMARY KEY(`rig_uuid`, `node_id`, `requires_node_id`),
	FOREIGN KEY (`rig_uuid`,`requires_node_id`) REFERENCES `idx_node`(`rig_uuid`,`node_id`) ON UPDATE restrict ON DELETE cascade,
	FOREIGN KEY (`rig_uuid`,`node_id`) REFERENCES `idx_node`(`rig_uuid`,`node_id`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_prerequisite_requires_node_id_check" CHECK(requires_node_id <> node_id)
);
--> statement-breakpoint
CREATE INDEX `idx_idx_prerequisite_requires` ON `idx_prerequisite` (`rig_uuid`,`requires_node_id`);--> statement-breakpoint
CREATE TABLE `idx_track` (
	`rig_uuid` text NOT NULL,
	`track_id` text NOT NULL,
	`title` text NOT NULL,
	`position` integer NOT NULL,
	`is_retired` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`rig_uuid`, `track_id`),
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "idx_track_track_id_check" CHECK(length(track_id) BETWEEN 1 AND 128),
	CONSTRAINT "idx_track_position_check" CHECK(position >= 0),
	CONSTRAINT "idx_track_is_retired_check" CHECK(is_retired IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `job` (
	`id` text PRIMARY KEY NOT NULL,
	`origin` text NOT NULL,
	`op` text NOT NULL,
	`op_version` text,
	`rig_uuid` text,
	`args` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`exit_code` integer,
	`decision` text,
	`decided_at` integer,
	`revert_job_id` text,
	`started_at` integer,
	`ended_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`revert_job_id`) REFERENCES `job`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "job_id_check" CHECK(length(id) = 26),
	CONSTRAINT "job_origin_check" CHECK(origin IN ('shell', 'cli')),
	CONSTRAINT "job_op_check" CHECK(length(op) BETWEEN 1 AND 64),
	CONSTRAINT "job_args_check" CHECK(json_valid(args)),
	CONSTRAINT "job_status_check" CHECK(status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'interrupted')),
	CONSTRAINT "job_decision_check" CHECK(decision IN ('pending', 'kept', 'reverted')),
	CONSTRAINT "job_decision_status_check" CHECK(decision IS NULL OR status IN ('succeeded','failed','cancelled','interrupted'))
);
--> statement-breakpoint
CREATE INDEX `idx_job_created` ON `job` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_job_rig_created` ON `job` (`rig_uuid`,`created_at`);--> statement-breakpoint
CREATE TABLE `job_commit` (
	`job_id` text NOT NULL,
	`seq` integer NOT NULL,
	`sha` text NOT NULL,
	`scope` text,
	`committed_at` integer NOT NULL,
	PRIMARY KEY(`job_id`, `seq`),
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE restrict ON DELETE cascade,
	CONSTRAINT "job_commit_seq_check" CHECK(seq >= 1),
	CONSTRAINT "job_commit_sha_check" CHECK(length(sha) IN (40, 64)),
	CONSTRAINT "job_commit_scope_check" CHECK(length(scope) <= 256)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_commit_jobId_sha_unique` ON `job_commit` (`job_id`,`sha`);--> statement-breakpoint
CREATE TABLE `learner_setting` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`theme` text DEFAULT 'system' NOT NULL,
	`is_calm_mode` integer DEFAULT false NOT NULL,
	`day_starts_at_hour` integer DEFAULT 4 NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "learner_setting_id_check" CHECK(id = 1),
	CONSTRAINT "learner_setting_theme_check" CHECK(length(theme) BETWEEN 1 AND 64),
	CONSTRAINT "learner_setting_is_calm_mode_check" CHECK(is_calm_mode IN (0, 1)),
	CONSTRAINT "learner_setting_day_starts_at_hour_check" CHECK(day_starts_at_hour BETWEEN 0 AND 23)
);
--> statement-breakpoint
CREATE TABLE `progress_event` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`local_day` text NOT NULL,
	`rig_uuid` text,
	`node_id` text,
	`level` integer,
	`item_id` text,
	`bridge_id` text,
	`block_id` text,
	`content_hash` text,
	`run_id` text,
	`ref_event_id` integer,
	`data_version` integer DEFAULT 1 NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`ref_event_id`) REFERENCES `progress_event`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "progress_event_type_check" CHECK(type IN ('layer_read', 'question_answered', 'layer_questions_reset', 'review_run_started', 'review_rated', 'review_run_finished', 'quest_completed', 'streak_freeze_used', 'scenario_graded', 'content_flagged', 'flag_dismissed')),
	CONSTRAINT "progress_event_local_day_check" CHECK(local_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "progress_event_node_id_check" CHECK(length(node_id) BETWEEN 1 AND 128),
	CONSTRAINT "progress_event_level_check" CHECK(level BETWEEN 0 AND 4),
	CONSTRAINT "progress_event_item_id_check" CHECK(length(item_id) BETWEEN 1 AND 128),
	CONSTRAINT "progress_event_bridge_id_check" CHECK(length(bridge_id) BETWEEN 1 AND 128),
	CONSTRAINT "progress_event_block_id_check" CHECK(length(block_id) BETWEEN 1 AND 128),
	CONSTRAINT "progress_event_content_hash_check" CHECK(length(content_hash) BETWEEN 8 AND 100),
	CONSTRAINT "progress_event_run_id_check" CHECK(length(run_id) = 26),
	CONSTRAINT "progress_event_data_version_check" CHECK(data_version >= 1),
	CONSTRAINT "progress_event_data_check" CHECK(json_valid(data)),
	CONSTRAINT "progress_event_rig_scope_check" CHECK((type IN ('review_run_started','review_run_finished','quest_completed','streak_freeze_used')) = (rig_uuid IS NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_progress_event_rig_node_level` ON `progress_event` (`rig_uuid`,`node_id`,`level`);--> statement-breakpoint
CREATE INDEX `idx_progress_event_rig_item` ON `progress_event` (`rig_uuid`,`item_id`) WHERE item_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_progress_event_local_day` ON `progress_event` (`local_day`);--> statement-breakpoint
CREATE INDEX `idx_progress_event_run` ON `progress_event` (`run_id`) WHERE run_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_progress_event_flags` ON `progress_event` (`rig_uuid`,`node_id`) WHERE type = 'content_flagged';--> statement-breakpoint
CREATE INDEX `idx_progress_event_ref` ON `progress_event` (`ref_event_id`) WHERE ref_event_id IS NOT NULL;--> statement-breakpoint
CREATE TABLE `review_item_state` (
	`rig_uuid` text NOT NULL,
	`item_id` text NOT NULL,
	`node_id` text NOT NULL,
	`level` integer,
	`item_kind` text NOT NULL,
	`fsrs_state` text DEFAULT 'new' NOT NULL,
	`due_at` integer NOT NULL,
	`stability` real DEFAULT 0 NOT NULL,
	`difficulty` real DEFAULT 0 NOT NULL,
	`elapsed_days` integer DEFAULT 0 NOT NULL,
	`scheduled_days` integer DEFAULT 0 NOT NULL,
	`learning_steps` integer DEFAULT 0 NOT NULL,
	`reps` integer DEFAULT 0 NOT NULL,
	`lapses` integer DEFAULT 0 NOT NULL,
	`last_review_at` integer,
	`source_event_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`rig_uuid`, `item_id`),
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`source_event_id`) REFERENCES `progress_event`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "review_item_state_item_id_check" CHECK(length(item_id) BETWEEN 1 AND 128),
	CONSTRAINT "review_item_state_node_id_check" CHECK(length(node_id) BETWEEN 1 AND 128),
	CONSTRAINT "review_item_state_level_check" CHECK(level BETWEEN 0 AND 4),
	CONSTRAINT "review_item_state_item_kind_check" CHECK(length(item_kind) BETWEEN 1 AND 64),
	CONSTRAINT "review_item_state_fsrs_state_check" CHECK(fsrs_state IN ('new', 'learning', 'review', 'relearning')),
	CONSTRAINT "review_item_state_stability_check" CHECK(stability >= 0),
	CONSTRAINT "review_item_state_difficulty_check" CHECK(difficulty >= 0 AND difficulty <= 10),
	CONSTRAINT "review_item_state_elapsed_days_check" CHECK(elapsed_days >= 0),
	CONSTRAINT "review_item_state_scheduled_days_check" CHECK(scheduled_days >= 0),
	CONSTRAINT "review_item_state_learning_steps_check" CHECK(learning_steps >= 0),
	CONSTRAINT "review_item_state_reps_check" CHECK(reps >= 0),
	CONSTRAINT "review_item_state_lapses_check" CHECK(lapses >= 0)
);
--> statement-breakpoint
CREATE INDEX `idx_review_item_state_due` ON `review_item_state` (`due_at`);--> statement-breakpoint
CREATE TABLE `rig` (
	`uuid` text PRIMARY KEY NOT NULL,
	`human_id` text NOT NULL,
	`title` text NOT NULL,
	`path` text,
	`last_known_path` text NOT NULL,
	`discovered_via` text,
	`availability` text NOT NULL,
	`contract_version` text,
	`curriculum_status` text,
	`has_pending_change_set` integer DEFAULT false NOT NULL,
	`diagnostics` text,
	`first_seen_at` integer NOT NULL,
	`indexed_at` integer,
	`updated_at` integer NOT NULL,
	CONSTRAINT "rig_uuid_check" CHECK(length(uuid) = 36 AND uuid = lower(uuid)),
	CONSTRAINT "rig_human_id_check" CHECK(length(human_id) BETWEEN 1 AND 64),
	CONSTRAINT "rig_title_check" CHECK(length(title) BETWEEN 1 AND 200),
	CONSTRAINT "rig_discovered_via_check" CHECK(discovered_via IN ('registered', 'root', 'library')),
	CONSTRAINT "rig_availability_check" CHECK(availability IN ('available', 'invalid', 'incompatible', 'missing', 'unregistered')),
	CONSTRAINT "rig_contract_version_check" CHECK(length(contract_version) <= 32),
	CONSTRAINT "rig_curriculum_status_check" CHECK(curriculum_status IN ('proposed', 'approved')),
	CONSTRAINT "rig_has_pending_change_set_check" CHECK(has_pending_change_set IN (0, 1)),
	CONSTRAINT "rig_diagnostics_check" CHECK(diagnostics IS NULL OR json_valid(diagnostics))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rig_path_unique` ON `rig` (`path`);--> statement-breakpoint
CREATE INDEX `idx_rig_human_id` ON `rig` (`human_id`);--> statement-breakpoint
CREATE TABLE `rig_preference` (
	`rig_uuid` text PRIMARY KEY NOT NULL,
	`active_bridge_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "rig_preference_active_bridge_id_check" CHECK(length(active_bridge_id) BETWEEN 1 AND 128)
);
--> statement-breakpoint
CREATE TABLE `scenario_round` (
	`id` integer PRIMARY KEY NOT NULL,
	`submission_id` integer NOT NULL,
	`round_no` integer NOT NULL,
	`answer` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`job_id` text,
	`grade` text,
	`score` integer,
	`max_score` integer,
	`is_passed` integer,
	`grader_op_version` text,
	`agent` text,
	`agent_version` text,
	`model` text,
	`submitted_at` integer NOT NULL,
	`graded_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`submission_id`) REFERENCES `scenario_submission`(`id`) ON UPDATE restrict ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "scenario_round_round_no_check" CHECK(round_no IN (1, 2)),
	CONSTRAINT "scenario_round_answer_check" CHECK(json_valid(answer)),
	CONSTRAINT "scenario_round_status_check" CHECK(status IN ('pending', 'grading', 'graded', 'failed')),
	CONSTRAINT "scenario_round_grade_check" CHECK(grade IS NULL OR json_valid(grade)),
	CONSTRAINT "scenario_round_score_check" CHECK(score >= 0),
	CONSTRAINT "scenario_round_max_score_check" CHECK(max_score > 0 AND score <= max_score),
	CONSTRAINT "scenario_round_is_passed_check" CHECK(is_passed IN (0, 1)),
	CONSTRAINT "scenario_round_graded_check" CHECK(status <> 'graded' OR (grade IS NOT NULL AND score IS NOT NULL AND max_score IS NOT NULL AND is_passed IS NOT NULL AND model IS NOT NULL AND graded_at IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_scenario_round_job` ON `scenario_round` (`job_id`) WHERE job_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `scenario_round_submissionId_roundNo_unique` ON `scenario_round` (`submission_id`,`round_no`);--> statement-breakpoint
CREATE TABLE `scenario_submission` (
	`id` integer PRIMARY KEY NOT NULL,
	`rig_uuid` text NOT NULL,
	`scenario_item_id` text NOT NULL,
	`node_id` text NOT NULL,
	`scenario_content_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`rig_uuid`) REFERENCES `rig`(`uuid`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "scenario_submission_scenario_item_id_check" CHECK(length(scenario_item_id) BETWEEN 1 AND 128),
	CONSTRAINT "scenario_submission_node_id_check" CHECK(length(node_id) BETWEEN 1 AND 128),
	CONSTRAINT "scenario_submission_scenario_content_hash_check" CHECK(length(scenario_content_hash) BETWEEN 8 AND 100)
);
--> statement-breakpoint
CREATE INDEX `idx_scenario_submission_rig_item` ON `scenario_submission` (`rig_uuid`,`scenario_item_id`,`created_at`);