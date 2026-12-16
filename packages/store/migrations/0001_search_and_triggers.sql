CREATE VIRTUAL TABLE idx_search USING fts5(
  rig_uuid UNINDEXED,
  doc_type UNINDEXED,
  node_id UNINDEXED,
  level UNINDEXED,
  bridge_id UNINDEXED,
  title,
  body,
  aliases,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);
--> statement-breakpoint
CREATE TRIGGER progress_event_append_only BEFORE UPDATE ON progress_event
BEGIN
  SELECT RAISE(ABORT, 'progress_event is append-only');
END;
--> statement-breakpoint
INSERT INTO learner_setting (id, updated_at) VALUES (1, 0);
