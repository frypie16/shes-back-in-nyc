import type {
  BidView,
  BusyBlock,
  BusyDay,
  CalendarDay,
  ContestView,
  DayMark,
  Fidelity,
  GuestPayload,
  HostContestRow,
  HostPayload,
  HostThreadRow,
  MergeRequestRow,
  Relationship,
  ThreadState,
  ThreadView,
  TripSummary,
} from '../shared/types';
import {
  BID_WINDOW_HOURS,
  EXPIRY_HOURS_BEFORE_SLOT,
  SOFT_HOLD_NUDGE_HOURS,
  dayOfMonth,
  eachDate,
  hoursBetween,
  slotInstant,
  slotKeyOf,
  slotLabel,
  weekdayIndex,
  weekdayName,
} from './util';

// --- database row shapes ---------------------------------------------------

export interface TripRow {
  id: string;
  host_token: string;
  invite_token: string;
  title: string;
  host_name: string;
  headline: string;
  start_date: string;
  end_date: string;
  created_at: string;
}

export interface GuestRow {
  id: string;
  trip_id: string;
  token: string;
  name: string;
  email: string;
  relationship: Relationship;
  created_at: string;
}

export interface ThreadRow {
  id: string;
  trip_id: string;
  guest_id: string;
  fidelity: number;
  slot_date: string | null;
  slot_time: string | null;
  plan_note: string | null;
  plus_one: string | null;
  state: ThreadState;
  soft_held_at: string | null;
  guest_locked_at: string | null;
  host_locked_at: string | null;
  nudged_at: string | null;
  released_reason: string | null;
  party_id: string | null;
  updated_at: string;
}

export interface BidRow {
  id: string;
  trip_id: string;
  slot_key: string;
  guest_id: string;
  text: string;
  created_at: string;
}

export interface BusyBlockRow {
  id: string;
  trip_id: string;
  label: string;
  start_date: string;
  end_date: string;
}

export interface AwardRow {
  trip_id: string;
  slot_key: string;
  winner_id: string;
  awarded_at: string;
}

// --- shared derivations ----------------------------------------------------

export function tripSummary(trip: TripRow): TripSummary {
  return {
    title: trip.title,
    hostName: trip.host_name,
    headline: trip.headline,
    startDate: trip.start_date,
    endDate: trip.end_date,
  };
}

/** A thread still in play, as opposed to released. */
const isLive = (t: ThreadRow) => t.state !== 'released';

/** Only an exact date + time can be contested; a shared day is a merge, not a fight. */
const isExact = (t: ThreadRow) => t.fidelity === 2 && !!t.slot_date && !!t.slot_time;

/**
 * Two or more guests holding the same exact slot, with no winner picked yet.
 * Returns slot_key → threads.
 */
export function findContests(
  threads: ThreadRow[],
  awards: AwardRow[],
): Map<string, ThreadRow[]> {
  const awarded = new Set(awards.map((a) => a.slot_key));
  const bySlot = new Map<string, ThreadRow[]>();
  for (const t of threads) {
    if (!isLive(t) || !isExact(t)) continue;
    if (t.state === 'confirmed') continue;
    const key = slotKeyOf(t.slot_date!, t.slot_time);
    if (awarded.has(key)) continue;
    const list = bySlot.get(key) ?? [];
    list.push(t);
    bySlot.set(key, list);
  }
  for (const [key, list] of bySlot) {
    const distinctGuests = new Set(list.map((t) => t.guest_id));
    if (distinctGuests.size < 2) bySlot.delete(key);
  }
  return bySlot;
}

/** Round number = how many bids the busiest bidder has placed, at least 1. */
function roundOf(bids: BidRow[]): number {
  const perGuest = new Map<string, number>();
  for (const b of bids) perGuest.set(b.guest_id, (perGuest.get(b.guest_id) ?? 0) + 1);
  return Math.max(1, ...perGuest.values(), 1);
}

/**
 * Bidding closes 24h after the contest opened, or when the slot itself is 24h
 * away, whichever comes first — a bidding war cannot outlive the slot.
 */
function bidHoursLeft(contested: ThreadRow[], slotKey: string, now: Date): number {
  const opened = contested
    .map((t) => new Date(t.updated_at).getTime())
    .reduce((a, b) => Math.min(a, b), Infinity);
  const [date, time] = slotKey.split('|');
  const slotAt = slotInstant(date, time || null);
  const byWindow = opened + BID_WINDOW_HOURS * 3_600_000;
  const bySlot = slotAt.getTime() - EXPIRY_HOURS_BEFORE_SLOT * 3_600_000;
  const deadline = Math.min(byWindow, bySlot);
  return Math.max(0, Math.round(hoursBetween(now, new Date(deadline))));
}

