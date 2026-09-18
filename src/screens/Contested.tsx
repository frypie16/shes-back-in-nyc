import { useState } from 'react';
import type { BidView } from '../../shared/types';
import { api } from '../lib/api';
import { navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';

/**
 * The bidding war. Two guests called the same exact slot, so they outbid each
 * other with offers and the host picks a winner. It is meant to be absurd, so
 * the screen leans in — while still saying plainly what to do and by when.
 */
export function Contested({ guestToken }: { guestToken: string }) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);
  const [bid, setBid] = useState('');

  if (guest.loading) return <Loading what="checking the slot" />;
  if (!guest.data) {
    return <Dead title="this link doesn't work" body={guest.error ?? 'ask for a fresh one.'} />;
  }

  const { trip, contest } = guest.data;
  if (!contest) {
    return (
      <Screen trip={trip}>
        <h1 className="h1">no bidding war here</h1>
        <p className="sub">nobody is fighting you for this slot.</p>
        <button type="button" className="btn" onClick={() => navigate(`/g/${guestToken}`)}>
          back to your plan →
        </button>
      </Screen>
    );
  }

  const mine = contest.bids.find((b) => b.mine) ?? null;
  const theirs = contest.bids.filter((b) => !b.mine);
  const rivals = theirs.map((b) => b.guestName).join(' + ') || 'someone else';

  async function throwDown(event: React.FormEvent) {
    event.preventDefault();
    const text = bid.trim();
    if (!text) return;
    await guest.run(() => api.bid(guestToken, text));
    setBid('');
  }

  return (
    <Screen trip={trip}>
      <div className="scr-label">
        <span className="badge-branch">bidding war</span>
        <div className="scr-name">Contested slot</div>
      </div>

      <h1 className="h1" style={{ textAlign: 'center' }}>
        {contest.slotLabel}
      </h1>
      <p className="sub" style={{ textAlign: 'center' }}>
        uh oh, you + {rivals} both called this slot.
        <br />
        outbid each other. funniest/best offer wins
      </p>

      {/* The round and the deadline: without them nobody knows the rules. */}
      <div className="bid-meta">
        <span className="pill on line-yellow" style={{ cursor: 'default', margin: 0 }}>
          ⏱ round {contest.round} ·{' '}
          {contest.hoursLeftToBid > 0 ? `${contest.hoursLeftToBid}h left to bid` : 'bidding closed'}
        </span>
      </div>

      {guest.error ? <Alert>{guest.error}</Alert> : null}

      {theirs.length <= 1 ? (
        <div className="vs" style={{ marginTop: 10 }}>
          <Side bid={mine} fallbackName="you" mine />
          <div className="vs-mid" aria-hidden="true">
            VS
          </div>
          <Side bid={theirs[0] ?? null} fallbackName={rivals} />
        </div>
      ) : (
        <div className="bid-list">
          <Side bid={mine} fallbackName="you" mine />
          {theirs.map((b) => (
            <Side key={b.guestId} bid={b} fallbackName={b.guestName} />
          ))}
        </div>
      )}

      <form onSubmit={throwDown}>
        <input
          className="field"
          placeholder="your counter-bid…"
          value={bid}
          maxLength={140}
          onChange={(e) => setBid(e.target.value)}
          aria-label="your counter-bid"
        />
        <button
          type="submit"
          className="btn"
          style={{ background: 'var(--line-red)', borderColor: 'var(--line-red)' }}
          disabled={contest.hoursLeftToBid <= 0 || !bid.trim()}
        >
          throw down your bid →
        </button>
      </form>

      <button
        type="button"
        className="btn ghost"
        onClick={async () => {
          await guest.run(() => api.release(guestToken));
          navigate(`/g/${guestToken}/availability`);
        }}
      >
        forfeit and choose another slot
      </button>

      <div className="tag" style={{ marginTop: 16, marginBottom: 0 }}>
        {trip.hostName} picks the winner when bidding closes
      </div>
    </Screen>
  );
}

function Side({
  bid,
  fallbackName,
  mine = false,
}: {
  bid: BidView | null;
  fallbackName: string;
  mine?: boolean;
}) {
  return (
    <div className={`vs-side${mine ? ' mine' : ''}`}>
      <div className="tag" style={{ color: 'var(--line-yellow)', marginBottom: 6 }}>
        {bid?.leading ? '👑 ' : ''}
        {mine ? 'you' : (bid?.guestName ?? fallbackName)}
      </div>
      {bid ? bid.text : <span style={{ opacity: 0.6 }}>no bid yet</span>}
    </div>
  );
}
