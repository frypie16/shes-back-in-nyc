import { dayHeading, timeLabel } from '../../shared/dates';

/** The few fields every event view shares, guest or host side. */
interface EventTimes {
  startDate: string;
  startTime: string | null;
  endDate: string;
  endTime: string | null;
}

/** "7:30pm–9:30pm", "all day", or "all day, through sat, dec 26". */
export function eventTimeLabel(event: EventTimes): string {
  if (!event.startTime || !event.endTime) {
    return event.endDate > event.startDate ? `all day, through ${dayHeading(event.endDate)}` : 'all day';
  }
  if (event.endDate > event.startDate) {
    return `${timeLabel(event.startTime)} – ${dayHeading(event.endDate)} ${timeLabel(event.endTime)}`;
  }
  if (event.endTime === event.startTime) return timeLabel(event.startTime);
  return `${timeLabel(event.startTime)}–${timeLabel(event.endTime)}`;
}

/** Events grouped under their start day, days in order. */
export function byDay<T extends EventTimes>(events: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const event of events) {
    groups.set(event.startDate, [...(groups.get(event.startDate) ?? []), event]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
}