function bidViews(bids: BidRow[], guests: Map<string, GuestRow>, meId: string | null): BidView[] {
  // Latest bid per guest is their standing offer; the newest overall leads.
  const latestPerGuest = new Map<string, BidRow>();
  for (const b of bids) {
    const held = latestPerGuest.get(b.guest_id);
    if (!held || held.created_at < b.created_at) latestPerGuest.set(b.guest_id, b);
  }
  const standing = [...latestPerGuest.values()].sort((a, b) =>
    a.created_at < b.created_at ? -1 : 1,
  );
  const leaderId = standing.length ? standing[standing.length - 1].guest_id : null;
  return standing.map((b) => ({
    guestId: b.guest_id,
    guestName: guests.get(b.guest_id)?.name ?? 'someone',
    text: b.text,
    leading: b.guest_id === leaderId,
    mine: b.guest_id === meId,
  }));
}

export function threadView(thread: ThreadRow, now: Date): ThreadView {
  const hoursUntilSlot = thread.slot_date
    ? Math.round(hoursBetween(now, slotInstant(thread.slot_date, thread.slot_time)))
    : null;
  const heldHours = thread.soft_held_at
    ? hoursBetween(new Date(thread.soft_held_at), now)
    : 0;
  return {
    id: thread.id,
    fidelity: thread.fidelity as Fidelity,
    slotDate: thread.slot_date,
    slotTime: thread.slot_time,
    planNote: thread.plan_note,
    plusOne: thread.plus_one,
    state: thread.state,
    guestLocked: !!thread.guest_locked_at,
    hostLocked: !!thread.host_locked_at,
    needsNudge:
      thread.state === 'soft_held' &&
      !thread.guest_locked_at &&
      heldHours >= SOFT_HOLD_NUDGE_HOURS &&
      hoursUntilSlot !== null &&
      hoursUntilSlot > 0,
    hoursUntilSlot,
    releasedReason:
      thread.released_reason === 'expired' || thread.released_reason === 'outbid'
        ? thread.released_reason
        : null,
  };
}

/**
 * How full the trip is, with no names and no plan details — this is the only
 * thing one guest learns about another, and it is the reason the app needs a
 * server rather than a database the browser talks to directly.
 */
export function busyDays(
  trip: TripRow,
  threads: ThreadRow[],
  blocks: BusyBlockRow[],
): BusyDay[] {
  const busy = new Set<string>();
  for (const t of threads) {
    if (!t.slot_date) continue;
    if (t.state === 'soft_held' || t.state === 'confirmed') busy.add(t.slot_date);
  }
  for (const b of blocks) for (const d of eachDate(b.start_date, b.end_date)) busy.add(d);
  return eachDate(trip.start_date, trip.end_date).map((date) => ({
    date,
    dayOfMonth: dayOfMonth(date),
    weekday: weekdayName(date),
    busy: busy.has(date),
  }));
}

export function guestPayload(
  trip: TripRow,
  me: GuestRow,
  myThread: ThreadRow,
  allThreads: ThreadRow[],
  blocks: BusyBlockRow[],
  bids: BidRow[],
  awards: AwardRow[],
  guests: GuestRow[],
  now: Date,
): GuestPayload {
  const guestMap = new Map(guests.map((g) => [g.id, g]));
  const contests = findContests(allThreads, awards);
  const myKey = myThread.slot_date ? slotKeyOf(myThread.slot_date, myThread.slot_time) : null;
  const contendingThreads = myKey ? contests.get(myKey) : undefined;

  let contest: ContestView | null = null;
  if (myKey && contendingThreads?.some((t) => t.guest_id === me.id)) {
    const slotBids = bids.filter((b) => b.slot_key === myKey);
    contest = {
      slotKey: myKey,
      slotLabel: slotLabel(myThread.slot_date!, myThread.slot_time),
      round: roundOf(slotBids),
      hoursLeftToBid: bidHoursLeft(contendingThreads, myKey, now),
      bids: bidViews(slotBids, guestMap, me.id),
    };
  }

  return {
    trip: tripSummary(trip),
    me: { id: me.id, name: me.name, relationship: me.relationship },
    thread: threadView(myThread, now),
    busyDays: busyDays(trip, allThreads, blocks),
    contest,
  };
}

