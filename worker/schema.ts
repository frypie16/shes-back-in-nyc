/**
 * The database schema, as the single source of truth.
 *
 * The Worker applies this itself on its first request, so a fresh D1 database
 * needs no migration step — you create an empty database in the Cloudflare
 * dashboard and the app fills it in. Every statement is IF NOT EXISTS, so
 * running it against an existing database changes nothing.
 *
 * `npm run db:schema` regenerates db/schema.sql from this file for anyone who
 * would rather apply it by hand.
 */
export const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS trips (
    id           TEXT PRIMARY KEY,
    host_token   TEXT NOT NULL UNIQUE,   -- capability URL: /t/<host_token>
    invite_token TEXT NOT NULL UNIQUE,   -- capability URL: /i/<invite_token>
    slug         TEXT,                   -- the shared link: /<slug>, made from the title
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
  )`,

  // A block can cover whole days (start_time/end_time null), part of each day,
  // and only certain weekdays — so "work, 9:30 to 5:30, weekdays" is one row.
  `CREATE TABLE IF NOT EXISTS busy_blocks (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    label      TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date   TEXT NOT NULL,
    start_time TEXT,
    end_time   TEXT,
    weekdays   TEXT NOT NULL DEFAULT ''   -- "" = every day, else digits 0-6
  )`,
  `CREATE INDEX IF NOT EXISTS idx_busy_trip ON busy_blocks(trip_id)`,

  `CREATE TABLE IF NOT EXISTS guests (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_guests_trip ON guests(trip_id)`,

  // One plan thread per guest. Threads sharing a party_id have been merged.
  `CREATE TABLE IF NOT EXISTS threads (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_threads_trip ON threads(trip_id)`,
  `CREATE INDEX IF NOT EXISTS idx_threads_slot ON threads(trip_id, slot_date, slot_time)`,

  // The bidding war. One row per bid; each guest's newest bid is their
  // standing offer, and the newest overall is "leading".
  `CREATE TABLE IF NOT EXISTS bids (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    slot_key   TEXT NOT NULL,            -- "yyyy-mm-dd|HH:MM"
    guest_id   TEXT NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bids_slot ON bids(trip_id, slot_key, created_at)`,

  // Set when the host awards a contested slot, ending bidding for everyone.
  `CREATE TABLE IF NOT EXISTS slot_awards (
    trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    slot_key    TEXT NOT NULL,
    winner_id   TEXT NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
    awarded_at  TEXT NOT NULL,
    PRIMARY KEY (trip_id, slot_key)
  )`,

  // The host's own calendars: published .ics links, re-read every hour, or
  // one-off uploaded files. A trip can have several (work, personal, NYC).
  // The link is a secret like the host token: only ever sent to the host link.
  `CREATE TABLE IF NOT EXISTS calendar_sources (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,            -- 'url' | 'file'
    url        TEXT,                     -- null for a file
    label      TEXT NOT NULL,            -- the calendar's own name, if it has one
    synced_at  TEXT,
    error      TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_calendar_sources_trip ON calendar_sources(trip_id)`,

  // Events read from those calendars. Each sync replaces one calendar's rows
  // wholesale, so the table only holds what each calendar says right now,
  // inside the trip's dates. The same event in two calendars (an invite that
  // shows in both) is kept once per calendar and shown once.
  `CREATE TABLE IF NOT EXISTS host_events (
    id         TEXT NOT NULL,            -- UID, plus the original start for a repeat
    trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    source_id  TEXT NOT NULL REFERENCES calendar_sources(id) ON DELETE CASCADE,
    uid        TEXT NOT NULL,            -- what visibility is keyed on
    title      TEXT NOT NULL,
    location   TEXT,
    start_date TEXT NOT NULL,            -- trip wall clock
    start_time TEXT,                     -- null = all day
    end_date   TEXT NOT NULL,
    end_time   TEXT,
    free       INTEGER NOT NULL DEFAULT 0, -- "show as free": listed, not busy
    PRIMARY KEY (trip_id, source_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_host_events_trip ON host_events(trip_id, start_date)`,

  // What the host chose to show for an event. Kept apart from the events so a
  // re-sync, which replaces every event row, never forgets a choice. Keyed on
  // the UID, so hiding a repeating event hides every repeat.
  `CREATE TABLE IF NOT EXISTS calendar_choices (
    trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    uid        TEXT NOT NULL,
    visibility TEXT NOT NULL,            -- 'shown' | 'busy' | 'hidden'
    PRIMARY KEY (trip_id, uid)
  )`,

  // Guests tagging along to the host's own events. Separate from threads, so
  // a guest can join any number of events on top of their own plan. Joining
  // is the guest's "I'm in"; the host's confirm is the second half.
  `CREATE TABLE IF NOT EXISTS event_joins (
    trip_id      TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    event_id     TEXT NOT NULL,          -- host_events.id
    guest_id     TEXT NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
    joined_at    TEXT NOT NULL,
    confirmed_at TEXT,                   -- set when the host says yes
    PRIMARY KEY (trip_id, event_id, guest_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_event_joins_guest ON event_joins(trip_id, guest_id)`,
];

/**
 * Columns added after the first deploy. SQLite has no "ADD COLUMN IF NOT
 * EXISTS", and CREATE TABLE IF NOT EXISTS leaves an existing table alone, so
 * these run separately and a "duplicate column" error means already applied.
 *
 * Only ever append here, and only with additive, nullable-or-defaulted
 * columns — that keeps a live database with real data safe to redeploy onto.
 */
export const MIGRATIONS: string[] = [
  `ALTER TABLE busy_blocks ADD COLUMN start_time TEXT`,
  `ALTER TABLE busy_blocks ADD COLUMN end_time TEXT`,
  `ALTER TABLE busy_blocks ADD COLUMN weekdays TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE threads ADD COLUMN candidate_dates TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE trips ADD COLUMN host_email TEXT`,
  `ALTER TABLE trips ADD COLUMN host_digest_on TEXT`,
  `ALTER TABLE guests ADD COLUMN email_opt_out INTEGER NOT NULL DEFAULT 0`,
  // What newly synced calendar events start as: 'shown' | 'busy' | 'hidden'.
  `ALTER TABLE trips ADD COLUMN calendar_default TEXT NOT NULL DEFAULT 'shown'`,
  // calendar_events held one calendar per trip in preview builds only; it was
  // replaced by host_events, which holds several.
  `DROP TABLE IF EXISTS calendar_events`,
  // The readable invite link, /<slug>. Older trips are given one on first load.
  `ALTER TABLE trips ADD COLUMN slug TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_slug ON trips(slug)`,
];

/** True when a failed migration just means the column is already there. */
export function isAlreadyApplied(error: unknown): boolean {
  return /duplicate column name/i.test(error instanceof Error ? error.message : String(error));
}
