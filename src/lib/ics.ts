import type { HostThreadRow, ThreadState, TripSummary } from '../../shared/types';
import { PLAN_HOURS, slotInstant } from '../../shared/dates';

/**
 * A real .ics file, so "put this in my calendar" actually does something.
 * Soft-holds export as TENTATIVE and confirmed plans as CONFIRMED, which is
 * how a calendar shows the distinction the design asks for.
 *
 * This is a one-way export, not a live sync — nothing reads back.
 */

export interface IcsEvent {
  uid: string;
  date: string;
  time: string | null;
  summary: string;
  state: ThreadState;
}

function stamp(at: Date): string {
  return `${at.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
}

function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/** iCalendar lines are capped at 75 octets and continue with a leading space. */
function fold(line: string): string {
  if (line.length <= 73) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 73));
  rest = rest.slice(73);
  while (rest.length > 72) {
    parts.push(` ${rest.slice(0, 72)}`);
    rest = rest.slice(72);
  }
  if (rest) parts.push(` ${rest}`);
  return parts.join('\r\n');
}

export function buildIcs(calendarName: string, events: IcsEvent[]): string {
  const now = stamp(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//shes-back-in-nyc//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`,
  ];

  for (const event of events) {
    const start = slotInstant(event.date, event.time);
    const end = new Date(start.getTime() + PLAN_HOURS * 3_600_000);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}@shes-back-in-nyc`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      fold(`SUMMARY:${escapeText(event.summary)}`),
      `STATUS:${event.state === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`,
      fold(
        `DESCRIPTION:${escapeText(
          event.state === 'confirmed' ? 'Confirmed plan.' : 'Soft-held — not confirmed yet.',
        )}`,
      ),
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/** The host's whole trip: every plan that has a day on it. */
export function icsFromHostThreads(trip: TripSummary, rows: HostThreadRow[]): string {
  return buildIcs(
    trip.title,
    rows
      .filter((row) => row.slotDate)
      .map((row) => ({
        uid: row.threadId,
        date: row.slotDate as string,
        time: row.slotTime,
        summary: `${row.guestName}${row.planNote ? ` · ${row.planNote}` : ''}`,
        state: row.state,
      })),
  );
}

export function downloadIcs(filename: string, contents: string): void {
  const blob = new Blob([contents], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
