-- First migration only. D1 enables foreign-key enforcement; verification also enables it.
-- All public IDs are opaque TEXT, financial values are integer Russian kopecks, and
-- all timestamps are canonically serialized by the Worker in UTC (Date.toISOString()).
CREATE TABLE events (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 250),
  type TEXT NOT NULL CHECK (type IN ('graduation','wedding','anniversary','birthday','corporate','other')),
  start_at TEXT NOT NULL CHECK (length(start_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', start_at) IS start_at),
  end_at TEXT CHECK (end_at IS NULL OR (length(end_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', end_at) IS end_at AND end_at >= start_at)),
  venue TEXT NOT NULL DEFAULT '' CHECK (length(venue) <= 250),
  address TEXT NOT NULL DEFAULT '' CHECK (length(address) <= 500),
  fee_kopecks INTEGER NOT NULL DEFAULT 0 CHECK (fee_kopecks BETWEEN 0 AND 1000000000000),
  status TEXT NOT NULL DEFAULT 'lead' CHECK (status IN ('lead','discussion','confirmed','completed','cancelled')),
  equipment TEXT NOT NULL DEFAULT '' CHECK (length(equipment) <= 10000),
  technical_requirements TEXT NOT NULL DEFAULT '' CHECK (length(technical_requirements) <= 10000),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 10000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE contacts (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 250),
  phone TEXT NOT NULL DEFAULT '' CHECK (length(phone) <= 100),
  telegram TEXT NOT NULL DEFAULT '' CHECK (length(telegram) <= 250),
  category TEXT NOT NULL CHECK (category IN ('host','organizer','dj','sound_engineer','venue','client','other')),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 10000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE event_contacts (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('client','host','other')),
  PRIMARY KEY (event_id,contact_id,role)
) STRICT;

CREATE TABLE financial_transactions (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  -- SET NULL preserves accounting history when an event is removed. New deposits/fee
  -- without an event are disallowed by the API, not by a conflicting SQL invariant.
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
  category TEXT NOT NULL CHECK (
    (kind = 'income' AND category IN ('fee','deposit','extra','other_income'))
    OR (kind = 'expense' AND category IN ('transport','equipment_rental','equipment_purchase','repair','music_software','other_expense'))
  ),
  amount_kopecks INTEGER NOT NULL CHECK (amount_kopecks BETWEEN 1 AND 1000000000000),
  occurred_at TEXT NOT NULL CHECK (length(occurred_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', occurred_at) IS occurred_at),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 10000),
  idempotency_key TEXT UNIQUE CHECK (idempotency_key IS NULL OR length(trim(idempotency_key)) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE tracks (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 250),
  artist TEXT NOT NULL CHECK (length(trim(artist)) BETWEEN 1 AND 250),
  bpm REAL CHECK (bpm IS NULL OR bpm BETWEEN 1 AND 999),
  musical_key TEXT NOT NULL DEFAULT '' CHECK (length(musical_key) <= 40),
  genre TEXT NOT NULL DEFAULT '' CHECK (length(genre) <= 150),
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds BETWEEN 0 AND 604800),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 10000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE setlists (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 250),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  genre TEXT NOT NULL DEFAULT '' CHECK (length(genre) <= 150),
  mood TEXT NOT NULL DEFAULT '' CHECK (length(mood) <= 150),
  audience TEXT NOT NULL DEFAULT '' CHECK (length(audience) <= 500),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE setlist_tracks (
  setlist_id TEXT NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  PRIMARY KEY (setlist_id,track_id),
  UNIQUE (setlist_id,position)
) STRICT;

CREATE TABLE checklist_templates (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 250),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE event_checklists (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  template_id TEXT REFERENCES checklist_templates(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 250),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE checklist_items (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  template_id TEXT REFERENCES checklist_templates(id) ON DELETE CASCADE,
  event_checklist_id TEXT REFERENCES event_checklists(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'Прочее' CHECK (length(trim(category)) BETWEEN 1 AND 150),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 500),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  completed_at TEXT CHECK (completed_at IS NULL OR (length(completed_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', completed_at) IS completed_at)),
  CHECK ((template_id IS NULL) <> (event_checklist_id IS NULL)),
  CHECK (template_id IS NULL OR completed_at IS NULL)
) STRICT;

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  brand_name TEXT NOT NULL DEFAULT 'DJ' CHECK (length(trim(brand_name)) BETWEEN 1 AND 150),
  dj_name TEXT NOT NULL DEFAULT 'DJ' CHECK (length(trim(dj_name)) BETWEEN 1 AND 150),
  timezone TEXT NOT NULL DEFAULT 'UTC' CHECK (length(trim(timezone)) BETWEEN 1 AND 100),
  locale TEXT NOT NULL DEFAULT 'ru-RU' CHECK (locale = 'ru-RU'),
  currency TEXT NOT NULL DEFAULT 'RUB' CHECK (currency = 'RUB'),
  compact INTEGER NOT NULL DEFAULT 0 CHECK (compact IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(updated_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS updated_at)
) STRICT;

CREATE TABLE activity_log (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) BETWEEN 1 AND 100),
  entity_type TEXT NOT NULL CHECK (length(trim(entity_type)) BETWEEN 1 AND 100),
  entity_id TEXT CHECK (entity_id IS NULL OR length(trim(entity_id)) BETWEEN 1 AND 100),
  action TEXT NOT NULL CHECK (length(trim(action)) BETWEEN 1 AND 100),
  label TEXT NOT NULL DEFAULT '' CHECK (length(label) <= 250),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) CHECK (length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS created_at)
) STRICT;

CREATE INDEX events_start_at_idx ON events(start_at);
CREATE INDEX events_status_start_at_idx ON events(status,start_at);
CREATE INDEX contacts_category_name_idx ON contacts(category,name);
CREATE INDEX event_contacts_contact_idx ON event_contacts(contact_id);
CREATE INDEX financial_transactions_occurred_at_idx ON financial_transactions(occurred_at);
CREATE INDEX financial_transactions_event_kind_category_idx ON financial_transactions(event_id,kind,category);
CREATE INDEX tracks_genre_bpm_musical_key_idx ON tracks(genre,bpm,musical_key);
CREATE INDEX tracks_bpm_idx ON tracks(bpm);
CREATE INDEX tracks_musical_key_idx ON tracks(musical_key);
CREATE INDEX setlist_tracks_track_idx ON setlist_tracks(track_id);
CREATE INDEX event_checklists_event_idx ON event_checklists(event_id);
CREATE INDEX event_checklists_template_idx ON event_checklists(template_id);
CREATE INDEX checklist_items_template_position_idx ON checklist_items(template_id,position);
CREATE INDEX checklist_items_event_checklist_position_idx ON checklist_items(event_checklist_id,position);
CREATE INDEX activity_log_recent_idx ON activity_log(created_at DESC);

INSERT INTO settings (id) VALUES (1);
