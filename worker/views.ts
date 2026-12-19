import type {
  BidView,
  BusyBlock,
  BusyDay,
  CalendarDay,
  ContestView,
  DayMark,
  EventVisibility,
  Fidelity,
  HostCalendarSync,
  HostEventRow,
  HostEventView,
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
import type { CalendarSourceRow } from './calendar';
import {
  BID_WINDOW_HOURS,
  EXPIRY_HOURS_BEFORE_SLOT,
  PLAN_HOURS,
  SOFT_HOLD_NUDGE_HOURS,
  type Span,
  busyLevelFor,
  dayOfMonth,
  eachDate,
  hoursBetween,
  mergeSpans,
  slotInstant,
  slotKeyOf,
  slotLabel,
  toMinutes,
  toTime,
  tripWallClock,
  weekdayIndex,
  weekdayName,
} from './util';

// --- database row shapes ---------------------------------------------------

export interface TripRow {
  id: string;
  host_token: string;
  invite_token: string;
  slug: string | null;
  title: string;
  host_name: string;
  headline: string;
  start_date: string;
  end_date: string;
  created_at: string;
  host_email: string | null;
  host_digest_on: string | null;
  calendar_default: EventVisibility | null;
}

export interface GuestRow {
  id: string;
  trip_id: string;
  token: string;
  name: string;
  email: string;
  relationship: Relationship;
  created_at: string;
  email_opt_out: number;
}

export interface ThreadRow {
  id: string;
  trip_id: string;
  guest_id: string;
  fidelity: number;
  slot_date: string | null;
  slot_time: string | null;
  candidate_dates: string;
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
  start_time: string | null;
  end_time: string | null;
  /** "" = every day in the range, else digits 0-6 with 0 = Sunday. */
  weekdays: string;
}

export interface CalendarEventRow {
  id: string;
  trip_id: string;
  source_id: string;
  uid: string;
  title: string;
  location: string | null;
  start_date: string;
  start_time: string | null;
  end_date: string;
  end_time: string | null;
  free: number;
}

export interface CalendarChoiceRow {
  trip_id: string;
  uid: string;
  visibility: EventVisibility;
}

/** A guest tagging along to one of the host's events. */
export interface EventJoinRow {
  trip_id: string;
  event_id: string;
  guest_id: string;
  joined_at: string;
  confirmed_at: string | null;
}

/** An event with the host's choice for it applied. */
export interface ResolvedEvent extends CalendarEventRow {
  visibility: EventVisibility;
  chosen: boolean;
}

export interface AwardRow {
  trip_id: string;
  slot_key: string;
  winner_id: string;
  awarded_at: string;
}

// --- shared derivations ----------------------------------------------------

export const parseDates = (csv: string): string[] =>
  csv
    .split(',')
    .map((d) => d.trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

/** Does this block apply on this date, given its range and weekday filter? */
function blockCoversDate(block: BusyBlockRow, date: string): boolean {
  if (date < block.start_date || date > block.end_date) return false;
  const filter = block.weekdays ?? '';
  return filter === '' || filter.includes(String(weekdayIndex(date)));
}

/** The minute spans a block takes on a date; a whole day if it has no times. */
function blockSpansOn(block: BusyBlockRow, date: string): Span[] {
  if (!blockCoversDate(block, date)) return [];
  if (!block.start_time || !block.end_time) return [[0, 24 * 60]];
  const start = toMinutes(block.start_time);
  const end = toMinutes(block.end_time);
  // An overnight block (22:00–02:00) runs to the end of the day here; the
  // early-hours remainder is outside the social window anyway.
  return end > start ? [[start, end]] : [[start, 24 * 60]];
}

const isVisibility = (v: unknown): v is EventVisibility =>
  v === 'shown' || v === 'busy' || v === 'hidden';

/** Apply the host's per-event choices, falling back to the trip's default. */
export function resolveEvents(
  trip: TripRow,
  events: CalendarEventRow[],
  choices: CalendarChoiceRow[],
): ResolvedEvent[] {
  const fallback: EventVisibility = isVisibility(trip.calendar_default)
    ? trip.calendar_default
    : 'shown';
  const byUid = new Map(choices.map((c) => [c.uid, c.visibility]));
  // The same event in two calendars is shown once.
  const seen = new Set<string>();
  const unique = events.filter((e) => !seen.has(e.id) && !!seen.add(e.id));
  return unique.map((e) => {
    const picked = byUid.get(e.uid);
    return {
      ...e,
      visibility: isVisibility(picked) ? picked : fallback,
      chosen: isVisibility(picked),
    };
  });
}

/**
 * The minutes a calendar event takes on one date. All-day events and ones
 * marked "show as free" take none: an all-day "NYC trip" that spans the whole
 * visit must not paint every day as booked.
 */
function eventSpansOn(event: ResolvedEvent, date: string): Span[] {
  if (event.visibility === 'hidden' || event.free || !event.start_time || !event.end_time) {
    return [];
  }
  if (date < event.start_date || date > event.end_date) return [];
  const start = date === event.start_date ? toMinutes(event.start_time) : 0;
  const end = date === event.end_date ? toMinutes(event.end_time) : 24 * 60;
  return end > start ? [[start, end]] : [];
}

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
  const candidateDates = parseDates(thread.candidate_dates);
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
    candidateDates,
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
 *
 * Reported per day as free, partly taken, or busy, with the taken stretches
 * as bare times. A day with work in the middle of it is not a busy day, so a
 * guest can see the gaps and pick around them.
 */
export function busyDays(
  trip: TripRow,
  threads: ThreadRow[],
  blocks: BusyBlockRow[],
  events: ResolvedEvent[],
): BusyDay[] {
  return eachDate(trip.start_date, trip.end_date).map((date) => {
    const spans: Span[] = [];
    let hasUntimedPlan = false;

    for (const block of blocks) spans.push(...blockSpansOn(block, date));
    // Shown and busy-only events both take time; only shown ones get a title.
    for (const event of events) spans.push(...eventSpansOn(event, date));

    for (const thread of threads) {
      if (thread.slot_date !== date) continue;
      if (thread.state !== 'soft_held' && thread.state !== 'confirmed') continue;
      if (thread.slot_time) {
        const start = toMinutes(thread.slot_time);
        spans.push([start, start + PLAN_HOURS * 60]);
      } else {
        // Something is happening that day but at no stated time yet.
        hasUntimedPlan = true;
      }
    }

    const merged = mergeSpans(spans);
    return {
      date,
      dayOfMonth: dayOfMonth(date),
      weekday: weekdayName(date),
      level: busyLevelFor(merged, hasUntimedPlan),
      windows: merged.map(([start, end]) => ({ start: toTime(start), end: toTime(end) })),
    };
  });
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
  events: ResolvedEvent[],
  joins: EventJoinRow[],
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
    busyDays: busyDays(trip, allThreads, blocks, events),
    contest,
    hostEvents: guestEvents(events, joins, me.id, now),
  };
}

/** Who is tagging along to each event. */
function joinersByEvent(joins: EventJoinRow[]): Map<string, EventJoinRow[]> {
  const out = new Map<string, EventJoinRow[]>();
  for (const j of joins) out.set(j.event_id, [...(out.get(j.event_id) ?? []), j]);
  return out;
}

/**
 * The host's shown events, as a guest may see them: title, time and venue,
 * a head count of who else is going, and nothing about who they are.
 * Events that are already over drop off.
 */
function guestEvents(
  events: ResolvedEvent[],
  joins: EventJoinRow[],
  meId: string,
  now: Date,
): HostEventView[] {
  const today = tripWallClock(now);
  const joiners = joinersByEvent(joins);
  return events
    .filter((e) => e.visibility === 'shown')
    .filter((e) =>
      e.end_time
        ? e.end_date > today.date || (e.end_date === today.date && e.end_time > today.time)
        : e.end_date >= today.date,
    )
    .map((e) => {
      const going = joiners.get(e.id) ?? [];
      const mine = going.find((j) => j.guest_id === meId);
      return {
        id: e.id,
        title: e.title,
        location: e.location,
        startDate: e.start_date,
        startTime: e.start_time,
        endDate: e.end_date,
        endTime: e.end_time,
        allDay: !e.start_time,
        othersJoined: going.filter((j) => j.guest_id !== meId).length,
        joinedByMe: !!mine,
        confirmedForMe: !!mine?.confirmed_at,
      };
    });
}

function hostThreadRow(
  thread: ThreadRow,
  guest: GuestRow,
  partyWith: string[],
  contested: boolean,
): HostThreadRow {
  const candidateDates = parseDates(thread.candidate_dates);
  const who = guest.relationship === 'work' ? `${guest.name} (work)` : guest.name;

  let where: string;
  if (thread.slot_date) {
    where = slotLabel(thread.slot_date, thread.slot_time);
    if (thread.state === 'needs_time') where += ' · needs a time';
    else if (thread.state === 'candidate') where += '?';
  } else if (candidateDates.length) {
    // "Fri 9/25 or Sat 9/26" — the days they offered.
    where = candidateDates.map((d) => slotLabel(d, null)).join(' or ');
  } else {
    where = 'no day yet';
  }

  return {
    threadId: thread.id,
    guestId: guest.id,
    guestName: guest.name,
    guestEmail: guest.email,
    relationship: guest.relationship,
    label: `${who} · ${where}${thread.state === 'confirmed' ? ' ✓' : ''}`,
    state: thread.state,
    fidelity: thread.fidelity as Fidelity,
    slotDate: thread.slot_date,
    slotTime: thread.slot_time,
    candidateDates,
    planNote: thread.plan_note,
    plusOne: thread.plus_one,
    partyId: thread.party_id,
    partyWith,
    guestLocked: !!thread.guest_locked_at,
    hostLocked: !!thread.host_locked_at,
    contested,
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
  events: ResolvedEvent[],
  contests: Map<string, ThreadRow[]>,
): CalendarDay[] {
  const contestedDates = new Set([...contests.keys()].map((k) => k.split('|')[0]));

  // Whole-day blocks read differently from a working day with evenings free.
  const blocked = new Map<string, 'busy' | 'partly_busy'>();
  for (const date of eachDate(trip.start_date, trip.end_date)) {
    const spans = [
      ...blocks.flatMap((b) => blockSpansOn(b, date)),
      ...events.flatMap((e) => eventSpansOn(e, date)),
    ];
    const level = busyLevelFor(mergeSpans(spans));
    if (level === 'busy') blocked.set(date, 'busy');
    else if (level === 'some') blocked.set(date, 'partly_busy');
  }

  const rank: Record<Exclude<DayMark, null>, number> = {
    contested: 6,
    confirmed: 5,
    soft_held: 4,
    candidate: 3,
    busy: 2,
    partly_busy: 1,
  };

  return eachDate(trip.start_date, trip.end_date).map((date) => {
    let mark: DayMark = blocked.get(date) ?? null;
    if (contestedDates.has(date)) mark = 'contested';
    for (const t of threads) {
      if (t.state === 'released' || t.state === 'floated') continue;
      // A day-level plan colors every day it is still offered on.
      const dates = t.slot_date ? [t.slot_date] : parseDates(t.candidate_dates);
      if (!dates.includes(date)) continue;
      // needs_time is still a candidate as far as the calendar is concerned.
      const candidate: Exclude<DayMark, null> =
        t.state === 'needs_time' ? 'candidate' : (t.state as Exclude<DayMark, null>);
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
  events: ResolvedEvent[],
  sources: (CalendarSourceRow & { event_count: number })[],
  joins: EventJoinRow[],
  origin: string,
): Omit<HostPayload, 'hostEmail' | 'emailReady'> {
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

  // Who is merged with whom, so a plan can name its party without a join.
  const partyMembers = new Map<string, string[]>();
  for (const t of threads) {
    if (!t.party_id) continue;
    const name = guestMap.get(t.guest_id)?.name;
    if (name) partyMembers.set(t.party_id, [...(partyMembers.get(t.party_id) ?? []), name]);
  }

  const contestedThreadIds = new Set(
    [...contests.values()].flatMap((list) => list.map((t) => t.id)),
  );

  const rows = threads
    .map((t) => {
      const guest = guestMap.get(t.guest_id);
      if (!guest) return null;
      const partyWith = (t.party_id ? (partyMembers.get(t.party_id) ?? []) : []).filter(
        (n) => n !== guest.name,
      );
      return hostThreadRow(t, guest, partyWith, contestedThreadIds.has(t.id));
    })
    .filter((r): r is HostThreadRow => r !== null);

  const busyBlocks: BusyBlock[] = blocks.map((b) => ({
    id: b.id,
    label: b.label,
    startDate: b.start_date,
    endDate: b.end_date,
    startTime: b.start_time,
    endTime: b.end_time,
    weekdays: (b.weekdays ?? '').split('').map(Number).filter(Number.isFinite),
  }));

  const joiners = joinersByEvent(joins);
  const sourceLabels = new Map(sources.map((src) => [src.id, src.label]));
  const eventRows: HostEventRow[] = events.map((e) => ({
    id: e.id,
    uid: e.uid,
    sourceId: e.source_id,
    sourceLabel: sourceLabels.get(e.source_id) ?? 'calendar',
    title: e.title,
    location: e.location,
    startDate: e.start_date,
    startTime: e.start_time,
    endDate: e.end_date,
    endTime: e.end_time,
    allDay: !e.start_time,
    free: !!e.free,
    visibility: e.visibility,
    chosen: e.chosen,
    joiners: (joiners.get(e.id) ?? []).map((j) => ({
      guestId: j.guest_id,
      name: guestMap.get(j.guest_id)?.name ?? 'someone',
      confirmed: !!j.confirmed_at,
    })),
  }));
  const hostCalendar: HostCalendarSync = {
    sources: sources.map((src) => ({
      id: src.id,
      kind: src.kind,
      label: src.label,
      url: src.url,
      syncedAt: src.synced_at,
      error: src.error,
      eventCount: src.event_count,
    })),
    defaultVisibility: isVisibility(trip.calendar_default) ? trip.calendar_default : 'shown',
    events: eventRows,
  };
  // Waiting on a yes, for events that still exist.
  const live = new Set(events.map((e) => e.id));
  const pendingTagAlongs = joins.filter((j) => !j.confirmed_at && live.has(j.event_id)).length;

  return {
    trip: tripSummary(trip),
    inviteUrl: trip.slug ? `${origin}/${trip.slug}` : `${origin}/i/${trip.invite_token}`,
    hostCalendar,
    pendingTagAlongs,
    busyBlocks,
    calendar: calendar(trip, threads, blocks, events, contests),
    threads: rows,
    contests: contestRows,
    mergeRequests: mergeRequests(threads, guests),
  };
}
