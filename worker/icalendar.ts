/**
 * A small iCalendar (.ics) reader: enough of RFC 5545 to read a calendar that
 * Apple Calendar, Google Calendar or Outlook publishes, and turn it into the
 * events that fall inside one trip, on the trip city's wall clock.
 *
 * Covered: line folding, text escapes, all-day and timed events, UTC, TZID and
 * floating times, DTEND or DURATION, cancelled events, and repeating events
 * (RRULE daily / weekly / monthly / yearly with INTERVAL, COUNT, UNTIL, BYDAY,
 * BYMONTHDAY, BYMONTH), skipped repeats (EXDATE) and single edited repeats
 * (RECURRENCE-ID). Not covered: BYSETPOS, BYWEEKNO, BYYEARDAY, RDATE, hourly
 * repeats. Those are rare in personal calendars and are read as their first
 * occurrence only.
 *
 * Cloudflare's free tier allows ~10ms of CPU per request, and a personal
 * calendar can hold years of history, so the reader throws out events that
 * end before the trip with plain string comparisons before doing any timezone
 * work on them.
 */

import { TRIP_TZ, addDays, isKnownTimeZone, tripWallClock, zonedInstant } from './util';

export interface CalendarOccurrence {
  /** Stable per occurrence: the UID, plus the original start for a repeat. */
  id: string;
  /** The event's UID. Visibility is keyed on this, so it covers every repeat. */
  uid: string;
  title: string;
  /** First line only: usually the venue, without the street address. */
  location: string | null;
  /** Trip wall clock. Times are null for an all-day event. */
  startDate: string;
  startTime: string | null;
  endDate: string;
  endTime: string | null;
  allDay: boolean;
  /** Marked "show as free" (TRANSP:TRANSPARENT): listed, but not busy time. */
  free: boolean;
}

/** Hard ceilings so a huge or hostile calendar cannot run away with the CPU. */
const MAX_OCCURRENCES = 400;
const MAX_ITERATIONS = 20_000;

// --- low-level parsing ------------------------------------------------------

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

type RawEvent = Prop[];

function unfold(text: string): string[] {
  return text.replace(/\n[ \t]/g, '').split('\n');
}

function parseLine(line: string): Prop | null {
  // The value starts at the first colon that is not inside a quoted parameter.
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ':' && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 1) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = head.split(';');
  const name = parts[0].toUpperCase();
  const params: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf('=');
    if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

/**
 * Every VEVENT's own properties, skipping nested VALARMs and VTIMEZONEs.
 *
 * `keep` sees each event's raw text first and can reject it before any line
 * is parsed: most of a long-lived calendar is history, and this is where it
 * gets thrown away cheaply.
 */
function readEvents(text: string, keep: (block: string) => boolean): RawEvent[] {
  const events: RawEvent[] = [];
  let at = 0;
  for (;;) {
    const begin = text.indexOf('BEGIN:VEVENT', at);
    if (begin < 0) break;
    const end = text.indexOf('END:VEVENT', begin);
    if (end < 0) break;
    at = end + 10;
    const block = text.slice(begin + 12, end);
    if (!keep(block)) continue;

    const props: RawEvent = [];
    let nested = 0;
    for (const line of unfold(block)) {
      if (!line) continue;
      const upper = line.slice(0, 6).toUpperCase();
      if (upper === 'BEGIN:') {
        nested++;
        continue;
      }
      if (upper.startsWith('END:')) {
        nested = Math.max(0, nested - 1);
        continue;
      }
      if (nested > 0) continue;
      const prop = parseLine(line);
      if (prop) props.push(prop);
    }
    events.push(props);
  }
  return events;
}

const START_RE = /\nDTSTART[^:\n]*:(\d{8})/;
const END_RE = /\nDTEND[^:\n]*:(\d{8})/;
const UNTIL_RE = /\nRRULE[^\n]*UNTIL=(\d{8})/;

