import type { CreateTripResult, IdentifyResult, ThreadState } from '../shared/types';
import { MIGRATIONS, SCHEMA, isAlreadyApplied } from './schema';
import {
  type AwardRow,
  type BidRow,
  type BusyBlockRow,
  type CalendarChoiceRow,
  type CalendarEventRow,
  type EventJoinRow,
  type GuestRow,
  type ThreadRow,
  type TripRow,
  findContests,
  guestPayload,
  hostPayload,
  resolveEvents,
  tripSummary,
} from './views';
import {
  type CalendarSourceRow,
  addSource,
  afterDatesChanged,
  normalizeCalendarUrl,
  removeSource,
  replaceFile,
  resyncDue,
  resyncSource,
  visibilityField,
} from './calendar';
import {
  type Env,
  EXPIRY_HOURS_BEFORE_SLOT,
  HttpError,
  SOFT_HOLD_NUDGE_HOURS,
  addDays,
  badRequest,
  dateField,
  fidelityField,
  hoursBetween,
  isTime,
  json,
  newId,
  newToken,
  normalizeEmail,
  notFound,
  nowIso,
  optStr,
  readJson,
  RESERVED_SLUGS,
  relationshipField,
  slotInstant,
  slotKeyOf,
  slugify,
  str,
  tripWallClock,
} from './util';

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

const tripByHostToken = (env: Env, token: string) =>
  env.DB.prepare('SELECT * FROM trips WHERE host_token = ?').bind(token).first<TripRow>();

/** An invite link is either the readable slug or the older random token. */
const tripByInviteToken = (env: Env, token: string) =>
  env.DB.prepare('SELECT * FROM trips WHERE slug = ? OR invite_token = ?')
    .bind(token, token)
    .first<TripRow>();

/** A free, readable link name for a trip: its title, then -2, -3… if taken. */
async function uniqueSlug(env: Env, title: string): Promise<string> {
  const base = slugify(title);
  for (let n = 1; n < 200; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (RESERVED_SLUGS.has(candidate)) continue;
    const taken = await env.DB.prepare('SELECT 1 FROM trips WHERE slug = ? OR invite_token = ?')
      .bind(candidate, candidate)
      .first();
    if (!taken) return candidate;
  }
  return `${base}-${newToken().slice(0, 6)}`;
}

const guestByToken = (env: Env, token: string) =>
  env.DB.prepare('SELECT * FROM guests WHERE token = ?').bind(token).first<GuestRow>();

async function tripContext(env: Env, trip: TripRow) {
  const tripId = trip.id;
  const [guests, threads, blocks, bids, awards, events, choices, sources, joins] = await Promise.all([
    env.DB.prepare('SELECT * FROM guests WHERE trip_id = ? ORDER BY created_at')
      .bind(tripId)
      .all<GuestRow>(),
    env.DB.prepare('SELECT * FROM threads WHERE trip_id = ? ORDER BY updated_at')
      .bind(tripId)
      .all<ThreadRow>(),
    env.DB.prepare('SELECT * FROM busy_blocks WHERE trip_id = ?').bind(tripId).all<BusyBlockRow>(),
    env.DB.prepare('SELECT * FROM bids WHERE trip_id = ? ORDER BY created_at')
      .bind(tripId)
      .all<BidRow>(),
    env.DB.prepare('SELECT * FROM slot_awards WHERE trip_id = ?').bind(tripId).all<AwardRow>(),
    env.DB.prepare(
      'SELECT * FROM host_events WHERE trip_id = ? ORDER BY start_date, start_time',
    )
      .bind(tripId)
      .all<CalendarEventRow>(),
    env.DB.prepare('SELECT * FROM calendar_choices WHERE trip_id = ?')
      .bind(tripId)
      .all<CalendarChoiceRow>(),
    env.DB.prepare('SELECT * FROM calendar_sources WHERE trip_id = ? ORDER BY created_at')
      .bind(tripId)
      .all<CalendarSourceRow>(),
    env.DB.prepare('SELECT * FROM event_joins WHERE trip_id = ? ORDER BY joined_at')
      .bind(tripId)
      .all<EventJoinRow>(),
  ]);
  return {
    guests: guests.results,
    threads: threads.results,
    blocks: blocks.results,
    bids: bids.results,
    awards: awards.results,
    events: resolveEvents(trip, events.results, choices.results),
    // Counted before duplicates across calendars are merged, so each
    // calendar's count is what that calendar holds.
    sources: sources.results.map((src) => ({
      ...src,
      event_count: events.results.filter((e) => e.source_id === src.id).length,
    })),
    joins: joins.results,
  };
}

async function requireGuest(env: Env, token: string) {
  const guest = await guestByToken(env, token);
  if (!guest) throw notFound('that link is not valid any more');
  const trip = await env.DB.prepare('SELECT * FROM trips WHERE id = ?')
    .bind(guest.trip_id)
    .first<TripRow>();
  if (!trip) throw notFound('that trip is gone');
  const thread = await env.DB.prepare('SELECT * FROM threads WHERE trip_id = ? AND guest_id = ?')
    .bind(guest.trip_id, guest.id)
    .first<ThreadRow>();
  if (!thread) throw notFound('no plan thread for that guest');
  return { guest, trip, thread };
}

