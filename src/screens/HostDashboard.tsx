import { useState } from 'react';
import type { HostThreadRow, ThreadState } from '../../shared/types';
import { rangeLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { STATE_COLOR, STATE_LABEL } from '../lib/lines';
import { awardPath, copyText } from '../lib/paths';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';
import { HostCalendar } from '../components/HostCalendar';

/** The order plans are listed in: loudest problem first. */
const SECTIONS: ThreadState[] = ['soft_held', 'candidate', 'confirmed', 'floated', 'released'];

/**
 * The host's home: the trip as a calendar, then everything that wants a
 * decision — contested slots, merge requests, then plans by state.
 */
export function HostDashboard({ hostToken }: { hostToken: string }) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);
  const [copied, setCopied] = useState(false);

  if (host.loading) return <Loading what="loading your trip" />;
  if (!host.data) {
    return (
      <Dead
        title="this host link doesn't work"
        body={host.error ?? 'check the link, or create the trip again.'}
      />
    );
  }

  const { trip, inviteUrl, calendar, threads, contests, mergeRequests } = host.data;
  const byState = (state: ThreadState) => threads.filter((t) => t.state === state);

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">Host dashboard</div>
      </div>
      <p className="sub" style={{ marginBottom: 8 }}>
        {trip.title} · {rangeLabel(trip.startDate, trip.endDate)}
      </p>

      <HostCalendar days={calendar} />

      {host.error ? <Alert>{host.error}</Alert> : null}

      <div className="share">
        <div className="tag" style={{ marginBottom: 8 }}>
          share this link with everyone
        </div>
        <code>{inviteUrl}</code>
        <button
          type="button"
          className="btn ghost"
          onClick={async () => {
            setCopied(await copyText(inviteUrl));
          }}
        >
          {copied ? 'copied ✓' : 'copy invite link'}
        </button>
      </div>

      <div className="divider" />

      {contests.length === 0 &&
      mergeRequests.length === 0 &&
      threads.length === 0 ? (
        <div className="empty">
          nobody has replied yet. send that link to a few people and this fills up.
        </div>
      ) : null}

      {contests.map((contest) => (
        <div key={contest.slotKey}>
          <div className="tag">⚠ contested — bidding war</div>
          <button
            type="button"
            className="slat tappable"
            style={{ borderColor: 'var(--line-red)' }}
            onClick={() => navigate(awardPath(hostToken, contest.slotKey))}
          >
            <span>
              {contest.guestNames.join(' vs ')} · {contest.slotLabel}
            </span>
            <span className="dot" style={{ background: 'var(--line-red)' }} />
          </button>
        </div>
      ))}

      {mergeRequests.map((request) => (
        <div key={request.label}>
          <div className="tag">🔗 merge requested</div>
          <div
            className="slat"
            style={{
              borderColor: 'var(--line-blue)',
              flexDirection: 'column',
              alignItems: 'stretch',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <span>{request.label}</span>
              <span className="dot" style={{ background: 'var(--line-blue)' }} />
            </div>
            <a className="link-note" {...linkProps(`/t/${hostToken}/merge`)}>
              merge into one thread →
            </a>
          </div>
        </div>
      ))}

      {SECTIONS.map((state) => {
        const rows = byState(state);
        if (!rows.length) return null;
        return (
          <div key={state}>
            <div className="tag">{STATE_LABEL[state]}</div>
            {rows.map((row) => (
              <ThreadSlat
                key={row.threadId}
                row={row}
                onLock={() => void host.run(() => api.hostLock(hostToken, row.threadId))}
              />
            ))}
          </div>
        );
      })}

      <div className="subnav">
        <button
          type="button"
          className="btn ghost"
          onClick={() => navigate(`/t/${hostToken}/calendar`)}
        >
          calendar view
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => navigate(`/t/${hostToken}/merge`)}
        >
          all threads
        </button>
      </div>
    </Screen>
  );
}

function ThreadSlat({ row, onLock }: { row: HostThreadRow; onLock: () => void }) {
  const color = STATE_COLOR[row.state];
  const lockable = row.state === 'soft_held' || row.state === 'candidate';

  if (!lockable) {
    return (
      <div className="slat" style={{ borderColor: color }}>
        <span>{row.label}</span>
        <span className="dot" style={{ background: color }} />
      </div>
    );
  }

  return (
    <button
      type="button"
      className="slat tappable"
      style={{ borderColor: color }}
      onClick={onLock}
      title={row.hostLocked ? 'you have locked this in' : 'tap to lock this in'}
    >
      <span>
        {row.label}
        {row.hostLocked ? ' · you’re in' : ''}
      </span>
      <span className="dot" style={{ background: color }} />
    </button>
  );
}
