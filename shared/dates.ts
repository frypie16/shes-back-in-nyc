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

function tzOffsetMinutes(at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TRIP_TZ,
      timeZoneName: 'longOffset',
    }).formatToParts(at);
    const name = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
    if (!m) return -240;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  } catch {
    return -240; // EDT, the trip season
  }
}

/** Wall-clock date (+ optional time, else midday) in the trip's timezone. */
export function slotInstant(date: string, time: string | null): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mi] = (time ?? '12:00').split(':').map(Number);
  const naive = Date.UTC(y, mo - 1, d, hh, mi);
  // The offset depends on the instant, which depends on the offset; two
  // passes settle every case except a time inside the DST gap itself.
  let ts = naive;
  for (let i = 0; i < 2; i++) ts = naive - tzOffsetMinutes(new Date(ts)) * 60_000;
  return new Date(ts);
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
