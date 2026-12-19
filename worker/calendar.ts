/**
 * Reading the host's own calendars into the trip.
 *
 * A trip can have several calendars (work, personal, one made for the trip).
 * Each is either a published link (Apple Calendar's "Public Calendar" share
 * link, Google's secret iCal address, Outlook's published ICS), re-read every
 * hour by the cron job and on demand, or a one-off .ics upload: a snapshot,
 * for a calendar the host would rather not publish.
 *
 * Calendars are read on the server and only the events inside the trip's
 * dates are kept. Links are treated like the host token: sent back to the
 * host link and nowhere else.
 *
 * Free-tier budget: a request may make about 50 database queries and 50
 * outbound fetches. A sync costs one fetch and three queries per calendar, so
 * the API syncs one calendar per request (the app calls it once per
 * calendar) and the cron takes the few that have gone longest without one.
 */

import type { EventVisibility } from '../shared/types';
import { calendarName, parseCalendar } from './icalendar';
import type { TripRow } from './views';
import { type Env, badRequest, newId, nowIso } from './util';

const MAX_CALENDAR_BYTES = 5_000_000;
const FETCH_TIMEOUT_MS = 10_000;
export const MAX_SOURCES = 8;
/** Calendars the hourly cron re-reads per run, oldest sync first. */
const CRON_BATCH = 4;

export const VISIBILITIES: EventVisibility[] = ['shown', 'busy', 'hidden'];

export interface CalendarSourceRow {
  id: string;
  trip_id: string;
  kind: 'url' | 'file';
  url: string | null;
  label: string;
  synced_at: string | null;
  error: string | null;
  created_at: string;
}

export function visibilityField(value: unknown, field = 'visibility'): EventVisibility {
  if (typeof value !== 'string' || !VISIBILITIES.includes(value as EventVisibility)) {
    throw badRequest(`${field} must be shown, busy, or hidden`);
  }
  return value as EventVisibility;
}

/** Accept webcal:// (what Apple hands you) and http(s)://, and nothing else. */
export function normalizeCalendarUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw badRequest('paste your calendar link');
  let text = raw.trim();
  if (/^webcals?:\/\//i.test(text)) text = text.replace(/^webcals?:\/\//i, 'https://');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw badRequest('that does not look like a link');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw badRequest('calendar links start with webcal:// or https://');
  }
  if (text.length > 1000) throw badRequest('that link is too long');
  return url.toString();
}

/** Fetch a published calendar, with a timeout and a size cap. */
export async function fetchCalendar(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { accept: 'text/calendar, */*;q=0.5', 'user-agent': 'shes-back-in-nyc/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw badRequest("couldn't reach that calendar link — check it, or try again in a minute");
  }
  if (response.status === 404 || response.status === 403 || response.status === 401) {
    throw badRequest(
      'that calendar link is not public, or no longer exists — turn sharing back on and copy a fresh link',
    );
  }
  if (!response.ok) throw badRequest(`the calendar server said no (${response.status})`);
  const length = Number(response.headers.get('content-length') ?? '0');
  if (length > MAX_CALENDAR_BYTES) throw badRequest('that calendar is too big to read');
  const text = await response.text();
  if (text.length > MAX_CALENDAR_BYTES) throw badRequest('that calendar is too big to read');
  return text;
}

function assertCalendar(text: string): void {
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw badRequest("that isn't a calendar — it needs to be an .ics file or link");
  }
}

/** Write one calendar's events into the trip, replacing that calendar's old ones. */
async function writeEvents(
  env: Env,
  trip: TripRow,
  source: CalendarSourceRow,
  text: string,
): Promise<void> {
  const events = parseCalendar(text, trip.start_date, trip.end_date);
  const label = calendarName(text) ?? source.label;

  // One statement for every event, through json_each, rather than one per
  // row: the free tier caps how many queries a single request may make.
  const rows = JSON.stringify(
    events.map((e) => ({
      id: e.id,
      uid: e.uid,
      title: e.title,
      location: e.location,
      sd: e.startDate,
      st: e.startTime,
      ed: e.endDate,
      et: e.endTime,
      free: e.free ? 1 : 0,
    })),
  );

  await env.DB.batch([
    env.DB.prepare('DELETE FROM host_events WHERE trip_id = ? AND source_id = ?').bind(
      trip.id,
      source.id,
    ),
    env.DB.prepare(
      `INSERT OR IGNORE INTO host_events
         (id, trip_id, source_id, uid, title, location, start_date, start_time, end_date, end_time, free)
       SELECT json_extract(value, '$.id'), ?1, ?2, json_extract(value, '$.uid'),
              json_extract(value, '$.title'), json_extract(value, '$.location'),
              json_extract(value, '$.sd'), json_extract(value, '$.st'),
              json_extract(value, '$.ed'), json_extract(value, '$.et'),
              json_extract(value, '$.free')
         FROM json_each(?3)`,
    ).bind(trip.id, source.id, rows),
    env.DB.prepare(
      'UPDATE calendar_sources SET synced_at = ?, error = NULL, label = ? WHERE id = ?',
    ).bind(nowIso(), label, source.id),
  ]);
}

