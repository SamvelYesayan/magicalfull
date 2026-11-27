-- Christmas Mode (seasonal visual layer, music playlist, countdown, promo banner).
-- Additive only: four new tables, nothing existing is changed. Safe to apply on a live database.
--   * christmas_settings: ONE row. `draft` is what the admin edits, `published` is what visitors get.
--     Both are validated JSON documents (shape: shared/christmas.js); `version` changes on every write (ETag / cache).
--   * christmas_tracks / christmas_assets: uploaded files. The bytes live on disk (CHRISTMAS_UPLOAD_DIR), only
--     a random file name is stored here. Licence and attribution are kept with every recording.
--   * christmas_audit_log: who changed what (same pattern as pioneer_audit_log).

CREATE TABLE christmas_settings (
  id           BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),                  -- single row
  draft        JSONB NOT NULL DEFAULT '{}'::jsonb,
  published    JSONB NOT NULL DEFAULT '{}'::jsonb,
  version      INTEGER NOT NULL DEFAULT 1,
  published_at TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by   TEXT
);
INSERT INTO christmas_settings (id) VALUES (TRUE);                          -- {} = all defaults, mode "off"

CREATE TABLE christmas_tracks (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_name    TEXT NOT NULL CHECK (file_name ~ '^[a-z0-9]{24}\.(mp3|ogg|m4a|wav|flac|webm)$'),
  mime         TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL CHECK (size_bytes > 0),
  original_name TEXT NOT NULL DEFAULT '' CHECK (char_length(original_name) <= 200),
  title_hy     TEXT NOT NULL CHECK (char_length(title_hy) BETWEEN 1 AND 120),
  title_en     TEXT NOT NULL DEFAULT '' CHECK (char_length(title_en) <= 120),
  artist       TEXT NOT NULL DEFAULT '' CHECK (char_length(artist) <= 120),
  license      TEXT NOT NULL DEFAULT '' CHECK (char_length(license) <= 300),   -- e.g. "Public domain (US Government work)", "CC0", "Licensed from ... #123"
  attribution  TEXT NOT NULL DEFAULT '' CHECK (char_length(attribution) <= 300), -- shown to visitors
  source_url   TEXT NOT NULL DEFAULT '' CHECK (char_length(source_url) <= 500),
  position     INTEGER NOT NULL DEFAULT 0,
  enabled      BOOLEAN NOT NULL DEFAULT FALSE,                                -- a recording can be enabled only with a licence on file
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ,
  CONSTRAINT christmas_tracks_file_key UNIQUE (file_name),
  CONSTRAINT christmas_tracks_license_required CHECK (NOT enabled OR char_length(btrim(license)) > 0)
);
CREATE INDEX idx_christmas_tracks_order ON christmas_tracks (position, id);

CREATE TABLE christmas_assets (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('background', 'decoration')),
  file_name    TEXT NOT NULL CHECK (file_name ~ '^[a-z0-9]{24}\.(jpg|png|webp|avif)$'),
  mime         TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL CHECK (size_bytes > 0),
  original_name TEXT NOT NULL DEFAULT '' CHECK (char_length(original_name) <= 200),
  alt          TEXT NOT NULL DEFAULT '' CHECK (char_length(alt) <= 200),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT christmas_assets_file_key UNIQUE (file_name)
);

CREATE TABLE christmas_audit_log (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id   INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  admin_name TEXT NOT NULL,
  action     TEXT NOT NULL,
  details    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_christmas_audit_created ON christmas_audit_log (created_at);
