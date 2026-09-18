/**
 * The API contract, shared by the Worker and the frontend so a change to one
 * fails the typecheck of the other.
 */

export type Relationship = 'family' | 'friend' | 'work';

/**
 * How committed a guest's slot is. This is the state machine from the design's
 * status timeline, and each state maps to one MTA line color.
 *   floated   grey    — "sometime that week"
 *   candidate yellow  — a specific day is on the table
 *   soft_held orange  — tentatively theirs, auto-releases 24h before
 *   confirmed green   — both sides locked it in
 *   released  —       — the hold lapsed or the guest lost a bidding war
 */
export type ThreadState = 'floated' | 'candidate' | 'soft_held' | 'confirmed' | 'released';

/** 0 = just a vibe, 1 = a day or two, 2 = exact time. */
export type Fidelity = 0 | 1 | 2;

export interface TripSummary {
  title: string;
  hostName: string;
  headline: string;
  startDate: string; // yyyy-mm-dd
  endDate: string; // yyyy-mm-dd
}

export interface BusyBlock {
  label: string;
  startDate: string;
  endDate: string;
}

/** One day of the trip, with no names attached — what guests are allowed to see. */
export interface BusyDay {
  date: string; // yyyy-mm-dd
  dayOfMonth: number;
  weekday: string; // "Thu"
  busy: boolean;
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

/** Everything the guest screens need, in one request. */
export interface GuestPayload {
  trip: TripSummary;
  me: GuestIdentity;
  thread: ThreadView;
  busyDays: BusyDay[];
  /** Present only when another guest called the same exact slot. */
  contest: ContestView | null;
}

export interface HostThreadRow {
  threadId: string;
  guestId: string;
  guestName: string;
  relationship: Relationship;
  label: string; // "Mom · Sat 9/20"
  state: ThreadState;
  slotDate: string | null;
  slotTime: string | null;
  planNote: string | null;
  partyId: string | null;
  guestLocked: boolean;
  hostLocked: boolean;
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
export type DayMark = 'contested' | 'confirmed' | 'soft_held' | 'candidate' | 'busy' | null;

export interface CalendarDay {
  date: string;
  dayOfMonth: number;
  weekday: string;
  /** 0 = Sunday, used to align the first row of the calendar grid. */
  weekdayIndex: number;
  mark: DayMark;
}

export interface HostPayload {
  trip: TripSummary;
  inviteUrl: string;
  busyBlocks: BusyBlock[];
  calendar: CalendarDay[];
  threads: HostThreadRow[];
  contests: HostContestRow[];
  mergeRequests: MergeRequestRow[];
}

export interface CreateTripBody {
  title: string;
  hostName: string;
  headline: string;
  startDate: string;
  endDate: string;
  busyBlocks: BusyBlock[];
}

export interface CreateTripResult {
  hostToken: string;
  inviteToken: string;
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

export interface AvailabilityBody {
  fidelity: Fidelity;
  slotDate: string | null;
  slotTime: string | null;
  planNote: string | null;
  plusOne: string | null;
}

export interface ApiError {
  error: string;
}