/** Can this raw event possibly touch the window? False only when it surely cannot. */
function mightOverlap(block: string, from: string, to: string): boolean {
  if (/\nRECURRENCE-ID/.test(block)) return true; // an edited repeat: always needed
  const start = START_RE.exec(block)?.[1];
  if (!start) return true; // unusual layout: let the full parser decide
  if (start > to) return false;
  if (/\nRRULE/.test(block)) {
    const until = UNTIL_RE.exec(block)?.[1];
    return !until || until >= from;
  }
  if (/\nDURATION/.test(block)) return true;
  const end = END_RE.exec(block)?.[1] ?? start;
  return end >= from;
}

const first = (event: RawEvent, name: string) => event.find((p) => p.name === name);

function unescapeText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

// --- times -------------------------------------------------------------------

/** Outlook and Exchange write Windows zone names instead of IANA ones. */
const WINDOWS_ZONES: Record<string, string> = {
  'eastern standard time': 'America/New_York',
  'us eastern standard time': 'America/New_York',
  'central standard time': 'America/Chicago',
  'mountain standard time': 'America/Denver',
  'pacific standard time': 'America/Los_Angeles',
  'gmt standard time': 'Europe/London',
  'greenwich standard time': 'Etc/GMT',
  'romance standard time': 'Europe/Paris',
  'w. europe standard time': 'Europe/Berlin',
  'central europe standard time': 'Europe/Budapest',
  'central european standard time': 'Europe/Warsaw',
  utc: 'UTC',
};

const zoneCache = new Map<string, string>();

function resolveZone(raw: string | undefined): string {
  if (!raw) return TRIP_TZ;
  const cached = zoneCache.get(raw);
  if (cached) return cached;
  const name = raw.trim();
  let zone = TRIP_TZ;
  const windows = WINDOWS_ZONES[name.toLowerCase()];
  if (windows) zone = windows;
  else if (isKnownTimeZone(name)) zone = name;
  else {
    // "/mozilla.org/20050126_1/America/New_York" and similar prefixed names.
    const segments = name.split('/').filter(Boolean);
    for (let n = Math.min(3, segments.length); n >= 1; n--) {
      const candidate = segments.slice(-n).join('/');
      if (isKnownTimeZone(candidate)) {
        zone = candidate;
        break;
      }
    }
  }
  zoneCache.set(raw, zone);
  return zone;
}

interface Stamp {
  date: string; // yyyy-mm-dd in the stamp's own zone
  time: string | null; // HH:MM, null = a DATE value
  zone: string; // IANA name or 'UTC'
}

function parseStamp(prop: Prop | undefined): Stamp | null {
  if (!prop) return null;
  const value = prop.value.trim().split(',')[0];
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || prop.params.VALUE === 'DATE') return { date, time: null, zone: TRIP_TZ };
  return {
    date,
    time: `${m[4]}:${m[5]}`,
    zone: m[7] ? 'UTC' : resolveZone(prop.params.TZID),
  };
}

function instantOf(date: string, time: string, zone: string): number {
  if (zone === 'UTC') {
    const [y, mo, d] = date.split('-').map(Number);
    const [hh, mi] = time.split(':').map(Number);
    return Date.UTC(y, mo - 1, d, hh, mi);
  }
  return zonedInstant(date, time, zone).getTime();
}

/** Every stamp in a (possibly repeated, comma-separated) EXDATE property. */
function stampsOf(prop: Prop): Stamp[] {
  return prop.value
    .split(',')
    .map((v) => parseStamp({ ...prop, value: v }))
    .filter((s): s is Stamp => s !== null);
}

function durationMs(value: string | undefined): number | null {
  if (!value) return null;
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim(),
  );
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms =
    ((Number(w ?? 0) * 7 + Number(d ?? 0)) * 86_400 +
      Number(h ?? 0) * 3600 +
      Number(mi ?? 0) * 60 +
      Number(s ?? 0)) *
    1000;
  return sign === '-' ? -ms : ms;
}

// --- day numbers: cheap date arithmetic for repeat expansion ----------------

