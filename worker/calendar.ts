/**
 * Reading the host's own calendar into the trip.
 *
 * Two ways in. A published calendar link (Apple Calendar's "Public Calendar"
 * share link, Google's secret iCal address, Outlook's published ICS) is
 * re-read every hour by the cron job and on demand, so the trip follows the
 * calendar as it changes. A one-off .ics file upload is a snapshot, for a host
 * who would rather not publish a link at all.
 *
 * Either way the calendar is read on the server and only the events inside
 * the trip's dates are kept. The link itself is treated like the host token:
 * it is sent back to the host link and nowhere else.
 */

import type { EventVisibility } from '../shared/types';
import { parseCalendar } from './icalendar';
import type { TripRow } from './views';
import { type Env, badRequest, nowIso } from './util';

const MAX_CALENDAR_BYTES = 5_000_000;
const FETCH_TIMEOUT_MS = 10_000;

export const VISIBILITIES: EventVisibility[] = ['shown', 'busy', 'hidden'];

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

/**
 * Read a calendar's text into the trip, replacing what was there. Returns how
 * many events landed inside the trip's dates.
 */
export async function storeCalendar(
  env: Env,
  trip: TripRow,
  text: string,
  source: { kind: 'url'; url: string } | { kind: 'file' },
): Promise<number> {
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw badRequest("that isn't a calendar — it needs to be an .ics file or link");
  }
  const events = parseCalendar(text, trip.start_date, trip.end_date);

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
    env.DB.prepare('DELETE FROM calendar_events WHERE trip_id = ?').bind(trip.id),
    env.DB.prepare(
      `INSERT OR REPLACE INTO calendar_events
         (id, trip_id, uid, title, location, start_date, start_time, end_date, end_time, free)
       SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.uid'),
              json_extract(value, '$.title'), json_extract(value, '$.location'),
              json_extract(value, '$.sd'), json_extract(value, '$.st'),
              json_extract(value, '$.ed'), json_extract(value, '$.et'),
              json_extract(value, '$.free')
         FROM json_each(?2)`,
    ).bind(trip.id, rows),
    env.DB.prepare(
      `UPDATE trips
          SET calendar_source = ?, calendar_url = ?, calendar_synced_at = ?, calendar_error = NULL
        WHERE id = ?`,
    ).bind(source.kind, source.kind === 'url' ? source.url : null, nowIso(), trip.id),
  ]);

  return events.length;
}

/**
 * Re-read a trip's published link. A failure is recorded on the trip rather
 * than thrown, so the host sees "last sync failed: …" and the old events stay.
 */
export async function resyncTrip(env: Env, trip: TripRow): Promise<void> {
  if (trip.calendar_source !== 'url' || !trip.calendar_url) return;
  try {
    const text = await fetchCalendar(trip.calendar_url);
    await storeCalendar(env, trip, text, { kind: 'url', url: trip.calendar_url });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'the sync failed';
    await env.DB.prepare('UPDATE trips SET calendar_error = ? WHERE id = ?')
      .bind(message.slice(0, 200), trip.id)
      .run();
  }
}

/** The cron job's part: refresh every linked calendar whose trip is not over. */
export async function resyncAll(env: Env): Promise<number> {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const trips = await env.DB.prepare(
    `SELECT * FROM trips
      WHERE calendar_source = 'url' AND calendar_url IS NOT NULL AND end_date >= ?
      ORDER BY calendar_synced_at
      LIMIT 10`,
  )
    .bind(yesterday)
    .all<TripRow>();
  for (const trip of trips.results) await resyncTrip(env, trip);
  return trips.results.length;
}
