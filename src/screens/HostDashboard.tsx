import { useEffect, useState } from 'react';
import type { HostThreadRow, ThreadState } from '../../shared/types';
import { rangeLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { STATE_COLOR, STATE_LABEL } from '../lib/lines';
import { rememberHostTrip } from '../lib/memory';
import { awardPath, copyText } from '../lib/paths';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';
import { HostCalendar } from '../components/HostCalendar';

/** The order plans are listed in: things wanting a decision first. */
const SECTIONS: ThreadState[] = [
  'needs_time',
  'soft_held',
  'candidate',
  'confirmed',
  'floated',
  'released',
];

/**
 * The host's home: the trip as a calendar, then everything that wants a
 * decision — contested slots, merge requests, then plans by state.
 */
export function HostDashboard({ hostToken }: { hostToken: string }) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);
  const [copied, setCopied] = useState(false);

  // Opening a host link on any device adds the trip to that device's home page.
  const loadedTitle = host.data?.trip.title;
  useEffect(() => {
    if (loadedTitle !== undefined) rememberHostTrip(hostToken, loadedTitle);
  }, [hostToken, loadedTitle]);

  if (host.loading) return <Loading what="loading your trip" />;
  if (!host.data) {
    return (
      <Dead
        title="this host link doesn't work"
        body={host.error ?? 'check the link, or create the trip again.'}
      />
    );
  }

  const { trip, inviteUrl, calendar, threads, contests, mergeRequests, pendingTagAlongs } =
    host.data;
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

      {pendingTagAlongs > 0 ? (
        <a className="tagalong-link" {...linkProps(`/t/${hostToken}/events`)}>
          <span>
            <strong>
              {pendingTagAlongs} {pendingTagAlongs === 1 ? 'person wants' : 'people want'} to tag
              along
            </strong>
            <br />
            to things in your calendar — say yes or no
          </span>
          <span aria-hidden="true">→</span>
        </a>
      ) : null}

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
              <ThreadSlat key={row.threadId} row={row} hostToken={hostToken} />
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
        <button
          type="button"
          className="btn ghost"
          onClick={() => navigate(`/t/${hostToken}/events`)}
        >
          your calendar
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => navigate(`/t/${hostToken}/settings`)}
        >
          trip settings
        </button>
      </div>
    </Screen>
  );
}

/**
 * Tapping a plan opens it. It used to lock the plan in on the spot, which made
 * a decision out of a glance.
 */
function ThreadSlat({ row, hostToken }: { row: HostThreadRow; hostToken: string }) {
  const color = STATE_COLOR[row.state];
  return (
    <button
      type="button"
      className="slat tappable"
      style={{ borderColor: color }}
      onClick={() => navigate(`/t/${hostToken}/plan/${row.threadId}`)}
      title={`open ${row.guestName}'s plan`}
    >
      <span>
        {row.label}
        {row.hostLocked && !row.guestLocked ? ' · you’re in' : ''}
      </span>
      <span className="dot" style={{ background: color }} />
    </button>
  );
}
