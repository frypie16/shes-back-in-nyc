import { useState } from 'react';
import type { HostThreadRow } from '../../shared/types';
import { slotLabel, timeLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { STATE_COLOR, STATE_LABEL } from '../lib/lines';
import { awardPath } from '../lib/paths';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Notice, Screen } from '../components/Screen';

/**
 * One plan, in full. Tapping a plan on the dashboard used to lock it in on the
 * spot, which is no way to treat someone's evening — it opens this instead:
 * everything they said, then the decisions, each one deliberate.
 */
export function HostPlanDetail({
  hostToken,
  threadId,
}: {
  hostToken: string;
  threadId: string;
}) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);

  if (host.loading) return <Loading what="loading the plan" />;
  if (!host.data) {
    return <Dead title="this host link doesn't work" body={host.error ?? 'check the link.'} />;
  }

  const back = () => navigate(`/t/${hostToken}`);
  const row = host.data.threads.find((t) => t.threadId === threadId);
  if (!row) {
    return (
      <Screen>
        <h1 className="h1">that plan is gone</h1>
        <p className="sub">it may have been removed.</p>
        <button type="button" className="btn" onClick={back}>
          back to the dashboard →
        </button>
      </Screen>
    );
  }

  const { trip } = host.data;
  const hasTime = !!row.slotDate && !!row.slotTime;
  const dayOptions = row.candidateDates.length
    ? row.candidateDates
    : row.slotDate
      ? [row.slotDate]
      : [];

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">{row.guestName}'s plan</div>
      </div>

      <a className="link-note" {...linkProps(`/t/${hostToken}`)}>
        ↩ back to Host dashboard
      </a>

      <div className="slat" style={{ borderColor: STATE_COLOR[row.state] }}>
        <span>{row.slotDate ? slotLabel(row.slotDate, row.slotTime) : 'no day settled'}</span>
        <span className="tag" style={{ margin: 0, color: STATE_COLOR[row.state] }}>
          {STATE_LABEL[row.state]}
        </span>
      </div>

      {host.error ? <Alert>{host.error}</Alert> : null}

      {row.contested ? (
        <Notice>
          <a {...linkProps(awardPath(hostToken, `${row.slotDate}|${row.slotTime}`))}>
            this slot is contested — award it to settle the bidding →
          </a>
        </Notice>
      ) : null}

      <dl className="detail">
        <dt>who</dt>
        <dd>
          {row.guestName} · {row.relationship}
          <br />
          <span style={{ color: 'var(--ink-soft)', fontSize: 13 }}>{row.guestEmail}</span>
        </dd>

        <dt>the plan</dt>
        <dd>{row.planNote ?? <span style={{ color: 'var(--ink-ghost)' }}>nothing said</span>}</dd>

        <dt>how precise they were</dt>
        <dd>
          {row.fidelity === 0
            ? 'just a vibe — no day yet'
            : row.fidelity === 1
              ? `a day or two — offered ${row.candidateDates.map((d) => slotLabel(d, null)).join(', ') || 'nothing yet'}`
              : 'an exact time'}
        </dd>

        {row.plusOne ? (
          <>
            <dt>wants to bring</dt>
            <dd>{row.plusOne}</dd>
          </>
        ) : null}

        {row.partyWith.length ? (
          <>
            <dt>merged with</dt>
            <dd>{row.partyWith.join(', ')}</dd>
          </>
        ) : null}

        <dt>locked in by</dt>
        <dd>
          {row.guestLocked ? `${row.guestName} ✓` : `${row.guestName} — not yet`}
          <br />
          {row.hostLocked ? 'you ✓' : 'you — not yet'}
        </dd>
      </dl>

      {/* Which day, if it is not settled yet. */}
      {row.state !== 'confirmed' && dayOptions.length > 0 && !hasTime ? (
        <>
          <div className="tag">
            {row.state === 'needs_time'
              ? `day settled — waiting on ${row.guestName} for a time`
              : 'go with which day?'}
          </div>
          <div className="pills">
            {dayOptions.map((date) => (
              <button
                type="button"
                key={date}
                className={`pill line-yellow${row.slotDate === date ? ' on' : ''}`}
                onClick={() => void host.run(() => api.pickDay(hostToken, row.threadId, date))}
              >
                {slotLabel(date, null)}
              </button>
            ))}
          </div>
          <div className="tag">
            picking a day asks {row.guestName} for a time. nothing is confirmed until there is one.
          </div>
        </>
      ) : null}

      {row.fidelity === 0 && dayOptions.length === 0 ? (
        <div className="empty">
          {row.guestName} hasn't picked a day yet — they said they're around and will come back to
          it. Nothing for you to do until then.
        </div>
      ) : null}

      {/* Locking in, only ever with a day and a time on the plan. */}
      {hasTime && row.state !== 'confirmed' && !row.contested ? (
        <button
          type="button"
          className="btn"
          disabled={row.hostLocked}
          onClick={() => void host.run(() => api.hostLock(hostToken, row.threadId))}
        >
          {row.hostLocked
            ? row.guestLocked
              ? 'locked in'
              : `you're in — waiting on ${row.guestName}`
            : `lock in ${timeLabel(row.slotTime as string)} →`}
        </button>
      ) : null}

      {row.state === 'confirmed' ? (
        <div className="sync-chip" style={{ marginTop: 12 }}>
          ✓ confirmed by both of you
        </div>
      ) : null}

      {row.state !== 'floated' ? (
        <button
          type="button"
          className="btn ghost"
          onClick={() => void host.run(() => api.hostReleasePlan(hostToken, row.threadId))}
        >
          send it back to no day yet
        </button>
      ) : null}

      <div className="danger">
        <div className="tag">remove {row.guestName}</div>
        {confirmingRemoval ? (
          <>
            <p className="sub" style={{ marginBottom: 12 }}>
              this deletes {row.guestName}, their plan and any bids. it cannot be undone, and their
              link will stop working.
            </p>
            <button
              type="button"
              className="btn danger-btn"
              onClick={async () => {
                await host.run(() => api.deleteGuest(hostToken, row.guestId));
                back();
              }}
            >
              yes, remove {row.guestName}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setConfirmingRemoval(false)}
            >
              keep them
            </button>
          </>
        ) : (
          <button type="button" className="btn ghost" onClick={() => setConfirmingRemoval(true)}>
            remove this person
          </button>
        )}
      </div>

      <div className="tag" style={{ marginTop: 16, marginBottom: 0 }}>
        {trip.title}
      </div>
    </Screen>
  );
}

/** Reused by the dashboard so both places describe a plan the same way. */
export function planSummaryLine(row: HostThreadRow): string {
  return row.label;
}
