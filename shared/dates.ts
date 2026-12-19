/**
 * Date helpers and the timing rules of the trip state machine, shared by the
 * Worker and the frontend so both agree on what "24h before" means.
 *
 * Trip days are plain yyyy-mm-dd strings and slot times are wall-clock in the
 * city the trip is in — turning one into a real instant needs that date's
 * actual UTC offset, which differs either side of a DST change.
 */

/** A soft-hold this old, still unconfirmed, triggers the check-in nudge. */
export const SOFT_HOLD_NUDGE_HOURS = 72;
/** A soft-hold auto-releases this long before the slot itself. */
export const EXPIRY_HOURS_BEFORE_SLOT = 24;
/** A bidding war stays open this long after it opens. */
export const BID_WINDOW_HOURS = 24;

export const TRIP_TZ = 'America/New_York';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isDate = (s: unknown): s is string => typeof s === 'string' && DATE_RE.test(s);
export const isTime = (s: unknown): s is string => typeof s === 'string' && TIME_RE.test(s);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sept',
  'Oct',
  'Nov',
  'Dec',
];

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

/** UTC offset in minutes of a timezone at an instant. Formatters are cached: they are slow to build. */
export function tzOffsetMinutes(at: Date, tz: string = TRIP_TZ): number {
  try {
    let fmt = offsetFormatters.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' });
      offsetFormatters.set(tz, fmt);
    }
    const name = fmt.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
    if (name === 'GMT') return 0;
    const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
    if (!m) return tz === TRIP_TZ ? -240 : 0;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  } catch {
    return tz === TRIP_TZ ? -240 : 0; // EDT, the trip season
  }
}

/** True when the runtime knows this IANA timezone name. */
export function isKnownTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock date + time in any timezone, as a real instant. */
export function zonedInstant(date: string, time: string | null, tz: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mi] = (time ?? '12:00').split(':').map(Number);
  const naive = Date.UTC(y, mo - 1, d, hh, mi);
  // The offset depends on the instant, which depends on the offset; two
  // passes settle every case except a time inside the DST gap itself.
  let ts = naive;
  for (let i = 0; i < 2; i++) ts = naive - tzOffsetMinutes(new Date(ts), tz) * 60_000;
  return new Date(ts);
}

/** Wall-clock date (+ optional time, else midday) in the trip's timezone. */
export function slotInstant(date: string, time: string | null): Date {
  return zonedInstant(date, time, TRIP_TZ);
}

/** An instant as the trip city's wall clock: yyyy-mm-dd and HH:MM. */
export function tripWallClock(at: Date): { date: string; time: string } {
  const local = new Date(at.getTime() + tzOffsetMinutes(at, TRIP_TZ) * 60_000);
  const iso = local.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function hoursBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 3_600_000;
}

export function addDays(date: string, days: number): string {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

export function weekdayIndex(date: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

export const weekdayName = (date: string): string => WEEKDAYS[weekdayIndex(date)];

export const dayOfMonth = (date: string): number => Number(date.slice(8, 10));

const monthIndex = (date: string): number => Number(date.slice(5, 7)) - 1;

/** "7pm", "10:30am" */
export function timeLabel(time: string): string {
  const [hh, mm] = time.split(':').map(Number);
  const suffix = hh < 12 ? 'am' : 'pm';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, '0')}` : ''}${suffix}`;
}

/** "Thu 9/18" or "Thu 9/18 · 7pm" — the label format used across the design. */
export function slotLabel(date: string, time: string | null): string {
  const base = `${weekdayName(date)} ${monthIndex(date) + 1}/${dayOfMonth(date)}`;
  return time ? `${base} · ${timeLabel(time)}` : base;
}

/** "Sept 17–27" for one month, "Sept 28–Oct 3" across two. */
export function rangeLabel(startDate: string, endDate: string): string {
  const start = `${MONTHS[monthIndex(startDate)]} ${dayOfMonth(startDate)}`;
  const end =
    monthIndex(startDate) === monthIndex(endDate)
      ? `${dayOfMonth(endDate)}`
      : `${MONTHS[monthIndex(endDate)]} ${dayOfMonth(endDate)}`;
  return `${start}–${end}`;
}

/** "wed, sept 17" — the lowercase day heading on the calendar-sync screen. */
export function dayHeading(date: string): string {
  return `${weekdayName(date).toLowerCase()}, ${MONTHS[monthIndex(date)].toLowerCase()} ${dayOfMonth(date)}`;
}

export function eachDate(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  for (let d = startDate; d <= endDate && out.length < 120; d = addDays(d, 1)) out.push(d);
  return out;
}

export const slotKeyOf = (date: string, time: string | null): string => `${date}|${time ?? ''}`;

// ---------------------------------------------------------------------------
// Times within a day, as minutes from midnight. Used to work out how much of
// a day is actually taken, rather than treating any commitment as a whole day.
// ---------------------------------------------------------------------------

/** The part of the day worth counting: nobody minds being "busy" at 4am. */
export const SOCIAL_DAY_START = 8 * 60; // 08:00
export const SOCIAL_DAY_END = 23 * 60; // 23:00
const SOCIAL_MINUTES = SOCIAL_DAY_END - SOCIAL_DAY_START;

/** At or above this share of the social day taken, the day reads as busy. */
const BUSY_THRESHOLD = 0.7;

/** How long a plan is assumed to run, for calendar exports and overlaps. */
export const PLAN_HOURS = 2;

export const toMinutes = (time: string): number => {
  const [hh, mm] = time.split(':').map(Number);
  return hh * 60 + mm;
};

export const toTime = (minutes: number): string => {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(minutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

export type Span = [start: number, end: number];

/** Sort and combine overlapping or touching spans. */
export function mergeSpans(spans: Span[]): Span[] {
  const sorted = [...spans].filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Span[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else out.push([span[0], span[1]]);
  }
  return out;
}

export const spansOverlap = (a: Span, b: Span): boolean => a[0] < b[1] && b[0] < a[1];

/** How much of the social day these spans cover, as a share from 0 to 1. */
export function socialDayCoverage(spans: Span[]): number {
  let covered = 0;
  for (const [start, end] of mergeSpans(spans)) {
    covered += Math.max(
      0,
      Math.min(end, SOCIAL_DAY_END) - Math.max(start, SOCIAL_DAY_START),
    );
  }
  return Math.min(1, covered / SOCIAL_MINUTES);
}

export function busyLevelFor(spans: Span[], hasUntimedPlan = false): 'free' | 'some' | 'busy' {
  const coverage = socialDayCoverage(spans);
  if (coverage >= BUSY_THRESHOLD) return 'busy';
  if (coverage > 0 || hasUntimedPlan) return 'some';
  return 'free';
}

/** "9:30am–12pm" */
export const windowLabel = (start: string, end: string): string =>
  `${timeLabel(start)}–${timeLabel(end)}`;