async function requireHost(env: Env, token: string) {
  const trip = await tripByHostToken(env, token);
  if (!trip) throw notFound('that host link is not valid');
  return trip;
}

const touch = 'updated_at = ?';

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

interface Ctx {
  env: Env;
  request: Request;
  url: URL;
  params: string[];
}

async function createTrip({ env, request }: Ctx): Promise<Response> {
  await requirePasscode(env, request);
  const body = await readJson(request);
  const title = str(body.title, 'trip name', 80);
  const hostName = str(body.hostName, 'your name', 60);
  const headline = str(body.headline, 'headline', 60);
  const startDate = dateField(body.startDate, 'start date');
  const endDate = dateField(body.endDate, 'end date');
  if (endDate < startDate) throw badRequest('the end date is before the start date');
  if (endDate > addDays(startDate, 90)) throw badRequest('trips are capped at 90 days');

  const rawBlocks = Array.isArray(body.busyBlocks) ? body.busyBlocks.slice(0, 20) : [];
  const blocks = rawBlocks.map((raw) => busyBlockFrom((raw ?? {}) as Record<string, unknown>));

  const trip: CreateTripResult = { hostToken: newToken(), inviteToken: newToken() };
  const tripId = newId('trip');
  const created = nowIso();
  const slug = await uniqueSlug(env, title);

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO trips (id, host_token, invite_token, slug, title, host_name, headline, start_date, end_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      tripId,
      trip.hostToken,
      trip.inviteToken,
      slug,
      title,
      hostName,
      headline,
      startDate,
      endDate,
      created,
    ),
    ...blocks.map((b) =>
      env.DB.prepare(
        `INSERT INTO busy_blocks (id, trip_id, label, start_date, end_date, start_time, end_time, weekdays)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        newId('bb'),
        tripId,
        b.label,
        b.startDate,
        b.endDate,
        b.startTime,
        b.endTime,
        b.weekdays,
      ),
    ),
  ]);

  return json(trip, 201);
}

/** Compare two strings without leaking how much of them matched. */
function sameSecret(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * The host passcode guards everything only the host does from the home page:
 * making trips, listing them, deleting them. Host links stay the credential
 * for a single trip; the passcode is the credential for the app itself. It
 * travels in a header, URI-encoded so any characters survive.
 */
async function requirePasscode(env: Env, request: Request): Promise<void> {
  const expected = env.HOST_PASSCODE?.trim();
  if (!expected) {
    throw new HttpError(
      503,
      'no host passcode is set yet — add HOST_PASSCODE in the Cloudflare dashboard',
    );
  }
  let given = '';
  try {
    given = decodeURIComponent(request.headers.get('x-host-passcode') ?? '').trim();
  } catch {
    // A mangled header counts as a wrong passcode.
  }
  if (!given || !sameSecret(given, expected)) {
    // A short pause makes guessing slow without needing any stored state.
    await new Promise((resolve) => setTimeout(resolve, 800));
    throw new HttpError(401, "that passcode isn't right");
  }
}

/** Every trip in the database, for the host's home page. */
async function listMyTrips({ env, request }: Ctx): Promise<Response> {
  await requirePasscode(env, request);
  const rows = await env.DB.prepare(
    'SELECT host_token, title, start_date, end_date, created_at FROM trips ORDER BY start_date DESC, created_at DESC',
  ).all<Pick<TripRow, 'host_token' | 'title' | 'start_date' | 'end_date' | 'created_at'>>();
  return json({
    trips: rows.results.map((r) => ({
      hostToken: r.host_token,
      title: r.title,
      startDate: r.start_date,
      endDate: r.end_date,
    })),
  });
}

/**
 * Delete a trip and everything under it: guests, plans, bids, calendars. Gone
 * for good, so every guest link for it stops working too.
 */
async function deleteTrip({ env, request, params }: Ctx): Promise<Response> {
  await requirePasscode(env, request);
  const trip = await tripByHostToken(env, params[0]);
  if (!trip) throw notFound('that trip is already gone');
  // Children first, in an order that is safe whether or not the database
  // enforces its ON DELETE CASCADE rules.
  await env.DB.batch(
    [
      'event_joins',
      'bids',
      'slot_awards',
      'threads',
      'host_events',
      'calendar_choices',
      'calendar_sources',
      'guests',
      'busy_blocks',
    ]
      .map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE trip_id = ?`).bind(trip.id))
      .concat(env.DB.prepare('DELETE FROM trips WHERE id = ?').bind(trip.id)),
  );
  return json({ deleted: true });
}

async function getInvite({ env, params }: Ctx): Promise<Response> {
  const trip = await tripByInviteToken(env, params[0]);
  if (!trip) throw notFound('that invite link is not valid');
  return json({ trip: tripSummary(trip) });
}