function hostThreadRow(thread: ThreadRow, guest: GuestRow): HostThreadRow {
  const where = thread.slot_date
    ? slotLabel(thread.slot_date, thread.slot_time)
    : (thread.plan_note ?? 'no date yet');
  const suffix = thread.state === 'candidate' && thread.slot_date ? '?' : '';
  const tick = thread.state === 'confirmed' ? ' ✓' : '';
  const who =
    guest.relationship === 'work' ? `${guest.name} (work)` : guest.name;
  return {
    threadId: thread.id,
    guestId: guest.id,
    guestName: guest.name,
    relationship: guest.relationship,
    label: `${who} · ${where}${suffix}${tick}`,
    state: thread.state,
    slotDate: thread.slot_date,
    slotTime: thread.slot_time,
    planNote: thread.plan_note,
    partyId: thread.party_id,
    guestLocked: !!thread.guest_locked_at,
    hostLocked: !!thread.host_locked_at,
  };
}

/**
 * A merge request is derived rather than stored: when a guest names another
 * guest in "add a friend to the plan", that is a request to become one plan.
 */
function mergeRequests(threads: ThreadRow[], guests: GuestRow[]): MergeRequestRow[] {
  const byName = new Map(guests.map((g) => [g.name.trim().toLowerCase(), g]));
  const threadByGuest = new Map(threads.map((t) => [t.guest_id, t]));
  const out: MergeRequestRow[] = [];
  for (const thread of threads) {
    if (!thread.plus_one || thread.state === 'released') continue;
    const target = byName.get(thread.plus_one.trim().toLowerCase());
    const from = guests.find((g) => g.id === thread.guest_id);
    if (!target || !from || target.id === from.id) continue;
    const targetThread = threadByGuest.get(target.id);
    if (!targetThread) continue;
    // Already merged into one party: nothing to ask.
    if (thread.party_id && thread.party_id === targetThread.party_id) continue;
    out.push({
      fromGuestName: from.name,
      toGuestName: target.name,
      threadIds: [thread.id, targetThread.id],
      label: `${from.name} wants to join ${target.name}'s plan`,
    });
  }
  return out;
}

function calendar(
  trip: TripRow,
  threads: ThreadRow[],
  blocks: BusyBlockRow[],
  contests: Map<string, ThreadRow[]>,
): CalendarDay[] {
  const contestedDates = new Set([...contests.keys()].map((k) => k.split('|')[0]));
  const blocked = new Set<string>();
  for (const b of blocks) for (const d of eachDate(b.start_date, b.end_date)) blocked.add(d);

  const rank: Record<Exclude<DayMark, null>, number> = {
    contested: 5,
    confirmed: 4,
    soft_held: 3,
    candidate: 2,
    busy: 1,
  };

  return eachDate(trip.start_date, trip.end_date).map((date) => {
    let mark: DayMark = blocked.has(date) ? 'busy' : null;
    if (contestedDates.has(date)) mark = 'contested';
    for (const t of threads) {
      if (t.slot_date !== date || t.state === 'released' || t.state === 'floated') continue;
      const candidate = t.state as Exclude<DayMark, null>;
      if (mark === null || rank[candidate] > rank[mark]) mark = candidate;
    }
    return {
      date,
      dayOfMonth: dayOfMonth(date),
      weekday: weekdayName(date),
      weekdayIndex: weekdayIndex(date),
      mark,
    };
  });
}

export function hostPayload(
  trip: TripRow,
  guests: GuestRow[],
  threads: ThreadRow[],
  blocks: BusyBlockRow[],
  bids: BidRow[],
  awards: AwardRow[],
  origin: string,
): HostPayload {
  const guestMap = new Map(guests.map((g) => [g.id, g]));
  const contests = findContests(threads, awards);

  const contestRows: HostContestRow[] = [...contests.entries()].map(([key, list]) => {
    const [date, time] = key.split('|');
    const slotBids = bids.filter((b) => b.slot_key === key);
    return {
      slotKey: key,
      slotLabel: slotLabel(date, time || null),
      guestNames: list.map((t) => guestMap.get(t.guest_id)?.name ?? 'someone'),
      round: roundOf(slotBids),
      bids: bidViews(slotBids, guestMap, null),
    };
  });

  const rows = threads
    .map((t) => {
      const guest = guestMap.get(t.guest_id);
      return guest ? hostThreadRow(t, guest) : null;
    })
    .filter((r): r is HostThreadRow => r !== null);

  const busyBlocks: BusyBlock[] = blocks.map((b) => ({
    label: b.label,
    startDate: b.start_date,
    endDate: b.end_date,
  }));

  return {
    trip: tripSummary(trip),
    inviteUrl: `${origin}/i/${trip.invite_token}`,
    busyBlocks,
    calendar: calendar(trip, threads, blocks, contests),
    threads: rows,
    contests: contestRows,
    mergeRequests: mergeRequests(threads, guests),
  };
}
