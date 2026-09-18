import type { HostThreadRow } from '../../shared/types';
import { dayHeading, timeLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { downloadIcs, icsFromHostThreads } from '../lib/ics';
import { STATE_COLOR } from '../lib/lines';
import { navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Dead, Loading, Screen } from '../components/Screen';

/**
 * The trip as it would sit in a calendar, confirmed plans distinct from
 * soft-holds, with a real .ics export. The design's chip said "synced"; this
 * exports on demand instead, because nothing here writes to your calendar.
 */
export function CalendarSync({ hostToken }: { hostToken: string }) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);

  if (host.loading) return <Loading what="loading your calendar" />;
  if (!host.data) {
    return <Dead title="this host link doesn't work" body={host.error ?? 'check the link.'} />;
  }

  const { trip, threads } = host.data;
  const dated = threads.filter(
    (t) => t.slotDate && (t.state === 'confirmed' || t.state === 'soft_held'),
  );
  const days = [...new Set(dated.map((t) => t.slotDate as string))].sort();

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">Confirmed &amp; held</div>
      </div>

      <div className="sync-chip">✓ ready for your calendar</div>

      {days.length === 0 ? (
        <div className="empty">nothing is held or confirmed yet.</div>
      ) : (
        days.map((date) => (
          <div className="mini-day" key={date}>
            <div className="tag">{dayHeading(date)}</div>
            {dated
              .filter((t) => t.slotDate === date)
              .map((row) => (
                <Row key={row.threadId} row={row} />
              ))}
          </div>
        ))
      )}

      <div className="tag">
        soft-holds export as tentative · confirmed plans export as confirmed, one-way
      </div>

      <button
        type="button"
        className="btn"
        disabled={dated.length === 0}
        onClick={() => downloadIcs('shes-back-in-nyc.ics', icsFromHostThreads(trip, dated))}
      >
        download .ics →
      </button>
      <button type="button" className="btn ghost" onClick={() => navigate(`/t/${hostToken}`)}>
        back to the dashboard
      </button>
    </Screen>
  );
}

function Row({ row }: { row: HostThreadRow }) {
  const confirmed = row.state === 'confirmed';
  const color = STATE_COLOR[row.state];
  const when = row.slotTime ? `, ${timeLabel(row.slotTime)}` : '';
  return (
    <div
      className="slat"
      style={{ borderColor: color, background: confirmed ? 'var(--wash-green)' : '#fff' }}
    >
      <span>
        {row.guestName} · {row.planNote ?? 'plans'}
        {when}
        {confirmed ? '' : ' · tentative'}
      </span>
      <span className="dot" style={{ background: color }} />
    </div>
  );
}