async function identify({ env, request, params }: Ctx): Promise<Response> {
  const trip = await tripByInviteToken(env, params[0]);
  if (!trip) throw notFound('that invite link is not valid');

  const body = await readJson(request);
  const name = str(body.name, 'your name', 60);
  const email = normalizeEmail(body.email);
  const relationship = relationshipField(body.relationship);

  const existing = await env.DB.prepare('SELECT * FROM guests WHERE trip_id = ? AND email = ?')
    .bind(trip.id, email)
    .first<GuestRow>();

  if (existing) {
    // Returning guest: keep their thread, refresh how they described themselves.
    await env.DB.prepare(`UPDATE guests SET name = ?, relationship = ? WHERE id = ?`)
      .bind(name, relationship, existing.id)
      .run();
    const result: IdentifyResult = { guestToken: existing.token, returning: true };
    return json(result);
  }

  const guestId = newId('g');
  const guestToken = newToken();
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO guests (id, trip_id, token, name, email, relationship, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(guestId, trip.id, guestToken, name, email, relationship, now),
    env.DB.prepare(
      `INSERT INTO threads (id, trip_id, guest_id, fidelity, state, updated_at)
       VALUES (?, ?, ?, 0, 'floated', ?)`,
    ).bind(newId('t'), trip.id, guestId, now),
  ]);

  const result: IdentifyResult = { guestToken, returning: false };
  return json(result, 201);
}

async function getGuest({ env, params }: Ctx): Promise<Response> {
  const { guest, trip, thread } = await requireGuest(env, params[0]);
  const ctx = await tripContext(env, trip);
  return json(
    guestPayload(
      trip,
      guest,
      thread,
      ctx.threads,
      ctx.blocks,
      ctx.bids,
      ctx.awards,
      ctx.guests,
      ctx.events,
      ctx.joins,
      new Date(),
    ),
  );
}

async function putAvailability({ env, request, params }: Ctx): Promise<Response> {
  const { guest, trip, thread } = await requireGuest(env, params[0]);
  const body = await readJson(request);

  const fidelity = fidelityField(body.fidelity);
  const planNote = optStr(body.planNote, 'the plan', 140);
  const plusOne = optStr(body.plusOne, 'their name', 60);
  const inTrip = (date: string) => date >= trip.start_date && date <= trip.end_date;

  let slotDate: string | null = null;
  let slotTime: string | null = null;
  let candidateDates: string[] = [];

  if (fidelity === 1) {
    // "A day or two" means as many days as they like — every one that works.
    const raw = Array.isArray(body.candidateDates) ? body.candidateDates : [];
    if (raw.length === 0) throw badRequest('pick at least one day that works');
    if (raw.length > 30) throw badRequest('that is a lot of days — pick your best few');
    candidateDates = [
      ...new Set(raw.map((d, i) => dateField(d, `day ${i + 1}`))),
    ].sort();
    for (const date of candidateDates) {
      if (!inTrip(date)) throw badRequest(`${date} is outside the trip`);
    }
  }

  if (fidelity === 2) {
    slotDate = dateField(body.slotDate, 'the day');
    if (!inTrip(slotDate)) throw badRequest('that day is outside the trip');
    if (!isTime(body.slotTime)) throw badRequest('pick a time like 19:00');
    slotTime = body.slotTime;
  }

  // Claiming a free exact slot soft-holds it straight away. If someone else
  // already holds it, both sides stay candidates and the bidding war opens.
  const ctx = await tripContext(env, trip);
  const others = ctx.threads.filter((t) => t.guest_id !== guest.id);
  let state: ThreadState = fidelity === 0 ? 'floated' : 'candidate';
  let softHeldAt: string | null = null;

  if (fidelity === 2 && slotDate && slotTime) {
    const key = slotKeyOf(slotDate, slotTime);
    const rivals = others.filter(
      (t) =>
        t.slot_date &&
        slotKeyOf(t.slot_date, t.slot_time) === key &&
        t.state !== 'released' &&
        t.fidelity === 2,
    );
    // A slot both sides already locked in is gone, and a bidding war cannot
    // reopen it — say so rather than parking the guest as a silent candidate.
    if (rivals.some((t) => t.state === 'confirmed')) {
      throw badRequest('that exact slot is already locked in — try another time');
    }
    if (rivals.length === 0) {
      state = 'soft_held';
      softHeldAt = nowIso();
    }
    // Otherwise both stay candidates and the bidding war opens.
  }

  const now = nowIso();
  await env.DB.prepare(
    `UPDATE threads
        SET fidelity = ?, slot_date = ?, slot_time = ?, candidate_dates = ?,
            plan_note = ?, plus_one = ?, state = ?, soft_held_at = ?,
            guest_locked_at = NULL, host_locked_at = NULL,
            nudged_at = NULL, released_reason = NULL, ${touch}
      WHERE id = ?`,
  )
    .bind(
      fidelity,
      slotDate,
      slotTime,
      candidateDates.join(','),
      planNote,
      plusOne,
      state,
      softHeldAt,
      now,
      thread.id,
    )
    .run();

  return getGuest({ env, request, url: new URL(request.url), params });
}

async function guestConfirm({ env, request, params }: Ctx): Promise<Response> {
  const { thread } = await requireGuest(env, params[0]);
  // The gate that stops a day-level plan being confirmed with no time on it.
  if (thread.state === 'needs_time' || !thread.slot_time) {
    throw badRequest('add a time first, then you can lock it in');
  }
  if (thread.state !== 'soft_held' && thread.state !== 'confirmed') {
    throw badRequest('this slot is not being held for you yet');
  }
  const now = nowIso();
  const confirmed = !!thread.host_locked_at;
  await env.DB.prepare(
    `UPDATE threads SET guest_locked_at = ?, state = ?, ${touch} WHERE id = ?`,
  )
    .bind(now, confirmed ? 'confirmed' : 'soft_held', now, thread.id)
    .run();
  return getGuest({ env, request, url: new URL(request.url), params });
}

