/**
 * The API contract, shared by the Worker and the frontend so a change to one
 * fails the typecheck of the other.
 */

export type Relationship = 'family' | 'friend' | 'work';

/**
 * How committed a guest's slot is. This is the state machine from the design's
 * status timeline, and each state maps to one MTA line color.
 *   floated    grey    — "sometime that week", no day yet
 *   candidate  yellow  — one or more days are on the table
 *   needs_time yellow  — the day is settled, the time is not
 *   soft_held  orange  — tentatively theirs, auto-releases 24h before
 *   confirmed  green   — both sides locked it in
 *   released   —       — the hold lapsed or the guest lost a bidding war
 *
 * Nothing can reach confirmed without a time: needs_time is the gate that
 * stops a day-level plan being locked in as "Friday, at no time at all".
 */
export type ThreadState =
  | 'floated'
  | 'candidate'
  | 'needs_time'
  | 'soft_held'
  | 'confirmed'
  | 'released';

/** 0 = just a vibe, 1 = a day or two, 2 = exact time. */
export type Fidelity = 0 | 1 | 2;

export interface TripSummary {
  title: string;
  hostName: string;
  headline: string;
  startDate: string; // yyyy-mm-dd
  endDate: string; // yyyy-mm-dd
}

/**
 * Something already in the host's diary. A block can cover whole days, or just
 * part of each day, and can repeat on chosen weekdays — so "work, 9:30 to
 * 5:30, weekdays" is one block rather than ten.
 */
export interface BusyBlock {
  id?: string;
  label: string;
  startDate: string;
  endDate: string;
  /** "HH:MM", or null for all day. Both times are set together. */
  startTime: string | null;
  endTime: string | null;
  /** Weekday numbers it applies to, 0 = Sunday. Empty means every day. */
  weekdays: number[];
}

/** A stretch of a day that is taken, with no label — times only. */
export interface BusyWindow {
  start: string; // "HH:MM"
  end: string; // "HH:MM"
}

/**
 * How full one day is: free, partly taken, or effectively gone. A day with
 * work in the middle of it is not a busy day, and saying so was wrong.
 */
export type BusyLevel = 'free' | 'some' | 'busy';

/** One day of the trip, with no names attached — what guests are allowed to see. */
export interface BusyDay {
  date: string; // yyyy-mm-dd
  dayOfMonth: number;
  weekday: string; // "Thu"
  level: BusyLevel;
  /** The taken stretches, unlabeled, so a guest can pick around them. */
  windows: BusyWindow[];
}

export interface GuestIdentity {
  id: string;
  name: string;
  relationship: Relationship;
}

export interface ThreadView {
  id: string;
  fidelity: Fidelity;
  slotDate: string | null;
  slotTime: string | null;
  /** The days offered when the guest picked "a day or two". */
  candidateDates: string[];
  planNote: string | null;
  plusOne: string | null;
  state: ThreadState;
  /** This guest has said "I'm in". */
  guestLocked: boolean;
  /** The host has said "I'm in". */
  hostLocked: boolean;
  /** Soft-held for 72h+ and not yet locked in: show the check-in nudge. */
  needsNudge: boolean;
  /** Hours until the slot, for the nudge countdown ring. */
  hoursUntilSlot: number | null;
  /** Set when a hold lapsed or a bidding war was lost, so the guest knows why. */
  releasedReason: 'expired' | 'outbid' | null;
}

export interface BidView {
  guestId: string;
  guestName: string;
  text: string;
  /** Most recent bid of the round leads, per the design's crown tag. */
  leading: boolean;
  mine: boolean;
}

export interface ContestView {
  slotKey: string;
  slotLabel: string; // "Thu 9/18 · 7pm"
  round: number;
  hoursLeftToBid: number;
  bids: BidView[];
}

/**
 * How much of one of the host's own calendar events guests get to see.
 *   shown   — title, time and venue, and guests can tag along
 *   busy    — counted as taken time, with no title, like a busy block
 *   hidden  — ignored entirely
 */
export type EventVisibility = 'shown' | 'busy' | 'hidden';

/** One of the host's own calendar events, as a guest sees it. */
export interface HostEventView {
  id: string;
  title: string;
  /** The venue line only, never the street address. */
  location: string | null;
  startDate: string;
  /** Null for an all-day event. */
  startTime: string | null;
  endDate: string;
  endTime: string | null;
  allDay: boolean;
  /** How many other guests are already tagging along. Names stay private. */
  othersJoined: number;
  /** This guest said "I'm in". A guest can join any number of events. */
  joinedByMe: boolean;
  /** …and the host said yes. */
  confirmedForMe: boolean;
}

/** Everything the guest screens need, in one request. */
export interface GuestPayload {
  trip: TripSummary;
  me: GuestIdentity;
  thread: ThreadView;
  busyDays: BusyDay[];
  /** Present only when another guest called the same exact slot. */
  contest: ContestView | null;
  /** The host's own plans that they chose to show, soonest first. */
  hostEvents: HostEventView[];
}

