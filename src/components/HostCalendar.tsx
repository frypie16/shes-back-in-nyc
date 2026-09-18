import type { CalendarDay } from '../../shared/types';
import { DAY_MARK_STYLE } from '../lib/lines';

const HEADERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * The trip at a glance, one cell per day, colored by the strongest thing
 * happening that day. Leading blanks line the first day up under its weekday,
 * so a trip of any length keeps the 7-column grid from the design.
 */
export function HostCalendar({
  days,
  onPickDay,
}: {
  days: CalendarDay[];
  onPickDay?: (date: string) => void;
}) {
  const lead = days.length ? days[0].weekdayIndex : 0;

  return (
    <div className="cal">
      {HEADERS.map((h, i) => (
        <span key={`${h}${i}`}>{h}</span>
      ))}
      {Array.from({ length: lead }, (_, i) => (
        <span key={`lead${i}`} />
      ))}
      {days.map((day) => {
        const style = day.mark ? DAY_MARK_STYLE[day.mark] : undefined;
        const label = `${day.weekday} ${day.dayOfMonth}${day.mark ? ` — ${day.mark.replace('_', '-')}` : ''}`;
        return onPickDay ? (
          <button
            type="button"
            key={day.date}
            className="d"
            style={{ ...style, border: 0, font: 'inherit', cursor: 'pointer' }}
            onClick={() => onPickDay(day.date)}
            aria-label={label}
          >
            {day.dayOfMonth}
          </button>
        ) : (
          <span className="d" key={day.date} style={style} title={label}>
            {day.dayOfMonth}
          </span>
        );
      })}
    </div>
  );
}
