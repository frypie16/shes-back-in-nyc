import type { BusyDay } from '../../shared/types';
import { windowLabel } from '../../shared/dates';

const WINDOW = 7;

const LEVEL_TEXT: Record<BusyDay['level'], string> = {
  free: 'free',
  some: 'slightly busier',
  busy: 'mostly booked',
};

/**
 * How packed the trip is, as anonymous blocks with days and dates. No names,
 * no plans, and it has no bearing on your own slot.
 *
 * Three levels, because a day with work in the middle of it is not a busy
 * day: empty, hatched for partly taken, solid for mostly gone. The times for
 * the day in focus are spelled out underneath so you can pick around them.
 */
export function BusyStrip({ days, focusDate }: { days: BusyDay[]; focusDate: string | null }) {
  if (days.length === 0) return null;

  // Center the 7-day window on your slot, clamped to the trip.
  const focusIndex = focusDate ? days.findIndex((d) => d.date === focusDate) : 0;
  const start =
    days.length <= WINDOW
      ? 0
      : Math.max(0, Math.min((focusIndex < 0 ? 0 : focusIndex) - 3, days.length - WINDOW));
  const shown = days.slice(start, start + WINDOW);
  const columns = `repeat(${shown.length}, 1fr)`;

  const focused = focusDate ? days.find((d) => d.date === focusDate) : null;

  return (
    <>
      <div className="busy-labels" style={{ gridTemplateColumns: columns }}>
        {shown.map((d) => (
          <span key={d.date}>{d.dayOfMonth}</span>
        ))}
      </div>
      <div className="busy-strip" style={{ gridTemplateColumns: columns }}>
        {shown.map((d) => (
          <div
            key={d.date}
            className={`b${d.level === 'busy' ? ' busy' : d.level === 'some' ? ' some' : ''}`}
            title={`${d.weekday} ${d.dayOfMonth} — ${LEVEL_TEXT[d.level]}${
              d.windows.length
                ? `: ${d.windows.map((w) => windowLabel(w.start, w.end)).join(', ')}`
                : ''
            }`}
          />
        ))}
      </div>
      <div
        className="busy-labels"
        style={{ gridTemplateColumns: columns, marginTop: 4, color: 'var(--ink-hairline)' }}
      >
        {shown.map((d) => (
          <span key={d.date}>{d.weekday}</span>
        ))}
      </div>

      {focused ? (
        <div className="tag" style={{ marginTop: 10, marginBottom: 0 }}>
          {focused.windows.length === 0
            ? `${focused.weekday} ${focused.dayOfMonth} is clear`
            : `${focused.weekday} ${focused.dayOfMonth}: taken ${focused.windows
                .map((w) => windowLabel(w.start, w.end))
                .join(', ')}`}
        </div>
      ) : null}
    </>
  );
}

/** The same three levels as a legend, for the host's own screens. */
export function BusyLegend() {
  return (
    <div className="legend">
      <span>
        <i className="b" /> free
      </span>
      <span>
        <i className="b some" /> partly
      </span>
      <span>
        <i className="b busy" /> mostly booked
      </span>
    </div>
  );
}
