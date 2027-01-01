-- Additive: temporary storage for confirmed restores, never part of an export.
CREATE TABLE IF NOT EXISTS restore_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  expires_ms INTEGER NOT NULL,
  parts INTEGER NOT NULL CHECK (parts BETWEEN 0 AND 600),
  profile TEXT NOT NULL CHECK (json_valid(profile) AND json_type(profile) = 'object'),
  finished INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0, 1))
) STRICT;
CREATE INDEX IF NOT EXISTS restore_jobs_expiry ON restore_jobs(expires_ms);
CREATE TABLE IF NOT EXISTS restore_parts (
  job_id TEXT NOT NULL REFERENCES restore_jobs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq BETWEEN 0 AND 599),
  target TEXT NOT NULL CHECK (target IN ('events','contacts','financial_transactions','tracks','setlists','checklist_templates','event_checklists','checklist_items','event_contacts','setlist_tracks')),
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'array'),
  PRIMARY KEY (job_id, seq)
) STRICT;
CREATE INDEX IF NOT EXISTS restore_parts_target ON restore_parts(job_id, target);