async function guestRelease({ env, request, params }: Ctx): Promise<Response> {
  const { thread } = await requireGuest(env, params[0]);
  const now = nowIso();
  // Letting a slot go drops the guest back to "no plan yet" so they can pick
  // again, rather than deleting their thread and losing the host's context.
  await env.DB.prepare(
    `UPDATE threads
        SET state = 'floated', fidelity = 0, slot_date = NULL, slot_time = NULL,
            candidate_dates = '', soft_held_at = NULL, guest_locked_at = NULL,
            host_locked_at = NULL, nudged_at = NULL, released_reason = NULL, ${touch}
      WHERE id = ?`,
  )
    .bind(now, thread.id)
    .run();
  return getGuest({ env, request, url: new URL(request.url), params });
}

async function placeBid({ env, request, params }: Ctx): Promise<Response> {
  const { guest, trip, thread } = await requireGuest(env, params[0]);
  const body = await readJson(request);
  const text = str(body.text, 'your bid', 140);

  if (!thread.slot_date || !thread.slot_time) throw badRequest('you have no exact slot to bid on');
  const key = slotKeyOf(thread.slot_date, thread.slot_time);

  const ctx = await tripContext(env, trip);
  const contests = findContests(ctx.threads, ctx.awards);
  const contending = contests.get(key);
  if (!contending?.some((t) => t.guest_id === guest.id)) {
    throw badRequest('nobody is contesting this slot');
  }

  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO bids (id, trip_id, slot_key, guest_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(newId('bid'), trip.id, key, guest.id, text, now),
  ]);

  return getGuest({ env, request, url: new URL(request.url), params });
}

/**
 * Tag along to one of the host's own plans. This sits beside the guest's own
 * plan rather than replacing it, so a guest can join as many of the host's
 * events as they like. Joining is the guest's "I'm in"; the host confirms.
 * Any number of guests can join the same event: never a bidding war.
 */
async function joinEvent({ env, request, params }: Ctx): Promise<Response> {
  const { trip, guest } = await requireGuest(env, params[0]);
  const body = await readJson(request);
  const eventId = str(body.eventId, 'eventId', 300);

  const ctx = await tripContext(env, trip);
  const event = ctx.events.find((e) => e.id === eventId);
  if (!event || event.visibility !== 'shown') {
    throw notFound('that plan is not open to join any more');
  }
  const today = tripWallClock(new Date());
  if (event.end_date < today.date) throw badRequest('that plan already happened');

  await env.DB.prepare(
    `INSERT INTO event_joins (trip_id, event_id, guest_id, joined_at, confirmed_at)
     VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT (trip_id, event_id, guest_id) DO NOTHING`,
  )
    .bind(trip.id, event.id, guest.id, nowIso())
    .run();

  return getGuest({ env, request, url: new URL(request.url), params });
}

/** Drop out of one tag-along. The guest's own plan is untouched. */
async function leaveEvent({ env, request, params }: Ctx): Promise<Response> {
  const { trip, guest } = await requireGuest(env, params[0]);
  const body = await readJson(request);
  const eventId = str(body.eventId, 'eventId', 300);
  await env.DB.prepare(
    'DELETE FROM event_joins WHERE trip_id = ? AND event_id = ? AND guest_id = ?',
  )
    .bind(trip.id, eventId, guest.id)
    .run();
  return getGuest({ env, request, url: new URL(request.url), params });
}

