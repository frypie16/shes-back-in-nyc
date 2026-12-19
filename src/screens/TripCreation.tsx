import { useEffect, useState } from 'react';
import type { BusyBlock, MyTrip } from '../../shared/types';
import { addDays } from '../../shared/dates';
import { api, ApiFailure } from '../lib/api';
import {
  forgetPasscode,
  recallPasscode,
  rememberHostTrip,
  rememberPasscode,
} from '../lib/memory';
import { navigate } from '../lib/router';
import { TripsYouHost } from '../components/TripsYouHost';
import { Alert, Screen } from '../components/Screen';
import { BusyBlockForm, describeBlock } from '../components/BusyBlockForm';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * The home page is the host's alone: nothing shows, and nothing can be created,
 * until the host passcode has been entered. Guests never see this page; they
 * arrive on their own invite links.
 */
export function TripCreation() {
  const [passcode, setPasscode] = useState<string | null>(null);
  const [trips, setTrips] = useState<MyTrip[]>([]);
  const [checking, setChecking] = useState(() => recallPasscode() !== null);
  const [typed, setTyped] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unlock(code: string, typedByHand: boolean) {
    setError(null);
    try {
      const result = await api.myTrips(code);
      rememberPasscode(code);
      for (const trip of result.trips) rememberHostTrip(trip.hostToken, trip.title);
      setTrips(result.trips);
      setPasscode(code);
    } catch (err) {
      if (err instanceof ApiFailure && err.status === 401) forgetPasscode();
      // A stale saved passcode fails quietly; a typed one says why.
      if (typedByHand || !(err instanceof ApiFailure && err.status === 401)) {
        setError(err instanceof Error ? err.message : 'something went wrong');
      }
    }
  }

  useEffect(() => {
    const saved = recallPasscode();
    if (!saved) return;
    void unlock(saved, false).finally(() => setChecking(false));
  }, []);

  if (checking) {
    return (
      <Screen>
        <p className="sub">one sec…</p>
      </Screen>
    );
  }

  if (passcode === null) {
    return (
      <Screen>
        <div className="scr-label">
          <span className="badge-host">host</span>
          <div className="scr-name">Host sign-in</div>
        </div>
        <h1 className="h1">hi, it's me</h1>
        <p className="sub">this page is just for the host. what's the passcode?</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!typed.trim()) return;
            setUnlocking(true);
            await unlock(typed.trim(), true);
            setUnlocking(false);
          }}
        >
          {error ? <Alert>{error}</Alert> : null}
          <input
            className="field"
            type="password"
            placeholder="host passcode"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label="host passcode"
            autoComplete="current-password"
            autoFocus
          />
          <button type="submit" className="btn" disabled={unlocking}>
            {unlocking ? 'checking…' : 'let me in →'}
          </button>
        </form>
        <div className="tag" style={{ marginTop: 12 }}>
          invited by a friend? use the link they sent you instead.
        </div>
      </Screen>
    );
  }

  return (
    <NewTrip
      passcode={passcode}
      trips={trips}
      onDeleted={(token) => setTrips((all) => all.filter((t) => t.hostToken !== token))}
      onLock={() => {
        forgetPasscode();
        setPasscode(null);
        setTyped('');
        setTrips([]);
      }}
    />
  );
}

/** Name the trip, set the dates, get a link to share. */
function NewTrip({
  passcode,
  trips,
  onDeleted,
  onLock,
}: {
  passcode: string;
  trips: MyTrip[];
  onDeleted: (hostToken: string) => void;
  onLock: () => void;
}) {
  const [title, setTitle] = useState('');
  const [hostName, setHostName] = useState('');
  const [hostEmail, setHostEmail] = useState('');
  const [headline, setHeadline] = useState("SHE'S BACK.");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(() => addDays(today(), 10));
  const [blocks, setBlocks] = useState<BusyBlock[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.createTrip({
        title,
        hostName,
        headline,
        startDate,
        endDate,
        busyBlocks: blocks,
        hostEmail: hostEmail.trim() || null,
      }, passcode);
      rememberHostTrip(result.hostToken, title);
      navigate(`/t/${result.hostToken}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something went wrong');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">Trip creation</div>
      </div>
      <TripsYouHost trips={trips} passcode={passcode} onDeleted={onDeleted} />
      <div className="divider" />

      <h1 className="h1">new trip</h1>
      <p className="sub">what are we calling this one?</p>

      <form onSubmit={submit}>
        {error ? <Alert>{error}</Alert> : null}

        <input
          className="field"
          placeholder="Climate Week hackathon"
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="trip name"
          required
        />

        <label className="tag" htmlFor="host-name">
          your name
        </label>
        <input
          id="host-name"
          className="field"
          placeholder="what your friends call you"
          value={hostName}
          maxLength={60}
          onChange={(e) => setHostName(e.target.value)}
          autoComplete="name"
          required
        />

        <label className="tag" htmlFor="host-email">
          your email (optional)
        </label>
        <input
          id="host-email"
          className="field"
          type="email"
          placeholder="for updates and nudges — never shown to guests"
          value={hostEmail}
          maxLength={200}
          onChange={(e) => setHostEmail(e.target.value)}
          autoComplete="email"
        />

        <label className="tag" htmlFor="headline">
          landing headline
        </label>
        <input
          id="headline"
          className="field"
          value={headline}
          maxLength={60}
          onChange={(e) => setHeadline(e.target.value)}
          required
        />

        <div className="tag">dates</div>
        <div className="row">
          <input
            className="field"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="first day"
            required
          />
          <input
            className="field"
            type="date"
            value={endDate}
            min={startDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="last day"
            required
          />
        </div>

        <div className="tag">already busy</div>
        {blocks.length === 0 ? null : (
          <div className="chosen-days">
            {blocks.map((block, i) => (
              <button
                type="button"
                key={`${block.label}${i}`}
                className="pill line-yellow on"
                style={{ margin: 0 }}
                title="remove this block"
                onClick={() => setBlocks(blocks.filter((_, j) => j !== i))}
              >
                {block.label} · {describeBlock(block)} ✕
              </button>
            ))}
          </div>
        )}
        {adding ? (
          <BusyBlockForm
            tripStart={startDate}
            tripEnd={endDate}
            submitLabel="add it"
            onAdd={(block) => {
              setBlocks([...blocks, block]);
              setAdding(false);
            }}
          />
        ) : (
          <button type="button" className="pill" onClick={() => setAdding(true)}>
            + add block
          </button>
        )}
        <div className="tag" style={{ marginTop: 12 }}>
          you can add or change these later in trip settings
        </div>

        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'creating…' : 'create trip & get my link →'}
        </button>
      </form>

      <div className="divider" />
      <button type="button" className="pill" onClick={onLock}>
        lock this device
      </button>
    </Screen>
  );
}