const dayNum = (date: string): number => {
  const [y, mo, d] = date.split('-').map(Number);
  return Math.floor(Date.UTC(y, mo - 1, d) / 86_400_000);
};
const fromDayNum = (n: number): string => new Date(n * 86_400_000).toISOString().slice(0, 10);
/** 0 = Sunday. Day 0 (1970-01-01) was a Thursday. */
const weekdayOf = (n: number): number => (((n + 4) % 7) + 7) % 7;
const daysInMonth = (y: number, m0: number): number => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

const WEEKDAY_CODES: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

interface ByDay {
  weekday: number;
  /** 2 = second, -1 = last, 0 = every one in the period. */
  ordinal: number;
}

interface Rule {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count: number | null;
  until: Stamp | null;
  byDay: ByDay[];
  byMonthDay: number[];
  byMonth: number[]; // 1-12
  weekStart: number;
}

function parseRule(value: string): Rule | null {
  const parts = new Map<string, string>();
  for (const piece of value.split(';')) {
    const eq = piece.indexOf('=');
    if (eq > 0) parts.set(piece.slice(0, eq).toUpperCase(), piece.slice(eq + 1));
  }
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  const byDay: ByDay[] = [];
  for (const code of (parts.get('BYDAY') ?? '').split(',')) {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(code.trim());
    if (m) byDay.push({ weekday: WEEKDAY_CODES[m[2].toUpperCase()], ordinal: Number(m[1] ?? 0) });
  }
  const numbers = (key: string) =>
    (parts.get(key) ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n !== 0);
  const untilRaw = parts.get('UNTIL');
  return {
    freq,
    interval: Math.max(1, Number(parts.get('INTERVAL') ?? 1) || 1),
    count: parts.has('COUNT') ? Math.max(1, Number(parts.get('COUNT')) || 1) : null,
    until: untilRaw ? parseStamp({ name: 'UNTIL', params: {}, value: untilRaw }) : null,
    byDay,
    byMonthDay: numbers('BYMONTHDAY'),
    byMonth: numbers('BYMONTH').filter((n) => n >= 1 && n <= 12),
    weekStart: WEEKDAY_CODES[(parts.get('WKST') ?? 'MO').toUpperCase()] ?? 1,
  };
}

