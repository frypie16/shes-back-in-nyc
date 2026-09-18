import type { CreateTripResult, IdentifyResult, ThreadState } from '../shared/types';
import { SCHEMA } from './schema';
import {
  type AwardRow,
  type BidRow,
  type BusyBlockRow,
  type GuestRow,
  type ThreadRow,
  type TripRow,
  findContests,
  guestPayload,
  hostPayload,
  tripSummary,
} from './views';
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
  relationshipField,
  slotInstant,
  slotKeyOf,
  str,
} from './util';

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

const tripByHostToken = (env: Env, token: string) =>
  env.DB.prepare('SELECT * FROM trips WHERE host_token = ?').bind(token).first<TripRow>();

const tripByInviteToken = (env: Env, token: string) =>
  env.DB.prepare('SELECT * FROM trips WHERE invite_token = ?').bind(token).first<TripRow>();

const guestByToken = (env: Env, token: string) =>
  env.DB.prepare('SELECT * FROM guests WHERE token = ?').bind(token).first<GuestRow>();

async function tripContext(env: Env, tripId: string) {
  const [guests, threads, blocks, bids, awards] = await Promise.all([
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
  ]);
  return {
    guests: guests.results,
    threads: threads.results,
    blocks: blocks.results,
    bids: bids.results,
    awards: awards.results,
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
  const body = await readJson(request);
  const title = str(body.title, 'trip name', 80);
  const hostName = str(body.hostName, 'your name', 60);
  const headline = str(body.headline, 'headline', 60);
  const startDate = dateField(body.startDate, 'start date');
  const endDate = dateField(body.endDate, 'end date');
  if (endDate < startDate) throw badRequest('the end date is before the start date');
  if (endDate > addDays(startDate, 90)) throw badRequest('trips are capped at 90 days');

  const rawBlocks = Array.isArray(body.busyBlocks) ? body.busyBlocks.slice(0, 20) : [];
  const blocks = rawBlocks.map((raw) => {
    const b = (raw ?? {}) as Record<string, unknown>;
    const blockStart = dateField(b.startDate, 'busy block start');
    const blockEnd = dateField(b.endDate, 'busy block end');
    if (blockEnd < blockStart) throw badRequest('a busy block ends before it starts');
    return { label: str(b.label, 'busy block name', 40), startDate: blockStart, endDate: blockEnd };
  });

  const trip: CreateTripResult = { hostToken: newToken(), inviteToken: newToken() };
  const tripId = newId('trip');
  const created = nowIso();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO trips (id, host_token, invite_token, title, host_name, headline, start_date, end_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      tripId,
      trip.hostToken,
      trip.inviteToken,
      title,
      hostName,
      headline,
      startDate,
      endDate,
      created,
    ),
    ...blocks.map((b) =>
      env.DB.prepare(
        'INSERT INTO busy_blocks (id, trip_id, label, start_date, end_date) VALUES (?, ?, ?, ?, ?)',
      ).bind(newId('bb'), tripId, b.label, b.startDate, b.endDate),
    ),
  ]);

  return json(trip, 201);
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
  const ctx = await tripContext(env, trip.id);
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

  let slotDate: string | null = null;
  let slotTime: string | null = null;
  if (fidelity >= 1) {
    slotDate = dateField(body.slotDate, 'the day');
    if (slotDate < trip.start_date || slotDate > trip.end_date) {
      throw badRequest('that day is outside the trip');
    }
  }
  if (fidelity === 2) {
    if (!isTime(body.slotTime)) throw badRequest('pick a time like 19:00');
    slotTime = body.slotTime;
  }

  // Claiming a free exact slot soft-holds it straight away. If someone else
  // already holds it, both sides stay candidates and the bidding war opens.
  const ctx = await tripContext(env, trip.id);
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
        SET fidelity = ?, slot_date = ?, slot_time = ?, plan_note = ?, plus_one = ?,
            state = ?, soft_held_at = ?, guest_locked_at = NULL, host_locked_at = NULL,
            nudged_at = NULL, released_reason = NULL, ${touch}
      WHERE id = ?`,
  )
    .bind(fidelity, slotDate, slotTime, planNote, plusOne, state, softHeldAt, now, thread.id)
    .run();

  return getGuest({ env, request, url: new URL(request.url), params });
}

async function guestConfirm({ env, request, params }: Ctx): Promise<Response> {
  const { thread } = await requireGuest(env, params[0]);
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
            soft_held_at = NULL, guest_locked_at = NULL, host_locked_at = NULL,
            nudged_at = NULL, released_reason = NULL, ${touch}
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

  const ctx = await tripContext(env, trip.id);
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

async function getHost({ env, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const ctx = await tripContext(env, trip.id);
  return json(
    hostPayload(trip, ctx.guests, ctx.threads, ctx.blocks, ctx.bids, ctx.awards, url.origin),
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
  // There has to be a day to hold before anyone can lock it in.
  if (!thread.slot_date) throw badRequest('that guest has no day picked yet');
  if (thread.state === 'released') throw badRequest('that plan was released');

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

async function awardSlot({ env, request, params, url }: Ctx): Promise<Response> {
  const trip = await requireHost(env, params[0]);
  const body = await readJson(request);
  const slotKey = str(body.slotKey, 'slotKey', 40);
  const winnerId = str(body.guestId, 'guestId', 60);

  const ctx = await tripContext(env, trip.id);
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

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

const TOKEN = '([a-z0-9]{8,48})';

const routes: { method: string; pattern: RegExp; handler: (ctx: Ctx) => Promise<Response> }[] = [
  { method: 'POST', pattern: /^\/api\/trips$/, handler: createTrip },
  { method: 'GET', pattern: new RegExp(`^/api/invite/${TOKEN}$`), handler: getInvite },
  { method: 'POST', pattern: new RegExp(`^/api/invite/${TOKEN}/identify$`), handler: identify },
  { method: 'GET', pattern: new RegExp(`^/api/guest/${TOKEN}$`), handler: getGuest },
  {
    method: 'PUT',
    pattern: new RegExp(`^/api/guest/${TOKEN}/availability$`),
    handler: putAvailability,
  },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/confirm$`), handler: guestConfirm },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/release$`), handler: guestRelease },
  { method: 'POST', pattern: new RegExp(`^/api/guest/${TOKEN}/bid$`), handler: placeBid },
  { method: 'GET', pattern: new RegExp(`^/api/host/${TOKEN}$`), handler: getHost },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/lock$`), handler: hostLock },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/award$`), handler: awardSlot },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/merge$`), handler: mergeThreads },
  { method: 'POST', pattern: new RegExp(`^/api/host/${TOKEN}/unmerge$`), handler: unmergeThread },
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
    console.log(`cron: released ${result.expired}, nudged ${result.nudged}`);
  },
};