export interface HostThreadRow {
  threadId: string;
  guestId: string;
  guestName: string;
  guestEmail: string;
  relationship: Relationship;
  label: string; // "Mom · Sat 9/20"
  state: ThreadState;
  fidelity: Fidelity;
  slotDate: string | null;
  slotTime: string | null;
  /** Days the guest offered, for the host to choose between. */
  candidateDates: string[];
  planNote: string | null;
  plusOne: string | null;
  partyId: string | null;
  /** Other guests merged into the same party. */
  partyWith: string[];
  guestLocked: boolean;
  hostLocked: boolean;
  /** The slot this plan sits on is contested, so it needs awarding first. */
  contested: boolean;
}

export interface HostContestRow {
  slotKey: string;
  slotLabel: string;
  guestNames: string[];
  round: number;
  bids: BidView[];
}

/** Derived when one guest names another guest in "add a friend to the plan". */
export interface MergeRequestRow {
  fromGuestName: string;
  toGuestName: string;
  threadIds: string[];
  label: string; // "Sam wants to join Priya's plan"
}

/** What a day is marked as on the host calendar, strongest signal wins. */
export type DayMark =
  | 'contested'
  | 'confirmed'
  | 'soft_held'
  | 'candidate'
  | 'busy'
  | 'partly_busy'
  | null;

export interface CalendarDay {
  date: string;
  dayOfMonth: number;
  weekday: string;
  /** 0 = Sunday, used to align the first row of the calendar grid. */
  weekdayIndex: number;
  mark: DayMark;
}

/** One of the host's own calendar events, as the host manages it. */
export interface TagAlongView {
  guestId: string;
  name: string;
  /** The host said yes. */
  confirmed: boolean;
}

export interface HostEventRow {
  id: string;
  uid: string;
  /** Which of the host's calendars it came from. */
  sourceId: string | null;
  sourceLabel: string;
  title: string;
  location: string | null;
  startDate: string;
  startTime: string | null;
  endDate: string;
  endTime: string | null;
  allDay: boolean;
  /** Marked "show as free" in the calendar, so never counted as busy time. */
  free: boolean;
  visibility: EventVisibility;
  /** Whether the host picked this, or it is following the default. */
  chosen: boolean;
  /** Guests tagging along, by name — the host sees who. */
  joiners: TagAlongView[];
}

/** One of the host's connected calendars. */
export interface CalendarSourceView {
  id: string;
  /** 'url' re-reads a published link every hour; 'file' is a one-off upload. */
  kind: 'url' | 'file';
  /** The calendar's own name, or the file name. */
  label: string;
  /** The published link. Only ever sent to the host link. */
  url: string | null;
  syncedAt: string | null;
  error: string | null;
  eventCount: number;
}

export interface HostCalendarSync {
  sources: CalendarSourceView[];
  /** What newly synced events start as. */
  defaultVisibility: EventVisibility;
  events: HostEventRow[];
}

export interface HostPayload {
  trip: TripSummary;
  inviteUrl: string;
  hostCalendar: HostCalendarSync;
  /** Guests who asked to tag along and are waiting on the host's yes. */
  pendingTagAlongs: number;
  busyBlocks: BusyBlock[];
  calendar: CalendarDay[];
  threads: HostThreadRow[];
  contests: HostContestRow[];
  mergeRequests: MergeRequestRow[];
  /** Where update emails go. Only ever sent to the host, never to guests. */
  hostEmail: string | null;
  /** False until an email provider is configured on the Worker. */
  emailReady: boolean;
}

export interface CreateTripBody {
  title: string;
  hostName: string;
  headline: string;
  startDate: string;
  endDate: string;
  busyBlocks: BusyBlock[];
  /** Optional: where to send the host updates and reminders. */
  hostEmail?: string | null;
}

export interface CreateTripResult {
  hostToken: string;
  inviteToken: string;
}

/** One row of the host's "all my trips" list on the home page. */
export interface MyTrip {
  hostToken: string;
  title: string;
  startDate: string;
  endDate: string;
}

export interface IdentifyBody {
  name: string;
  email: string;
  relationship: Relationship;
}

export interface IdentifyResult {
  guestToken: string;
  returning: boolean;
}

export interface UpdateTripBody {
  title: string;
  hostName: string;
  headline: string;
  startDate: string;
  endDate: string;
  /** Empty or null turns the host's emails off. */
  hostEmail?: string | null;
}

export interface AvailabilityBody {
  fidelity: Fidelity;
  /** Used at fidelity 2 (an exact slot). */
  slotDate: string | null;
  slotTime: string | null;
  /** Used at fidelity 1: every day that would work. */
  candidateDates: string[];
  planNote: string | null;
  plusOne: string | null;
}

export interface CalendarLinkBody {
  /** A published calendar link (webcal:// or https://). */
  url: string;
}

export interface CalendarFileBody {
  /** The text of an exported .ics file. */
  ics: string;
  fileName?: string;
}

export interface EventVisibilityBody {
  uid: string;
  visibility: EventVisibility;
}

export interface ApiError {
  error: string;
}