async function countSources(env: Env, trip: TripRow): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM calendar_sources WHERE trip_id = ?')
    .bind(trip.id)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Add a calendar: read it first, so a bad link fails here with a reason
 * instead of being saved and failing quietly every hour.
 */
export async function addSource(
  env: Env,
  trip: TripRow,
  input: { kind: 'url'; url: string } | { kind: 'file'; text: string; fileName: string | null },
): Promise<void> {
  if ((await countSources(env, trip)) >= MAX_SOURCES) {
    throw badRequest(`that's the most calendars one trip can hold (${MAX_SOURCES})`);
  }
  if (input.kind === 'url') {
    const dupe = await env.DB.prepare(
      'SELECT id FROM calendar_sources WHERE trip_id = ? AND url = ?',
    )
      .bind(trip.id, input.url)
      .first<{ id: string }>();
    if (dupe) throw badRequest('that calendar is already connected');
  }

  const text = input.kind === 'url' ? await fetchCalendar(input.url) : input.text;
  assertCalendar(text);
  const fallback =
    input.kind === 'url'
      ? 'calendar'
      : (input.fileName ?? 'uploaded calendar').replace(/\.ics$/i, '').slice(0, 60);
  const source: CalendarSourceRow = {
    id: newId('cal'),
    trip_id: trip.id,
    kind: input.kind,
    url: input.kind === 'url' ? input.url : null,
    label: fallback,
    synced_at: null,
    error: null,
    created_at: nowIso(),
  };
  await env.DB.prepare(
    `INSERT INTO calendar_sources (id, trip_id, kind, url, label, synced_at, error, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`,
  )
    .bind(source.id, trip.id, source.kind, source.url, source.label, source.created_at)
    .run();
  await writeEvents(env, trip, source, text);
}

/** Replace an uploaded calendar's snapshot with a newer export. */
export async function replaceFile(
  env: Env,
  trip: TripRow,
  source: CalendarSourceRow,
  text: string,
): Promise<void> {
  if (source.kind !== 'file') throw badRequest('that calendar syncs from a link');
  assertCalendar(text);
  await writeEvents(env, trip, source, text);
}

/**
 * Re-read one linked calendar. A failure is recorded on the calendar rather
 * than thrown, so the host sees "last sync failed: …" and the old events stay.
 */
export async function resyncSource(
  env: Env,
  trip: TripRow,
  source: CalendarSourceRow,
): Promise<void> {
  if (source.kind !== 'url' || !source.url) return;
  try {
    const text = await fetchCalendar(source.url);
    assertCalendar(text);
    await writeEvents(env, trip, source, text);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'the sync failed';
    await env.DB.prepare('UPDATE calendar_sources SET error = ? WHERE id = ?')
      .bind(message.slice(0, 200), source.id)
      .run();
  }
}

export async function removeSource(env: Env, trip: TripRow, sourceId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM host_events WHERE trip_id = ? AND source_id = ?').bind(
      trip.id,
      sourceId,
    ),
    env.DB.prepare('DELETE FROM calendar_sources WHERE trip_id = ? AND id = ?').bind(
      trip.id,
      sourceId,
    ),
  ]);
}

/**
 * The trip's dates changed: the events kept are a different slice of each
 * calendar. Re-read a couple of linked calendars now and queue the rest for
 * the cron by clearing their sync time. Uploaded files can only be refreshed
 * by uploading again; the app says so.
 */
export async function afterDatesChanged(env: Env, trip: TripRow): Promise<void> {
  await env.DB.prepare(
    "UPDATE calendar_sources SET synced_at = NULL WHERE trip_id = ? AND kind = 'url'",
  )
    .bind(trip.id)
    .run();
  const sources = await env.DB.prepare(
    "SELECT * FROM calendar_sources WHERE trip_id = ? AND kind = 'url' ORDER BY created_at LIMIT 2",
  )
    .bind(trip.id)
    .all<CalendarSourceRow>();
  for (const source of sources.results) await resyncSource(env, trip, source);
}

/** The cron job's part: re-read the linked calendars that went longest unsynced. */
export async function resyncDue(env: Env): Promise<number> {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const due = await env.DB.prepare(
    `SELECT s.* FROM calendar_sources s JOIN trips t ON t.id = s.trip_id
      WHERE s.kind = 'url' AND t.end_date >= ?
      ORDER BY s.synced_at IS NOT NULL, s.synced_at
      LIMIT ?`,
  )
    .bind(yesterday, CRON_BATCH)
    .all<CalendarSourceRow>();
  const trips = new Map<string, TripRow>();
  for (const source of due.results) {
    let trip = trips.get(source.trip_id);
    if (!trip) {
      trip =
        (await env.DB.prepare('SELECT * FROM trips WHERE id = ?')
          .bind(source.trip_id)
          .first<TripRow>()) ?? undefined;
      if (!trip) continue;
      trips.set(trip.id, trip);
    }
    await resyncSource(env, trip, source);
  }
  return due.results.length;
}
