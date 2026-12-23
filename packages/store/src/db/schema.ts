import type { BuildReason, Diagnostic } from "@learn-rig/contract";
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";
import {
  aliasEntityValues,
  availabilityValues,
  buildStateValues,
  curriculumStatusValues,
  discoveredViaValues,
  fsrsStateValues,
  jobDecisionValues,
  jobOriginValues,
  jobStatusValues,
  layerStatusValues,
  nodeRoleValues,
  practiceRoleValues,
  progressEventTypeValues,
  scenarioRoundStatusValues,
} from "./enums.js";

const restrict = { onDelete: "restrict", onUpdate: "restrict" } as const;
const cascade = { onDelete: "cascade", onUpdate: "restrict" } as const;

export const learnerSetting = sqliteTable(
  "learner_setting",
  {
    id: integer().primaryKey().default(1),
    theme: text().notNull().default("system"),
    isCalmMode: integer({ mode: "boolean" }).notNull().default(false),
    dayStartsAtHour: integer().notNull().default(4),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
    /** How a lesson shows its steps (FEAT-019): all at once or one at a time. */
    lessonMode: text({ enum: ["scroll", "step"] })
      .notNull()
      .default("scroll"),
  },
  () => [
    check("learner_setting_id_check", sql`id = 1`),
    check("learner_setting_theme_check", sql`length(theme) BETWEEN 1 AND 64`),
    check("learner_setting_is_calm_mode_check", sql`is_calm_mode IN (0, 1)`),
    check("learner_setting_day_starts_at_hour_check", sql`day_starts_at_hour BETWEEN 0 AND 23`),
    check("learner_setting_lesson_mode_check", sql`lesson_mode IN ('scroll', 'step')`),
  ],
);

export const rig = sqliteTable(
  "rig",
  {
    uuid: text().primaryKey().notNull(),
    humanId: text().notNull(),
    title: text().notNull(),
    path: text().unique(),
    lastKnownPath: text().notNull(),
    discoveredVia: text({ enum: discoveredViaValues }),
    availability: text({ enum: availabilityValues }).notNull(),
    contractVersion: text(),
    curriculumStatus: text({ enum: curriculumStatusValues }),
    hasPendingChangeSet: integer({ mode: "boolean" }).notNull().default(false),
    diagnostics: text({ mode: "json" }).$type<Diagnostic[]>(),
    firstSeenAt: integer({ mode: "timestamp_ms" }).notNull(),
    indexedAt: integer({ mode: "timestamp_ms" }),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    check("rig_uuid_check", sql`length(uuid) = 36 AND uuid = lower(uuid)`),
    check("rig_human_id_check", sql`length(human_id) BETWEEN 1 AND 64`),
    check("rig_title_check", sql`length(title) BETWEEN 1 AND 200`),
    check("rig_discovered_via_check", sql`discovered_via IN ('registered', 'root', 'library')`),
    check(
      "rig_availability_check",
      sql`availability IN ('available', 'invalid', 'incompatible', 'missing', 'unregistered')`,
    ),
    check("rig_contract_version_check", sql`length(contract_version) <= 32`),
    check("rig_curriculum_status_check", sql`curriculum_status IN ('proposed', 'approved')`),
    check("rig_has_pending_change_set_check", sql`has_pending_change_set IN (0, 1)`),
    check("rig_diagnostics_check", sql`diagnostics IS NULL OR json_valid(diagnostics)`),
    index("idx_rig_human_id").on(t.humanId),
  ],
);