/** Days in one month matching BYDAY (with ordinals) or BYMONTHDAY. */
function daysInMonthFor(y: number, m0: number, rule: Rule, fallbackDay: number): number[] {
  const firstDay = dayNum(`${y}-${String(m0 + 1).padStart(2, '0')}-01`);
  const length = daysInMonth(y, m0);
  const out: number[] = [];
  if (rule.byMonthDay.length) {
    for (const d of rule.byMonthDay) {
      const day = d > 0 ? d : length + d + 1;
      if (day >= 1 && day <= length) out.push(firstDay + day - 1);
    }
  } else if (rule.byDay.length) {
    for (const { weekday, ordinal } of rule.byDay) {
      const matches: number[] = [];
      for (let i = 0; i < length; i++) if (weekdayOf(firstDay + i) === weekday) matches.push(firstDay + i);
      if (ordinal === 0) out.push(...matches);
      else {
        const pick = ordinal > 0 ? matches[ordinal - 1] : matches[matches.length + ordinal];
        if (pick !== undefined) out.push(pick);
      }
    }
  } else if (fallbackDay <= length) {
    out.push(firstDay + fallbackDay - 1);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * The start days (as day numbers, in the event's own zone) of a repeating
 * event, from its first occurrence up to `lastDay`. COUNT is honored from the
 * real start, so occurrences before the trip are counted but not returned.
 */
function expandDays(startDay: number, rule: Rule, firstDay: number, lastDay: number, untilDay: number) {
  const out: number[] = [];
  const end = Math.min(lastDay, untilDay);
  let produced = 0;
  let iterations = 0;
  const start = new Date(startDay * 86_400_000);
  const y0 = start.getUTCFullYear();
  const m0 = start.getUTCMonth();
  const d0 = start.getUTCDate();
  const byWeekday = new Set(rule.byDay.map((b) => b.weekday));
  const monthOk = (n: number) =>
    !rule.byMonth.length || rule.byMonth.includes(new Date(n * 86_400_000).getUTCMonth() + 1);

  // Without COUNT nothing before the trip matters, so skip straight to it.
  const canJump = rule.count === null;

  const take = (n: number): boolean => {
    if (n < startDay) return true;
    if (n > end) return false;
    produced++;
    if (n >= firstDay) out.push(n);
    return rule.count === null || produced < rule.count;
  };

  if (rule.freq === 'DAILY') {
    let k = canJump ? Math.max(0, Math.floor((firstDay - startDay) / rule.interval)) : 0;
    for (; iterations++ < MAX_ITERATIONS; k++) {
      const n = startDay + k * rule.interval;
      if (n > end) break;
      if (byWeekday.size && !byWeekday.has(weekdayOf(n))) continue;
      if (!monthOk(n)) continue;
      if (!take(n)) break;
    }
  } else if (rule.freq === 'WEEKLY') {
    const days = byWeekday.size ? [...byWeekday] : [weekdayOf(startDay)];
    const offsets = days.map((wd) => (wd - rule.weekStart + 7) % 7).sort((a, b) => a - b);
    const week0 = startDay - ((weekdayOf(startDay) - rule.weekStart + 7) % 7);
    let k = canJump ? Math.max(0, Math.floor((firstDay - week0) / (7 * rule.interval)) - 1) : 0;
    outer: for (; iterations++ < MAX_ITERATIONS; k++) {
      const week = week0 + k * 7 * rule.interval;
      if (week > end) break;
      for (const offset of offsets) {
        const n = week + offset;
        if (!monthOk(n)) continue;
        if (!take(n)) break outer;
      }
    }
  } else if (rule.freq === 'MONTHLY') {
    outer: for (let k = 0; iterations++ < MAX_ITERATIONS; k++) {
      const total = m0 + k * rule.interval;
      const y = y0 + Math.floor(total / 12);
      const m = total % 12;
      if (dayNum(`${y}-${String(m + 1).padStart(2, '0')}-01`) > end) break;
      if (rule.byMonth.length && !rule.byMonth.includes(m + 1)) continue;
      for (const n of daysInMonthFor(y, m, rule, d0)) if (!take(n)) break outer;
    }
  } else {
    const months = rule.byMonth.length ? rule.byMonth.map((m) => m - 1) : [m0];
    outer: for (let k = 0; iterations++ < MAX_ITERATIONS; k++) {
      const y = y0 + k * rule.interval;
      if (dayNum(`${y}-01-01`) > end) break;
      for (const m of months.sort((a, b) => a - b)) {
        for (const n of daysInMonthFor(y, m, rule, d0)) if (!take(n)) break outer;
      }
    }
  }
  return out;
}

// --- the reader ---------------------------------------------------------------

const compact = (date: string) => date.replace(/-/g, '');

/**
 * Read an .ics file and return the events overlapping the trip days
 * `windowStart`..`windowEnd` (inclusive, trip wall clock), soonest first.
 */
export function parseCalendar(
  text: string,
  windowStart: string,
  windowEnd: string,
): CalendarOccurrence[] {
  // A margin of two days either side absorbs any timezone shift.
  const loose = { from: compact(addDays(windowStart, -2)), to: compact(addDays(windowEnd, 2)) };
  const raw = readEvents(`\n${text.replace(/\r\n?/g, '\n')}`, (block) =>
    mightOverlap(block.startsWith('\n') ? block : `\n${block}`, loose.from, loose.to),
  );
  const windowFrom = zonedInstant(windowStart, '00:00', TRIP_TZ).getTime();
  const windowTo = zonedInstant(addDays(windowEnd, 1), '00:00', TRIP_TZ).getTime();
  const windowFromDay = dayNum(windowStart);
  const windowToDay = dayNum(windowEnd);

  // Single edited or cancelled repeats, by UID → original start key, so the
  // series skips them. Collected before any filtering: an edit can move a
  // repeat into the trip, or out of it.
  const overridden = new Map<string, Set<string>>();
  for (const event of raw) {
    const rid = parseStamp(first(event, 'RECURRENCE-ID'));
    const uid = first(event, 'UID')?.value.trim();
    if (!rid || !uid) continue;
    const set = overridden.get(uid) ?? new Set<string>();
    set.add(occurrenceKey(rid));
    overridden.set(uid, set);
  }

  const out: CalendarOccurrence[] = [];

  for (const event of raw) {
    if (out.length >= MAX_OCCURRENCES) break;
    const dtStartProp = first(event, 'DTSTART');
    if (!dtStartProp) continue;
    const startStamp8 = dtStartProp.value.trim().slice(0, 8);
    // Starts after the trip: no repeat can bring it back earlier.
    if (startStamp8 > loose.to) continue;

    const ruleProp = first(event, 'RRULE');
    const recurrenceId = first(event, 'RECURRENCE-ID');
    const dtEndProp = first(event, 'DTEND');
    const durationProp = first(event, 'DURATION');

    if (!ruleProp) {
      // Ended before the trip: the common case, rejected without date maths.
      const endStamp8 = (dtEndProp?.value ?? dtStartProp.value).trim().slice(0, 8);
      if (!durationProp && endStamp8 < loose.from) continue;
    } else {
      const untilMatch = /UNTIL=(\d{8})/i.exec(ruleProp.value);
      if (untilMatch && untilMatch[1] < loose.from) continue;
    }

    const status = first(event, 'STATUS')?.value.trim().toUpperCase();
    if (status === 'CANCELLED') continue;

    const uid = first(event, 'UID')?.value.trim() || `nouid-${startStamp8}-${out.length}`;
    const start = parseStamp(dtStartProp);
    if (!start) continue;
    const end = parseStamp(dtEndProp);
    const title = unescapeText(first(event, 'SUMMARY')?.value ?? '') || 'busy';
    const locationText = unescapeText(first(event, 'LOCATION')?.value ?? '');
    const location = locationText.split('\n')[0].trim().slice(0, 80) || null;
    const free = first(event, 'TRANSP')?.value.trim().toUpperCase() === 'TRANSPARENT';
    const base = { uid, title: title.slice(0, 120), location, free };

    if (start.time === null) {
      // All-day: DTEND is exclusive, and the dates are already wall-clock.
      const startDay = dayNum(start.date);
      const lengthDays = end
        ? Math.max(1, dayNum(end.date) - startDay)
        : Math.max(1, Math.round((durationMs(durationProp?.value) ?? 86_400_000) / 86_400_000));

      const starts: number[] = [];
      if (ruleProp && !recurrenceId) {
        const rule = parseRule(ruleProp.value);
        const untilDay = rule?.until ? dayNum(rule.until.date) : Infinity;
        if (rule) starts.push(...expandDays(startDay, rule, windowFromDay - lengthDays, windowToDay, untilDay));
        else starts.push(startDay);
      } else {
        starts.push(startDay);
      }

      const ex = exclusions(event);
      const skip = overridden.get(uid);
      for (const n of starts) {
        const date = fromDayNum(n);
        const key = compact(date);
        if (ruleProp && !recurrenceId && (ex.dates.has(date) || skip?.has(key))) continue;
        const endDate = fromDayNum(n + lengthDays - 1);
        if (endDate < windowStart || date > windowEnd) continue;
        out.push({
          ...base,
          id: idFor(uid, ruleProp && !recurrenceId ? key : recurrenceId ? occurrenceKey(parseStamp(recurrenceId)!) : null),
          startDate: date,
          startTime: null,
          endDate,
          endTime: null,
          allDay: true,
        });
      }
      continue;
    }

    // Timed. Work out the length once, then place each occurrence.
    const startMs = instantOf(start.date, start.time, start.zone);
    let length = 0;
    if (end && end.time) length = instantOf(end.date, end.time, end.zone) - startMs;
    else if (durationProp) length = durationMs(durationProp.value) ?? 0;
    length = Math.max(0, Math.min(length, 14 * 86_400_000));

    const occurrences: { startMs: number; key: string | null }[] = [];
    if (ruleProp && !recurrenceId) {
      const rule = parseRule(ruleProp.value);
      if (!rule) {
        occurrences.push({ startMs, key: null });
      } else {
        const untilMs = rule.until
          ? rule.until.time
            ? instantOf(rule.until.date, rule.until.time, rule.until.zone)
            : instantOf(rule.until.date, '23:59', start.zone)
          : Infinity;
        const untilDay = rule.until ? dayNum(rule.until.date) + 1 : Infinity;
        const lengthDays = Math.ceil(length / 86_400_000) + 1;
        const days = expandDays(
          dayNum(start.date),
          rule,
          windowFromDay - lengthDays - 1,
          windowToDay + 1,
          untilDay,
        );
        const ex = exclusions(event);
        const skip = overridden.get(uid);
        for (const n of days) {
          const date = fromDayNum(n);
          const ms = instantOf(date, start.time, start.zone);
          if (ms > untilMs) break;
          const key = keyFromMs(ms);
          if (ex.instants.has(ms) || ex.dates.has(date) || skip?.has(key)) continue;
          occurrences.push({ startMs: ms, key });
        }
      }
    } else {
      const rid = recurrenceId ? parseStamp(recurrenceId) : null;
      occurrences.push({ startMs, key: rid ? occurrenceKey(rid) : null });
    }

    for (const occ of occurrences) {
      const occEnd = occ.startMs + length;
      // Zero-length events still count if they start inside the trip.
      if (occ.startMs >= windowTo) continue;
      if (length > 0 ? occEnd <= windowFrom : occ.startMs < windowFrom) continue;
      const s = tripWallClock(new Date(occ.startMs));
      const e = tripWallClock(new Date(occEnd));
      out.push({
        ...base,
        id: idFor(uid, occ.key),
        startDate: s.date,
        startTime: s.time,
        endDate: e.date,
        endTime: e.time,
        allDay: false,
      });
    }
  }

  out.sort((a, b) =>
    a.startDate !== b.startDate
      ? a.startDate < b.startDate
        ? -1
        : 1
      : (a.startTime ?? '') < (b.startTime ?? '')
        ? -1
        : 1,
  );
  return out.slice(0, MAX_OCCURRENCES);
}

function idFor(uid: string, key: string | null): string {
  return (key ? `${uid}|${key}` : uid).slice(0, 300);
}

/** "20261220T190000Z" for a timed start, "20261220" for a day. */
function keyFromMs(ms: number): string {
  return `${new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
}

function occurrenceKey(stamp: Stamp): string {
  if (stamp.time === null) return compact(stamp.date);
  return keyFromMs(instantOf(stamp.date, stamp.time, stamp.zone));
}

function exclusions(event: RawEvent): { instants: Set<number>; dates: Set<string> } {
  const instants = new Set<number>();
  const dates = new Set<string>();
  for (const prop of event) {
    if (prop.name !== 'EXDATE') continue;
    for (const stamp of stampsOf(prop)) {
      if (stamp.time === null) dates.add(stamp.date);
      else instants.add(instantOf(stamp.date, stamp.time, stamp.zone));
    }
  }
  return { instants, dates };
}

/** The calendar's own name (X-WR-CALNAME), which Apple and Google both set. */
export function calendarName(text: string): string | null {
  const head = text.slice(0, Math.min(text.length, 20_000));
  const m = /(?:^|\n)X-WR-CALNAME[^:\n]*:([^\r\n]*)/i.exec(head);
  const name = m ? unescapeText(m[1]) : '';
  return name ? name.slice(0, 60) : null;
}
