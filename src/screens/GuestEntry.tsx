import { useState } from 'react';
import type { GuestPayload, Relationship, TripSummary } from '../../shared/types';
import { rangeLabel, slotLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { forgetGuest, recallGuest, rememberGuest } from '../lib/memory';
import { STATE_COLOR, STATE_LABEL } from '../lib/lines';
import { navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';
import { Hero, HeroCompact } from '../components/Hero';

const RELATIONSHIPS: Relationship[] = ['family', 'friend', 'work'];

/**
 * The invite link. Someone opening it for the first time lands on the hero and
 * says who they are; someone coming back is recognized by the token this
 * browser kept, and gets the shorter welcome-back screen instead.
 */
export function GuestEntry({ inviteToken }: { inviteToken: string }) {
  const known = recallGuest(inviteToken);
  const invite = useResource(() => api.getInvite(inviteToken), `invite:${inviteToken}`);

  if (known) {
    return <WelcomeBack inviteToken={inviteToken} guestToken={known} />;
  }
  if (invite.loading) return <Loading what="opening the invite" />;
  if (!invite.data) {
    return (
      <Dead
        title="this link doesn't work"
        body={invite.error ?? 'ask whoever sent it for a fresh one.'}
      />
    );
  }
  return <Landing inviteToken={inviteToken} trip={invite.data.trip} />;
}

function Landing({ inviteToken, trip }: { inviteToken: string; trip: TripSummary }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [relationship, setRelationship] = useState<Relationship>('family');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.identify(inviteToken, { name, email, relationship });
      rememberGuest(inviteToken, result.guestToken);
      navigate(result.returning ? `/g/${result.guestToken}` : `/g/${result.guestToken}/availability`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something went wrong');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Hero />
      <h1 className="h1">{trip.headline}</h1>
      <p className="sub">
        {rangeLabel(trip.startDate, trip.endDate)} · conquering the city again. say hi before{' '}
        {trip.hostName} is booked solid
      </p>

      <form onSubmit={submit}>
        {error ? <Alert>{error}</Alert> : null}

        <label className="tag" htmlFor="guest-name">
          you are
        </label>
        <input
          id="guest-name"
          className="field"
          placeholder="your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          maxLength={60}
          required
        />
        <input
          className="field"
          type="email"
          placeholder="your email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          maxLength={200}
          required
        />
        <p className="sub" style={{ marginTop: -4, fontSize: 13 }}>
          so this link knows you next time, and so you hear when your plan moves. one-click to stop.
        </p>

        <div className="tag">we are</div>
        <div className="pills">
          {RELATIONSHIPS.map((option) => (
            <button
              type="button"
              key={option}
              className={`pill line-red${relationship === option ? ' on' : ''}`}
              aria-pressed={relationship === option}
              onClick={() => setRelationship(option)}
            >
              {option}
            </button>
          ))}
        </div>

        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'one sec…' : 'let’s go →'}
        </button>
      </form>
    </Screen>
  );
}

function WelcomeBack({
  inviteToken,
  guestToken,
}: {
  inviteToken: string;
  guestToken: string;
}) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);

  if (guest.loading) return <Loading what="finding your plan" />;

  // The remembered token no longer resolves, so start over as a new guest.
  if (!guest.data) {
    forgetGuest(inviteToken);
    return (
      <Dead
        title="let's start again"
        body="we couldn't find your plan on this device. reload the invite link to sign back in."
      />
    );
  }

  const { trip, me, thread }: GuestPayload = guest.data;
  const where = thread.slotDate ? slotLabel(thread.slotDate, thread.slotTime) : 'no day yet';

  return (
    <Screen trip={trip}>
      <div className="scr-label">
        <span className="badge-aux">returning guest</span>
        <div className="scr-name">Welcome back</div>
      </div>
      <HeroCompact />
      <h1 className="h1">
        hey {me.name}, welcome back
      </h1>
      <p className="sub">here's where things stand</p>

      <div className="slat" style={{ borderColor: STATE_COLOR[thread.state] }}>
        <span>{where}</span>
        <span className="tag" style={{ margin: 0, color: STATE_COLOR[thread.state] }}>
          {STATE_LABEL[thread.state]}
        </span>
      </div>

      <button type="button" className="btn" onClick={() => navigate(`/g/${guestToken}`)}>
        see my full plan →
      </button>
      <button
        type="button"
        className="btn ghost"
        onClick={() => navigate(`/g/${guestToken}/availability`)}
      >
        something changed — update my availability
      </button>
    </Screen>
  );
}
