import type { HostThreadRow, TripSummary } from '../../shared/types';
import { slotInstant } from '../../shared/dates';

/**
 * A real .ics file for the confirmed and soft-held plans, so "put this in my
 * calendar" actually does something. Soft-holds export as TENTATIVE, which is
 * how a calendar shows the distinction the design asks for.
 *
 * This is a one-way export, not a live sync — nothing reads back.
 */

const PLAN_HOURS = 2;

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

export function buildIcs(trip: TripSummary, rows: HostThreadRow[]): string {
  const now = stamp(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//shes-back-in-nyc//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(trip.title)}`,
  ];

  for (const row of rows) {
    if (!row.slotDate) continue;
    const start = slotInstant(row.slotDate, row.slotTime);
    const end = new Date(start.getTime() + PLAN_HOURS * 3_600_000);
    const summary = `${row.guestName}${row.planNote ? ` · ${row.planNote}` : ''}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${row.threadId}@shes-back-in-nyc`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      fold(`SUMMARY:${escapeText(summary)}`),
      `STATUS:${row.state === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`,
      fold(
        `DESCRIPTION:${escapeText(
          row.state === 'confirmed' ? 'Confirmed plan.' : 'Soft-held — not confirmed yet.',
        )}`,
      ),
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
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
