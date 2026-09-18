import { useState } from 'react';
import { api } from '../lib/api';
import { slotKeyFromPath } from '../lib/paths';
import { navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';

/**
 * How a bidding war ends. The host picks a winner, which soft-holds the slot
 * for them and releases everyone else so they can choose again.
 */
export function AwardSlot({
  hostToken,
  date,
  hhmm,
}: {
  hostToken: string;
  date: string;
  hhmm: string;
}) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);
  const [picked, setPicked] = useState<string | null>(null);

  if (host.loading) return <Loading what="loading the bids" />;
  if (!host.data) {
    return <Dead title="this host link doesn't work" body={host.error ?? 'check the link.'} />;
  }

  const slotKey = slotKeyFromPath(date, hhmm);
  const contest = host.data.contests.find((c) => c.slotKey === slotKey);
  const back = () => navigate(`/t/${hostToken}`);

  if (!contest) {
    return (
      <Screen>
        <h1 className="h1">nothing to award</h1>
        <p className="sub">that slot isn't contested any more.</p>
        <button type="button" className="btn" onClick={back}>
          back to the dashboard →
        </button>
      </Screen>
    );
  }

  const selected = picked ?? contest.bids.find((b) => b.leading)?.guestId ?? null;
  const selectedName = contest.bids.find((b) => b.guestId === selected)?.guestName;

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">Award slot</div>
      </div>
      <h1 className="h1">{contest.slotLabel}</h1>
      <p className="sub">pick a winner (this ends the bidding for everyone else)</p>

      {host.error ? <Alert>{host.error}</Alert> : null}

      {contest.bids.length === 0 ? (
        <div className="empty">
          {contest.guestNames.join(' and ')} both want this slot but neither has bid yet.
        </div>
      ) : null}

      {contest.bids.map((bid) => {
        const on = bid.guestId === selected;
        return (
          <button
            type="button"
            key={bid.guestId}
            className="slat tappable"
            style={{
              borderColor: 'var(--ink)',
              background: on ? 'var(--wash-orange)' : '#fff',
            }}
            aria-pressed={on}
            onClick={() => setPicked(bid.guestId)}
          >
            <span>
              {bid.leading ? '👑 ' : ''}
              {bid.guestName}: {bid.text}
            </span>
            <span className={`check${on ? ' on' : ''}`} aria-hidden="true">
              {on ? '✓' : '○'}
            </span>
          </button>
        );
      })}

      {/* Guests who never bid can still be awarded the slot. */}
      {contest.guestNames
        .filter((name) => !contest.bids.some((b) => b.guestName === name))
        .map((name) => (
          <div className="slat" key={name} style={{ borderColor: 'var(--rule)' }}>
            <span style={{ color: 'var(--ink-ghost)' }}>{name}: no bid yet</span>
          </div>
        ))}

      <button
        type="button"
        className="btn"
        style={{ background: 'var(--line-red)', borderColor: 'var(--line-red)' }}
        disabled={!selected}
        onClick={async () => {
          if (!selected) return;
          await host.run(() => api.award(hostToken, slotKey, selected));
          back();
        }}
      >
        {selectedName ? `lock it in for ${selectedName} →` : 'pick someone first'}
      </button>
      <button type="button" className="btn ghost" onClick={back}>
        not yet — let it keep going
      </button>
    </Screen>
  );
}
