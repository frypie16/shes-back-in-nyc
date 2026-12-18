-- she's back in NYC — D1 (SQLite) schema.
--
-- GENERATED from worker/schema.ts by scripts/write-schema-sql.mjs.
-- Edit worker/schema.ts, then run `npm run db:schema`.
--
-- You do not normally need this file: the Worker creates these tables on
-- its first request. It is here for applying the schema by hand.
-- Safe to re-run — every statement is IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS trips (
    id           TEXT PRIMARY KEY,
    host_token   TEXT NOT NULL UNIQUE,   -- capability URL: /t/<host_token>
    invite_token TEXT NOT NULL UNIQUE,   -- capability URL: /i/<invite_token>
    title        TEXT NOT NULL,
    host_name    TEXT NOT NULL,
    -- The landing page headline. Defaults to the design's copy, but it is a
    -- field rather than hardcoded text so a host writes their own and the app
    -- never assumes anyone's pronouns.
    headline     TEXT NOT NULL DEFAULT 'SHE''S BACK.',
    start_date   TEXT NOT NULL,          -- yyyy-mm-dd
    end_date     TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    -- Where the host's update emails go; null means no emails for the host.
    host_email   TEXT,
    -- yyyy-mm-dd (trip time zone) of the last morning digest, so it goes once a day.
    host_digest_on TEXT
  );

CREATE TABLE IF NOT EXISTS busy_blocks (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    label      TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date   TEXT NOT NULL,
    start_time TEXT,
    end_time   TEXT,
    weekdays   TEXT NOT NULL DEFAULT ''   -- "" = every day, else digits 0-6
  );

CREATE INDEX IF NOT EXISTS idx_busy_trip ON busy_blocks(trip_id);

CREATE TABLE IF NOT EXISTS guests (
    id           TEXT PRIMARY KEY,
    trip_id      TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    token        TEXT NOT NULL UNIQUE,   -- capability URL: /g/<token>
    name         TEXT NOT NULL,
    email        TEXT NOT NULL,
    relationship TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    -- 1 once a guest has clicked "stop emailing me".
    email_opt_out INTEGER NOT NULL DEFAULT 0,
    -- One guest per email per trip, so reopening the link recognizes them
    -- instead of creating a duplicate. Stored lowercased.
    UNIQUE (trip_id, email)
  );

CREATE INDEX IF NOT EXISTS idx_guests_trip ON guests(trip_id);

CREATE TABLE IF NOT EXISTS threads (
    id              TEXT PRIMARY KEY,
    trip_id         TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    guest_id        TEXT NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
    fidelity        INTEGER NOT NULL DEFAULT 0,
    slot_date       TEXT,
    slot_time       TEXT,
    -- Comma-separated yyyy-mm-dd, the days offered at "a day or two".
    candidate_dates TEXT NOT NULL DEFAULT '',
    plan_note       TEXT,
    plus_one        TEXT,
    state           TEXT NOT NULL DEFAULT 'floated',
    soft_held_at    TEXT,
    guest_locked_at TEXT,
    host_locked_at  TEXT,
    nudged_at       TEXT,
    released_reason TEXT,
    party_id        TEXT,
    updated_at      TEXT NOT NULL,
    UNIQUE (trip_id, guest_id)
  );

CREATE INDEX IF NOT EXISTS idx_threads_trip ON threads(trip_id);

CREATE INDEX IF NOT EXISTS idx_threads_slot ON threads(trip_id, slot_date, slot_time);

CREATE TABLE IF NOT EXISTS bids (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    slot_key   TEXT NOT NULL,            -- "yyyy-mm-dd|HH:MM"
    guest_id   TEXT NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_bids_slot ON bids(trip_id, slot_key, created_at);

CREATE TABLE IF NOT EXISTS slot_awards (
    trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    slot_key    TEXT NOT NULL,
    winner_id   TEXT NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
    awarded_at  TEXT NOT NULL,
    PRIMARY KEY (trip_id, slot_key)
  );

ALTER TABLE busy_blocks ADD COLUMN start_time TEXT;

ALTER TABLE busy_blocks ADD COLUMN end_time TEXT;

ALTER TABLE busy_blocks ADD COLUMN weekdays TEXT NOT NULL DEFAULT '';

ALTER TABLE threads ADD COLUMN candidate_dates TEXT NOT NULL DEFAULT '';

ALTER TABLE trips ADD COLUMN host_email TEXT;

ALTER TABLE trips ADD COLUMN host_digest_on TEXT;

ALTER TABLE guests ADD COLUMN email_opt_out INTEGER NOT NULL DEFAULT 0;