/** The host says yes to a tag-along. */
async function confirmTagAlong({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const eventId = str(body.eventId, 'eventId', 300);
  const guestId = str(body.guestId, 'guestId', 60);
  await env.DB.prepare(
    `UPDATE event_joins SET confirmed_at = COALESCE(confirmed_at, ?)
      WHERE trip_id = ? AND event_id = ? AND guest_id = ?`,
  )
    .bind(nowIso(), trip.id, eventId, guestId)
    .run();
  return getHost({ env, request, url, params });
}

/** The host takes someone off a plan (or says no to a request). */
async function removeTagAlong({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const eventId = str(body.eventId, 'eventId', 300);
  const guestId = str(body.guestId, 'guestId', 60);
  await env.DB.prepare(
    'DELETE FROM event_joins WHERE trip_id = ? AND event_id = ? AND guest_id = ?',
  )
    .bind(trip.id, eventId, guestId)
    .run();
  return getHost({ env, request, url, params });
}

async function getHost({ env, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const ctx = await tripContext(env, trip);
  return json(
    hostPayload(
      trip,
      ctx.guests,
      ctx.threads,
      ctx.blocks,
      ctx.bids,
      ctx.awards,
      ctx.events,
      ctx.sources,
      ctx.joins,
      url.origin,
    ),
  );
}

async function hostLock({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const threadId = str(body.threadId, 'threadId', 60);
  const thread = await env.DB.prepare('SELECT * FROM threads WHERE id = ? AND trip_id = ?')
    .bind(threadId, trip.id)
    .first<ThreadRow>();
  if (!thread) throw notFound('no such plan');
  if (thread.state === 'released') throw badRequest('that plan was released');
  // Both a day and a time have to exist before anyone can lock it in. A plan
  // missing its time goes through pick-day → the guest adds a time instead.
  if (!thread.slot_date) throw badRequest('pick which day works first');
  if (!thread.slot_time) {
    throw badRequest('this plan has no time yet — ask them to add one first');
  }

  const now = nowIso();
  const confirmed = !!thread.guest_locked_at;
  await env.DB.prepare(
    `UPDATE threads SET host_locked_at = ?, state = ?, soft_held_at = COALESCE(soft_held_at, ?), ${touch}
      WHERE id = ?`,
  )
    .bind(now, confirmed ? 'confirmed' : 'soft_held', now, now, thread.id)
    .run();

  return getHost({ env, request, url, params });
}

/**
 * The host settles which day a vague plan lands on, which hands the plan back
 * to the guest for a time. This is the missing step that let a "day or two"
 * plan get confirmed with no time attached.
 */
async function pickDay({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const threadId = str(body.threadId, 'threadId', 60);
  const date = dateField(body.date, 'the day');
  if (date < trip.start_date || date > trip.end_date) {
    throw badRequest('that day is outside the trip');
  }

  const thread = await env.DB.prepare('SELECT * FROM threads WHERE id = ? AND trip_id = ?')
    .bind(threadId, trip.id)
    .first<ThreadRow>();
  if (!thread) throw notFound('no such plan');

  const now = nowIso();
  await env.DB.prepare(
    `UPDATE threads
        SET slot_date = ?, slot_time = NULL, state = 'needs_time', fidelity = 1,
            soft_held_at = NULL, guest_locked_at = NULL, host_locked_at = NULL,
            nudged_at = NULL, released_reason = NULL, ${touch}
      WHERE id = ?`,
  )
    .bind(date, now, thread.id)
    .run();

  return getHost({ env, request, url, params });
}

/** Turn a plan down, or undo a hold, without deleting the thread. */
async function hostRelease({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const threadId = str(body.threadId, 'threadId', 60);
  const now = nowIso();
  await env.DB.prepare(
    `UPDATE threads
        SET state = 'floated', fidelity = 0, slot_date = NULL, slot_time = NULL,
            candidate_dates = '', soft_held_at = NULL, guest_locked_at = NULL,
            host_locked_at = NULL, nudged_at = NULL, released_reason = NULL, ${touch}
      WHERE id = ? AND trip_id = ?`,
  )
    .bind(now, threadId, trip.id)
    .run();
  return getHost({ env, request, url, params });
}

async function awardSlot({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const slotKey = str(body.slotKey, 'slotKey', 40);
  const winnerId = str(body.guestId, 'guestId', 60);

  const ctx = await tripContext(env, trip);
  const contending = findContests(ctx.threads, ctx.awards).get(slotKey);
  if (!contending) throw badRequest('that slot is not contested');
  const winner = contending.find((t) => t.guest_id === winnerId);
  if (!winner) throw badRequest('that guest is not bidding on this slot');

  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      'INSERT OR REPLACE INTO slot_awards (trip_id, slot_key, winner_id, awarded_at) VALUES (?, ?, ?, ?)',
    ).bind(trip.id, slotKey, winnerId, now),
    env.DB.prepare(
      `UPDATE threads SET state = 'soft_held', soft_held_at = ?, released_reason = NULL, ${touch} WHERE id = ?`,
    ).bind(now, now, winner.id),
    // Everyone else loses the slot but keeps their thread, so they can pick again.
    ...contending
      .filter((t) => t.id !== winner.id)
      .map((t) =>
        env.DB.prepare(
          `UPDATE threads
              SET state = 'released', released_reason = 'outbid', slot_time = NULL,
                  soft_held_at = NULL, guest_locked_at = NULL, host_locked_at = NULL, ${touch}
            WHERE id = ?`,
        ).bind(now, t.id),
      ),
  ]);

  return getHost({ env, request, url, params });
}

async function mergeThreads({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const ids = Array.isArray(body.threadIds) ? body.threadIds : [];
  if (ids.length < 2) throw badRequest('pick at least two plans to merge');
  if (ids.length > 12) throw badRequest('that is too many plans for one party');
  const threadIds = ids.map((id, i) => str(id, `threadIds[${i}]`, 60));

  const placeholders = threadIds.map(() => '?').join(',');
  const found = await env.DB.prepare(
    `SELECT * FROM threads WHERE trip_id = ? AND id IN (${placeholders})`,
  )
    .bind(trip.id, ...threadIds)
    .all<ThreadRow>();
  if (found.results.length !== threadIds.length) throw badRequest('one of those plans is gone');

  // Reuse an existing party if any of the selected threads is already in one.
  const partyId = found.results.find((t) => t.party_id)?.party_id ?? newId('party');
  const now = nowIso();
  await env.DB.batch(
    found.results.map((t) =>
      env.DB.prepare(`UPDATE threads SET party_id = ?, ${touch} WHERE id = ?`).bind(
        partyId,
        now,
        t.id,
      ),
    ),
  );

  return getHost({ env, request, url, params });
}

async function unmergeThread({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const threadId = str(body.threadId, 'threadId', 60);
  const now = nowIso();
  await env.DB.prepare(`UPDATE threads SET party_id = NULL, ${touch} WHERE id = ? AND trip_id = ?`)
    .bind(now, threadId, trip.id)
    .run();
  return getHost({ env, request, url, params });
}

// --- trip settings ---------------------------------------------------------

async function updateTrip({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const title = str(body.title, 'trip name', 80);
  const hostName = str(body.hostName, 'your name', 60);
  const headline = str(body.headline, 'headline', 60);
  const startDate = dateField(body.startDate, 'start date');
  const endDate = dateField(body.endDate, 'end date');
  if (endDate < startDate) throw badRequest('the end date is before the start date');
  if (endDate > addDays(startDate, 90)) throw badRequest('trips are capped at 90 days');

  await env.DB.prepare(
    `UPDATE trips SET title = ?, host_name = ?, headline = ?, start_date = ?, end_date = ?
      WHERE id = ?`,
  )
    .bind(title, hostName, headline, startDate, endDate, trip.id)
    .run();

  // New dates mean a different slice of each calendar.
  if (startDate !== trip.start_date || endDate !== trip.end_date) {
    await afterDatesChanged(env, { ...trip, start_date: startDate, end_date: endDate });
  }

  return getHost({ env, request, url, params });
}

// --- the host's own calendar -----------------------------------------------

async function requireSource(env: Env, trip: TripRow, id: string): Promise<CalendarSourceRow> {
  const source = await env.DB.prepare('SELECT * FROM calendar_sources WHERE id = ? AND trip_id = ?')
    .bind(id, trip.id)
    .first<CalendarSourceRow>();
  if (!source) throw notFound('no such calendar');
  return source;
}

/** Connect another published calendar link. */
async function addCalendarLink({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  await addSource(env, trip, { kind: 'url', url: normalizeCalendarUrl(body.url) });
  return getHost({ env, request, url, params });
}

/** A one-off .ics upload, for a calendar the host would rather not publish. */
async function readIcsBody(request: Request): Promise<{ ics: string; fileName: string | null }> {
  const body = await readJson(request, 5_500_000);
  if (typeof body.ics !== 'string' || !body.ics.trim()) throw badRequest('pick an .ics file');
  if (body.ics.length > 5_000_000) throw badRequest('that calendar is too big to read');
  const fileName =
    typeof body.fileName === 'string' && body.fileName.trim() ? body.fileName.trim() : null;
  return { ics: body.ics, fileName };
}

async function addCalendarFile({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const { ics, fileName } = await readIcsBody(request);
  await addSource(env, trip, { kind: 'file', text: ics, fileName });
  return getHost({ env, request, url, params });
}

async function replaceCalendarFile({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const source = await requireSource(env, trip, params[1]);
  const { ics } = await readIcsBody(request);
  await replaceFile(env, trip, source, ics);
  return getHost({ env, request, url, params });
}

/** Re-read one linked calendar. The app calls this once per calendar for "sync all". */
async function syncCalendar({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const source = await requireSource(env, trip, params[1]);
  if (source.kind !== 'url') throw badRequest('upload a fresh file to update that one');
  await resyncSource(env, trip, source);
  return getHost({ env, request, url, params });
}

/**
 * Remove a calendar and its events. Per-event choices stay, in case the same
 * calendar comes back; tag-alongs to its events stay too, and reappear if it
 * does.
 */
async function deleteCalendar({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  await requireSource(env, trip, params[1]);
  await removeSource(env, trip, params[1]);
  return getHost({ env, request, url, params });
}

async function setEventVisibility({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const uid = str(body.uid, 'uid', 300);
  const visibility = visibilityField(body.visibility);
  await env.DB.prepare(
    `INSERT INTO calendar_choices (trip_id, uid, visibility) VALUES (?, ?, ?)
     ON CONFLICT (trip_id, uid) DO UPDATE SET visibility = excluded.visibility`,
  )
    .bind(trip.id, uid, visibility)
    .run();
  return getHost({ env, request, url, params });
}

/**
 * Change what events start as. With resetChoices, every per-event pick goes
 * too, so the whole calendar follows the new default.
 */
async function setDefaultVisibility({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const visibility = visibilityField(body.defaultVisibility, 'default');
  const statements = [
    env.DB.prepare('UPDATE trips SET calendar_default = ? WHERE id = ?').bind(visibility, trip.id),
  ];
  if (body.resetChoices === true) {
    statements.push(env.DB.prepare('DELETE FROM calendar_choices WHERE trip_id = ?').bind(trip.id));
  }
  await env.DB.batch(statements);
  return getHost({ env, request, url, params });
}


/** Read and validate one busy block from a request body. */
function busyBlockFrom(body: Record<string, unknown>) {
  const label = str(body.label, 'what is it', 40);
  const startDate = dateField(body.startDate, 'block start');
  const endDate = dateField(body.endDate, 'block end');
  if (endDate < startDate) throw badRequest('that block ends before it starts');

  // Times are optional, but come as a pair: either it is all day or it is not.
  const hasStart = body.startTime != null && body.startTime !== '';
  const hasEnd = body.endTime != null && body.endTime !== '';
  if (hasStart !== hasEnd) throw badRequest('a block needs both a start and an end time');
  let startTime: string | null = null;
  let endTime: string | null = null;
  if (hasStart && hasEnd) {
    if (!isTime(body.startTime) || !isTime(body.endTime)) {
      throw badRequest('times look like 09:30');
    }
    startTime = body.startTime;
    endTime = body.endTime;
    if (endTime <= startTime) throw badRequest('the block ends before it starts');
  }

  const rawDays = Array.isArray(body.weekdays) ? body.weekdays : [];
  const weekdays = [...new Set(rawDays.map(Number))].filter(
    (d) => Number.isInteger(d) && d >= 0 && d <= 6,
  );

  return { label, startDate, endDate, startTime, endTime, weekdays: weekdays.sort().join('') };
}

async function addBusyBlock({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const existing = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM busy_blocks WHERE trip_id = ?',
  )
    .bind(trip.id)
    .first<{ n: number }>();
  if ((existing?.n ?? 0) >= 40) throw badRequest('that is enough blocks for one trip');

  const block = busyBlockFrom(await readJson(request));
  await env.DB.prepare(
    `INSERT INTO busy_blocks (id, trip_id, label, start_date, end_date, start_time, end_time, weekdays)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      newId('bb'),
      trip.id,
      block.label,
      block.startDate,
      block.endDate,
      block.startTime,
      block.endTime,
      block.weekdays,
    )
    .run();

  return getHost({ env, request, url, params });
}

async function deleteBusyBlock({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  await env.DB.prepare('DELETE FROM busy_blocks WHERE id = ? AND trip_id = ?')
    .bind(params[1], trip.id)
    .run();
  return getHost({ env, request, url, params });
}

// --- removing people -------------------------------------------------------

/**
 * Remove one guest and everything attached to them. Destructive and not
 * undoable, so the UI asks twice before calling it.
 */
async function deleteGuest({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const guestId = params[1];
  const guest = await env.DB.prepare('SELECT * FROM guests WHERE id = ? AND trip_id = ?')
    .bind(guestId, trip.id)
    .first<GuestRow>();
  if (!guest) throw notFound('no such guest');

  await env.DB.batch([
    env.DB.prepare('DELETE FROM bids WHERE trip_id = ? AND guest_id = ?').bind(trip.id, guestId),
    env.DB.prepare('DELETE FROM slot_awards WHERE trip_id = ? AND winner_id = ?').bind(
      trip.id,
      guestId,
    ),
    env.DB.prepare('DELETE FROM threads WHERE trip_id = ? AND guest_id = ?').bind(trip.id, guestId),
    env.DB.prepare('DELETE FROM event_joins WHERE trip_id = ? AND guest_id = ?').bind(
      trip.id,
      guestId,
    ),
    env.DB.prepare('DELETE FROM guests WHERE id = ? AND trip_id = ?').bind(guestId, trip.id),
  ]);

  return getHost({ env, request, url, params });
}

/**
 * Clear every guest from the trip, keeping the trip and its busy blocks. This
 * is the "I have finished testing" button; the UI requires typed confirmation.
 */
async function resetGuests({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  if (body.confirm !== 'remove everyone') {
    throw badRequest('that needs confirming');
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM bids WHERE trip_id = ?').bind(trip.id),
    env.DB.prepare('DELETE FROM slot_awards WHERE trip_id = ?').bind(trip.id),
    env.DB.prepare('DELETE FROM threads WHERE trip_id = ?').bind(trip.id),
    env.DB.prepare('DELETE FROM event_joins WHERE trip_id = ?').bind(trip.id),
    env.DB.prepare('DELETE FROM guests WHERE trip_id = ?').bind(trip.id),
  ]);

  return getHost({ env, request, url, params });
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

const TOKEN = '([a-z0-9]{8,48})';
/** A readable slug ("nyc-climate-week") or an older random invite token. */
const INVITE = '([a-z0-9][a-z0-9-]{1,58})';
const ID = '([a-z0-9_]{4,40})';

const routes: { method: string; pattern: RegExp; handler: (ctx: Ctx) => Promise<Response> }[] = [
  { method: 'POST', pattern: /^\/api\/trips$/, handler: createTrip },
  { method: 'GET', pattern: /^\/api\/my-trips$/, handler: listMyTrips },
  { method: 'DELETE', pattern: new RegExp(`^/api/my-trips/${TOKEN}$`), handler: deleteTrip },
  { method: 'GET', pattern: new RegExp(`^/api/invite/${INVITE}$`), handler: getInvite },
  { method: 'POST', pattern: new RegExp(`^/api/invite/${INVITE}/identify$`), handler: identify },
  { method: 'GET', pattern: new RegExp(`^/api/guest/${TOKEN}$`), handler: getGuest },
  {
    method: 'PUT',
    pattern: new RegExp(`^/api/guest/${TOKEN}/availability$`),
    handler: putAvailability,
  },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/confirm$`), handler: guestConfirm },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/release$`), handler: guestRelease },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/bid$`), handler: placeBid },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/join$`), handler: joinEvent },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/leave$`), handler: leaveEvent },
  { method: 'GET', pattern: new RegExp(`^/api/host/${TOKEN}$`), handler: getHost },
  { method: 'PUT', pattern: new RegExp(`^/api/host/${TOKEN}/trip$`), handler: updateTrip },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/lock$`), handler: hostLock },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/pick-day$`), handler: pickDay },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/release$`), handler: hostRelease },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/award$`), handler: awardSlot },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/merge$`), handler: mergeThreads },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/unmerge$`), handler: unmergeThread },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/busy-blocks$`),
    handler: addBusyBlock,
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/api/host/${TOKEN}/busy-blocks/([a-z0-9_]{4,40})$`),
    handler: deleteBusyBlock,
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/api/host/${TOKEN}/guests/([a-z0-9_]{4,40})$`),
    handler: deleteGuest,
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/reset-guests$`),
    handler: resetGuests,
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/calendars$`),
    handler: addCalendarLink,
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/calendars/file$`),
    handler: addCalendarFile,
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/calendars/${ID}/sync$`),
    handler: syncCalendar,
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/calendars/${ID}/file$`),
    handler: replaceCalendarFile,
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/api/host/${TOKEN}/calendars/${ID}$`),
    handler: deleteCalendar,
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/tag-alongs/confirm$`),
    handler: confirmTagAlong,
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/host/${TOKEN}/tag-alongs/remove$`),
    handler: removeTagAlong,
  },
  {
    method: 'PUT',
    pattern: new RegExp(`^/api/host/${TOKEN}/calendar/visibility$`),
    handler: setEventVisibility,
  },
  {
    method: 'PUT',
    pattern: new RegExp(`^/api/host/${TOKEN}/calendar/default$`),
    handler: setDefaultVisibility,
  },
];

/**
 * Create the tables if they are not there yet, once per isolate. This is what
 * lets a brand-new, empty D1 database work with no migration step: make the
 * database in the dashboard, deploy, and the first request sets it up.
 */
let schemaReady: Promise<void> | null = null;

function ensureSchema(env: Env): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const statement of SCHEMA) await env.DB.prepare(statement).run();
      // Columns added after the first deploy, for databases that already exist.
      for (const statement of MIGRATIONS) {
        try {
          await env.DB.prepare(statement).run();
        } catch (err) {
          if (!isAlreadyApplied(err)) throw err;
        }
      }
      // Trips made before readable links existed get one from their title.
      const missing = await env.DB.prepare('SELECT id, title FROM trips WHERE slug IS NULL').all<{
        id: string;
        title: string;
      }>();
      for (const row of missing.results) {
        try {
          const slug = await uniqueSlug(env, row.title);
          await env.DB.prepare('UPDATE trips SET slug = ? WHERE id = ? AND slug IS NULL')
            .bind(slug, row.id)
            .run();
        } catch (err) {
          console.error('slug backfill failed', err); // retried on the next cold start
        }
      }
    })().catch((err: unknown) => {
      // Do not cache a failure, or this isolate can never recover.
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  for (const route of routes) {
    const match = route.pattern.exec(url.pathname);
    if (!match) continue;
    if (route.method !== request.method) return json({ error: 'method not allowed' }, 405);
    return route.handler({ env, request, url, params: match.slice(1) });
  }
  return json({ error: 'no such endpoint' }, 404);
}

/**
 * The trip state machine's clock: release soft-holds that were never locked
 * in, and stamp the 72h check-in so a notifier could pick it up later. The
 * in-app nudge is derived from the hold's age, so it shows with or without
 * this having run.
 */
async function runScheduled(env: Env): Promise<{ expired: number; nudged: number }> {
  const held = await env.DB.prepare(
    `SELECT * FROM threads WHERE state = 'soft_held' AND slot_date IS NOT NULL`,
  ).all<ThreadRow>();

  const now = new Date();
  const expiring: string[] = [];
  const nudging: string[] = [];

  for (const thread of held.results) {
    const hoursUntil = hoursBetween(now, slotInstant(thread.slot_date!, thread.slot_time));
    const bothLocked = thread.guest_locked_at && thread.host_locked_at;
    if (bothLocked) continue;
    if (hoursUntil <= EXPIRY_HOURS_BEFORE_SLOT) {
      expiring.push(thread.id);
      continue;
    }
    const heldHours = thread.soft_held_at
      ? hoursBetween(new Date(thread.soft_held_at), now)
      : 0;
    if (!thread.nudged_at && !thread.guest_locked_at && heldHours >= SOFT_HOLD_NUDGE_HOURS) {
      nudging.push(thread.id);
    }
  }

  const stamp = nowIso();
  const statements = [
    ...expiring.map((id) =>
      env.DB.prepare(
        `UPDATE threads
            SET state = 'released', released_reason = 'expired', soft_held_at = NULL,
                guest_locked_at = NULL, host_locked_at = NULL, updated_at = ?
          WHERE id = ?`,
      ).bind(stamp, id),
    ),
    ...nudging.map((id) =>
      env.DB.prepare('UPDATE threads SET nudged_at = ? WHERE id = ?').bind(stamp, id),
    ),
  ];
  if (statements.length) await env.DB.batch(statements);
  return { expired: expiring.length, nudged: nudging.length };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        await ensureSchema(env);
        return await handleApi(request, env, url);
      } catch (err) {
        if (err instanceof HttpError) return json({ error: err.message }, err.status);
        console.error('unhandled', err);
        return json({ error: 'something broke on our side' }, 500);
      }
    }

    // Everything else is the built frontend.
    return env.ASSETS.fetch(request);
  },

  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await ensureSchema(env);
    const result = await runScheduled(env);
    // Keep each linked calendar current. A failure is recorded on the trip,
    // so one broken link cannot stop the rest.
    const synced = await resyncDue(env).catch((err: unknown) => {
      console.error('calendar sync', err);
      return 0;
    });
    console.log(
      `cron: released ${result.expired}, nudged ${result.nudged}, calendars synced ${synced}`,
    );
  },
};
