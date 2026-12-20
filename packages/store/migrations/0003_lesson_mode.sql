-- FEAT-019: the lesson mode setting, added in place. drizzle-kit would rebuild learner_setting
-- (and select the new column from the old table); SQLite accepts a named CHECK on ADD COLUMN,
-- and the existing singleton row takes the default.
ALTER TABLE `learner_setting` ADD COLUMN `lesson_mode` text DEFAULT 'scroll' NOT NULL CONSTRAINT "learner_setting_lesson_mode_check" CHECK(lesson_mode IN ('scroll', 'step'));
