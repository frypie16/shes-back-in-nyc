import type { BusyDay } from '../../shared/types';

const WINDOW = 7;

/**
 * How packed the trip is, as anonymous blocks with days and dates. No names,
 * no plans, and it has no bearing on your own slot — that is the whole point
 * of showing it.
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
            className={d.busy ? 'b busy' : 'b'}
            title={`${d.weekday} ${d.dayOfMonth} — ${d.busy ? 'something booked' : 'free'}`}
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
    </>
  );
}