export const rigPreference = sqliteTable(
  "rig_preference",
  {
    rigUuid: text()
      .primaryKey()
      .notNull()
      .references(() => rig.uuid, restrict),
    activeBridgeId: text(),
    createdAt: integer({ mode: "timestamp_ms" }).notNull(),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  () => [
    check("rig_preference_active_bridge_id_check", sql`length(active_bridge_id) BETWEEN 1 AND 128`),
  ],
);

export const progressEvent = sqliteTable(
  "progress_event",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    type: text({ enum: progressEventTypeValues }).notNull(),
    occurredAt: integer({ mode: "timestamp_ms" }).notNull(),
    localDay: text().notNull(),
    rigUuid: text().references(() => rig.uuid, restrict),
    nodeId: text(),
    level: integer(),
    itemId: text(),
    bridgeId: text(),
    blockId: text(),
    contentHash: text(),
    runId: text(),
    refEventId: integer().references((): AnySQLiteColumn => progressEvent.id, restrict),
    dataVersion: integer().notNull().default(1),
    data: text({ mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    check(
      "progress_event_type_check",
      sql`type IN ('layer_read', 'question_answered', 'layer_questions_reset', 'review_run_started', 'review_rated', 'review_run_finished', 'quest_completed', 'streak_freeze_used', 'scenario_graded', 'content_flagged', 'flag_dismissed')`,
    ),
    check(
      "progress_event_local_day_check",
      sql`local_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check("progress_event_node_id_check", sql`length(node_id) BETWEEN 1 AND 128`),
    check("progress_event_level_check", sql`level BETWEEN 0 AND 4`),
    check("progress_event_item_id_check", sql`length(item_id) BETWEEN 1 AND 128`),
    check("progress_event_bridge_id_check", sql`length(bridge_id) BETWEEN 1 AND 128`),
    check("progress_event_block_id_check", sql`length(block_id) BETWEEN 1 AND 128`),
    check("progress_event_content_hash_check", sql`length(content_hash) BETWEEN 8 AND 100`),
    check("progress_event_run_id_check", sql`length(run_id) = 26`),
    check("progress_event_data_version_check", sql`data_version >= 1`),
    check("progress_event_data_check", sql`json_valid(data)`),
    index("idx_progress_event_rig_node_level").on(t.rigUuid, t.nodeId, t.level),
    index("idx_progress_event_rig_item").on(t.rigUuid, t.itemId).where(sql`item_id IS NOT NULL`),
    index("idx_progress_event_local_day").on(t.localDay),
    index("idx_progress_event_run").on(t.runId).where(sql`run_id IS NOT NULL`),
    index("idx_progress_event_flags").on(t.rigUuid, t.nodeId).where(sql`type = 'content_flagged'`),
    index("idx_progress_event_ref").on(t.refEventId).where(sql`ref_event_id IS NOT NULL`),
    check(
      "progress_event_rig_scope_check",
      sql`(type IN ('review_run_started','review_run_finished','quest_completed','streak_freeze_used')) = (rig_uuid IS NULL)`,
    ),
  ],
);

export const reviewItemState = sqliteTable(
  "review_item_state",
  {
    rigUuid: text()
      .notNull()
      .references(() => rig.uuid, restrict),
    itemId: text().notNull(),
    nodeId: text().notNull(),
    level: integer(),
    itemKind: text().notNull(),
    fsrsState: text({ enum: fsrsStateValues }).notNull().default("new"),
    dueAt: integer({ mode: "timestamp_ms" }).notNull(),
    stability: real().notNull().default(0),
    difficulty: real().notNull().default(0),
    elapsedDays: integer().notNull().default(0),
    scheduledDays: integer().notNull().default(0),
    learningSteps: integer().notNull().default(0),
    reps: integer().notNull().default(0),
    lapses: integer().notNull().default(0),
    lastReviewAt: integer({ mode: "timestamp_ms" }),
    sourceEventId: integer()
      .notNull()
      .references(() => progressEvent.id, restrict),
    createdAt: integer({ mode: "timestamp_ms" }).notNull(),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.rigUuid, t.itemId] }),
    check("review_item_state_item_id_check", sql`length(item_id) BETWEEN 1 AND 128`),
    check("review_item_state_node_id_check", sql`length(node_id) BETWEEN 1 AND 128`),
    check("review_item_state_level_check", sql`level BETWEEN 0 AND 4`),
    check("review_item_state_item_kind_check", sql`length(item_kind) BETWEEN 1 AND 64`),
    check(
      "review_item_state_fsrs_state_check",
      sql`fsrs_state IN ('new', 'learning', 'review', 'relearning')`,
    ),
    check("review_item_state_stability_check", sql`stability >= 0`),
    check("review_item_state_difficulty_check", sql`difficulty >= 0 AND difficulty <= 10`),
    check("review_item_state_elapsed_days_check", sql`elapsed_days >= 0`),
    check("review_item_state_scheduled_days_check", sql`scheduled_days >= 0`),
    check("review_item_state_learning_steps_check", sql`learning_steps >= 0`),
    check("review_item_state_reps_check", sql`reps >= 0`),
    check("review_item_state_lapses_check", sql`lapses >= 0`),
    index("idx_review_item_state_due").on(t.dueAt),
  ],
);

export const scenarioSubmission = sqliteTable(
  "scenario_submission",
  {
    id: integer().primaryKey(),
    rigUuid: text()
      .notNull()
      .references(() => rig.uuid, restrict),
    scenarioItemId: text().notNull(),
    nodeId: text().notNull(),
    scenarioContentHash: text().notNull(),
    createdAt: integer({ mode: "timestamp_ms" }).notNull(),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
    /** Set when the learner ends the attempt after round 1 without a follow-up (FEAT-012). */
    finishedAt: integer({ mode: "timestamp_ms" }),
  },
  (t) => [
    check(
      "scenario_submission_finished_at_check",
      sql`finished_at IS NULL OR finished_at >= created_at`,
    ),
    check(
      "scenario_submission_scenario_item_id_check",
      sql`length(scenario_item_id) BETWEEN 1 AND 128`,
    ),
    check("scenario_submission_node_id_check", sql`length(node_id) BETWEEN 1 AND 128`),
    check(
      "scenario_submission_scenario_content_hash_check",
      sql`length(scenario_content_hash) BETWEEN 8 AND 100`,
    ),
    index("idx_scenario_submission_rig_item").on(t.rigUuid, t.scenarioItemId, t.createdAt),
  ],
);

export const scenarioRound = sqliteTable(
  "scenario_round",
  {
    id: integer().primaryKey(),
    submissionId: integer()
      .notNull()
      .references(() => scenarioSubmission.id, cascade),
    roundNo: integer().notNull(),
    answer: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
    status: text({ enum: scenarioRoundStatusValues }).notNull().default("pending"),
    jobId: text().references(() => job.id, restrict),
    grade: text({ mode: "json" }).$type<Record<string, unknown>>(),
    score: integer(),
    maxScore: integer(),
    isPassed: integer({ mode: "boolean" }),
    graderOpVersion: text(),
    agent: text(),
    agentVersion: text(),
    model: text(),
    submittedAt: integer({ mode: "timestamp_ms" }).notNull(),
    gradedAt: integer({ mode: "timestamp_ms" }),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
    /** `{code, message, resetsAt?}` when the round failed (FEAT-012). */
    failure: text({ mode: "json" }).$type<Record<string, unknown>>(),
  },
  (t) => [
    check("scenario_round_failure_check", sql`failure IS NULL OR json_valid(failure)`),
    check("scenario_round_failure_status_check", sql`status = 'failed' OR failure IS NULL`),
    check("scenario_round_round_no_check", sql`round_no IN (1, 2)`),
    check("scenario_round_answer_check", sql`json_valid(answer)`),
    check("scenario_round_status_check", sql`status IN ('pending', 'grading', 'graded', 'failed')`),
    check("scenario_round_grade_check", sql`grade IS NULL OR json_valid(grade)`),
    check("scenario_round_score_check", sql`score >= 0`),
    check("scenario_round_max_score_check", sql`max_score > 0 AND score <= max_score`),
    check("scenario_round_is_passed_check", sql`is_passed IN (0, 1)`),
    index("idx_scenario_round_job").on(t.jobId).where(sql`job_id IS NOT NULL`),
    check(
      "scenario_round_graded_check",
      sql`status <> 'graded' OR (grade IS NOT NULL AND score IS NOT NULL AND max_score IS NOT NULL AND is_passed IS NOT NULL AND model IS NOT NULL AND graded_at IS NOT NULL)`,
    ),
    unique().on(t.submissionId, t.roundNo),
  ],
);

export const job = sqliteTable(
  "job",
  {
    id: text().primaryKey().notNull(),
    origin: text({ enum: jobOriginValues }).notNull(),
    op: text().notNull(),
    opVersion: text(),
    rigUuid: text().references(() => rig.uuid, restrict),
    args: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
    status: text({ enum: jobStatusValues }).notNull().default("queued"),
    exitCode: integer(),
    decision: text({ enum: jobDecisionValues }),
    decidedAt: integer({ mode: "timestamp_ms" }),
    revertJobId: text().references((): AnySQLiteColumn => job.id, restrict),
    parentJobId: text().references((): AnySQLiteColumn => job.id, restrict),
    startedAt: integer({ mode: "timestamp_ms" }),
    endedAt: integer({ mode: "timestamp_ms" }),
    createdAt: integer({ mode: "timestamp_ms" }).notNull(),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    check("job_id_check", sql`length(id) = 26`),
    check("job_origin_check", sql`origin IN ('shell', 'cli')`),
    check("job_op_check", sql`length(op) BETWEEN 1 AND 64`),
    check("job_args_check", sql`json_valid(args)`),
    check(
      "job_status_check",
      sql`status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'interrupted')`,
    ),
    check("job_decision_check", sql`decision IN ('pending', 'kept', 'reverted')`),
    index("job_parent_job_id_idx").on(t.parentJobId),
    index("idx_job_created").on(t.createdAt),
    index("idx_job_rig_created").on(t.rigUuid, t.createdAt),
    check(
      "job_decision_status_check",
      sql`decision IS NULL OR status IN ('succeeded','failed','cancelled','interrupted')`,
    ),
  ],
);

export const jobCommit = sqliteTable(
  "job_commit",
  {
    jobId: text()
      .notNull()
      .references(() => job.id, cascade),
    seq: integer().notNull(),
    sha: text().notNull(),
    scope: text(),
    committedAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.jobId, t.seq] }),
    check("job_commit_seq_check", sql`seq >= 1`),
    check("job_commit_sha_check", sql`length(sha) IN (40, 64)`),
    check("job_commit_scope_check", sql`length(scope) <= 256`),
    unique().on(t.jobId, t.sha),
  ],
);

/** Where a `build` job stands (FEAT-026). The course lock file, not this table, allows one at a time. */
export const build = sqliteTable(
  "build",
  {
    jobId: text()
      .primaryKey()
      .notNull()
      .references(() => job.id, cascade),
    state: text({ enum: buildStateValues }).notNull(),
    reason: text().$type<BuildReason>(),
    continuesAt: integer({ mode: "timestamp_ms" }),
    dismissedAt: integer({ mode: "timestamp_ms" }),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  () => [
    check(
      "build_state_check",
      sql`state IN ('running', 'waiting', 'paused', 'stopped', 'finished')`,
    ),
    check("build_reason_check", sql`length(reason) BETWEEN 1 AND 64`),
    check("build_continues_at_check", sql`continues_at IS NULL OR state = 'waiting'`),
    check("build_dismissed_at_check", sql`dismissed_at IS NULL OR state = 'paused'`),
  ],
);

export const idxTrack = sqliteTable(
  "idx_track",
  {
    rigUuid: text()
      .notNull()
      .references(() => rig.uuid, cascade),
    trackId: text().notNull(),
    title: text().notNull(),
    position: integer().notNull(),
    isRetired: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.rigUuid, t.trackId] }),
    check("idx_track_track_id_check", sql`length(track_id) BETWEEN 1 AND 128`),
    check("idx_track_position_check", sql`position >= 0`),
    check("idx_track_is_retired_check", sql`is_retired IN (0, 1)`),
  ],
);

export const idxNode = sqliteTable(
  "idx_node",
  {
    rigUuid: text()
      .notNull()
      .references(() => rig.uuid, cascade),
    nodeId: text().notNull(),
    trackId: text().notNull(),
    role: text({ enum: nodeRoleValues }).notNull().default("concept"),
    title: text().notNull(),
    summary: text(),
    position: integer().notNull(),
    isRetired: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    foreignKey({
      columns: [t.rigUuid, t.trackId],
      foreignColumns: [idxTrack.rigUuid, idxTrack.trackId],
    })
      .onDelete("cascade")
      .onUpdate("restrict"),
    primaryKey({ columns: [t.rigUuid, t.nodeId] }),
    check("idx_node_node_id_check", sql`length(node_id) BETWEEN 1 AND 128`),
    check("idx_node_role_check", sql`role IN ('concept', 'overview', 'boss')`),
    check("idx_node_position_check", sql`position >= 0`),
    check("idx_node_is_retired_check", sql`is_retired IN (0, 1)`),
    index("idx_idx_node_track").on(t.rigUuid, t.trackId, t.position),
  ],
);

export const idxIdAlias = sqliteTable(
  "idx_id_alias",
  {
    rigUuid: text()
      .notNull()
      .references(() => rig.uuid, cascade),
    entity: text({ enum: aliasEntityValues }).notNull(),
    aliasId: text().notNull(),
    canonicalId: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.rigUuid, t.entity, t.aliasId] }),
    check("idx_id_alias_entity_check", sql`entity IN ('node', 'item')`),
    check("idx_id_alias_alias_id_check", sql`length(alias_id) BETWEEN 1 AND 128`),
    check("idx_id_alias_canonical_id_check", sql`canonical_id <> alias_id`),
    check("idx_id_alias_canonical_id_2_check", sql`length(canonical_id) BETWEEN 1 AND 128`),
  ],
);

export const idxPrerequisite = sqliteTable(
  "idx_prerequisite",
  {
    rigUuid: text().notNull(),
    nodeId: text().notNull(),
    requiresNodeId: text().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.rigUuid, t.requiresNodeId],
      foreignColumns: [idxNode.rigUuid, idxNode.nodeId],
    })
      .onDelete("cascade")
      .onUpdate("restrict"),
    foreignKey({
      columns: [t.rigUuid, t.nodeId],
      foreignColumns: [idxNode.rigUuid, idxNode.nodeId],
    })
      .onDelete("cascade")
      .onUpdate("restrict"),
    primaryKey({ columns: [t.rigUuid, t.nodeId, t.requiresNodeId] }),
    check("idx_prerequisite_requires_node_id_check", sql`requires_node_id <> node_id`),
    index("idx_idx_prerequisite_requires").on(t.rigUuid, t.requiresNodeId),
  ],
);

export const idxLayer = sqliteTable(
  "idx_layer",
  {
    rigUuid: text().notNull(),
    nodeId: text().notNull(),
    level: integer().notNull(),
    status: text({ enum: layerStatusValues }).notNull().default("draft"),
    contentHash: text().notNull(),
    wordCount: integer().notNull(),
    beatCount: integer().notNull(),
    uncitedBeatCount: integer().notNull().default(0),
    generatedAt: integer({ mode: "timestamp_ms" }).notNull(),
    jobId: text(),
    filePath: text().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.rigUuid, t.nodeId],
      foreignColumns: [idxNode.rigUuid, idxNode.nodeId],
    })
      .onDelete("cascade")
      .onUpdate("restrict"),
    primaryKey({ columns: [t.rigUuid, t.nodeId, t.level] }),
    check("idx_layer_level_check", sql`level BETWEEN 0 AND 4`),
    check("idx_layer_status_check", sql`status IN ('draft', 'reviewed')`),
    check("idx_layer_content_hash_check", sql`length(content_hash) BETWEEN 8 AND 100`),
    check("idx_layer_word_count_check", sql`word_count >= 0`),
    check("idx_layer_beat_count_check", sql`beat_count >= 0`),
    check("idx_layer_uncited_beat_count_check", sql`uncited_beat_count BETWEEN 0 AND beat_count`),
  ],
);

export const idxBridge = sqliteTable(
  "idx_bridge",
  {
    rigUuid: text()
      .notNull()
      .references(() => rig.uuid, cascade),
    bridgeId: text().notNull(),
    label: text().notNull(),
    position: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.rigUuid, t.bridgeId] }),
    check("idx_bridge_bridge_id_check", sql`length(bridge_id) BETWEEN 1 AND 128`),
    check("idx_bridge_position_check", sql`position >= 0`),
  ],
);

export const idxBridgeEntry = sqliteTable(
  "idx_bridge_entry",
  {
    rigUuid: text().notNull(),
    nodeId: text().notNull(),
    bridgeId: text().notNull(),
    status: text({ enum: layerStatusValues }).notNull().default("draft"),
    contentHash: text().notNull(),
    filePath: text().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.rigUuid, t.bridgeId],
      foreignColumns: [idxBridge.rigUuid, idxBridge.bridgeId],
    })
      .onDelete("cascade")
      .onUpdate("restrict"),
    foreignKey({
      columns: [t.rigUuid, t.nodeId],
      foreignColumns: [idxNode.rigUuid, idxNode.nodeId],
    })
      .onDelete("cascade")
      .onUpdate("restrict"),
    primaryKey({ columns: [t.rigUuid, t.nodeId, t.bridgeId] }),
    check("idx_bridge_entry_status_check", sql`status IN ('draft', 'reviewed')`),
    check("idx_bridge_entry_content_hash_check", sql`length(content_hash) BETWEEN 8 AND 100`),
  ],
);

export const idxPracticeItem = sqliteTable(
  "idx_practice_item",
  {
    rigUuid: text()
      .notNull()
      .references(() => rig.uuid, cascade),
    itemId: text().notNull(),
    nodeId: text().notNull(),
    level: integer(),
    bridgeId: text(),
    role: text({ enum: practiceRoleValues }).notNull(),
    kind: text().notNull(),
    isReviewable: integer({ mode: "boolean" }).notNull(),
    isRetired: integer({ mode: "boolean" }).notNull().default(false),
    testedBeatId: text(),
    contentHash: text().notNull(),
    filePath: text().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.rigUuid, t.nodeId],
      foreignColumns: [idxNode.rigUuid, idxNode.nodeId],
    })
      .onDelete("cascade")
      .onUpdate("restrict"),
    primaryKey({ columns: [t.rigUuid, t.itemId] }),
    check("idx_practice_item_item_id_check", sql`length(item_id) BETWEEN 1 AND 128`),
    check("idx_practice_item_level_check", sql`level BETWEEN 0 AND 4`),
    check("idx_practice_item_bridge_id_check", sql`length(bridge_id) BETWEEN 1 AND 128`),
    check("idx_practice_item_role_check", sql`role IN ('follow_up', 'flashcard', 'scenario')`),
    check("idx_practice_item_kind_check", sql`length(kind) BETWEEN 1 AND 64`),
    check("idx_practice_item_is_reviewable_check", sql`is_reviewable IN (0, 1)`),
    check("idx_practice_item_is_retired_check", sql`is_retired IN (0, 1)`),
    check("idx_practice_item_tested_beat_id_check", sql`length(tested_beat_id) BETWEEN 1 AND 128`),
    check("idx_practice_item_content_hash_check", sql`length(content_hash) BETWEEN 8 AND 100`),
    index("idx_idx_practice_item_draw")
      .on(t.rigUuid, t.nodeId, t.level, t.role)
      .where(sql`is_retired = 0`),
    check(
      "idx_practice_item_follow_up_check",
      sql`role <> 'follow_up' OR (level IS NOT NULL AND tested_beat_id IS NOT NULL)`,
    ),
  ],
);

/** Read model for the FTS5 virtual table defined in the custom SQL migration. */
export interface SearchDocument {
  rigUuid: string;
  docType: import("zod").infer<typeof import("./enums.js").searchDocTypeSchema>;
  nodeId: string;
  level: number | null;
  bridgeId: string | null;
  title: string;
  body: string;
  aliases: string;
}
