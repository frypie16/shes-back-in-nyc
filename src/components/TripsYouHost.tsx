import { useEffect, useState } from 'react';
import type { MyTrip } from '../../shared/types';
import { rangeLabel } from '../../shared/dates';
import { api, ApiFailure } from '../lib/api';
import {
  forgetPasscode,
  recallHostTrips,
  recallPasscode,
  rememberHostTrip,
  rememberPasscode,
} from '../lib/memory';
import { linkProps } from '../lib/router';
import { Alert } from './Screen';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Every trip the host has made, on the home page. Trips this browser created
 * or opened show straight away; entering the host passcode once fetches every
 * trip from the server, so the list is complete on any device and any domain.
 */
export function TripsYouHost() {
  const local = recallHostTrips();
  const [server, setServer] = useState<MyTrip[] | null>(null);
  const [passcode, setPasscode] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [askingForPasscode, setAskingForPasscode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(code: string, fromForm: boolean) {
    setUnlocking(true);
    setError(null);
    try {
      const result = await api.myTrips(code);
      rememberPasscode(code);
      for (const trip of result.trips) rememberHostTrip(trip.hostToken, trip.title);
      setServer(result.trips);
      setAskingForPasscode(false);
    } catch (err) {
      if (err instanceof ApiFailure && err.status === 401) forgetPasscode();
      // A stale saved passcode fails quietly; a typed one says why.
      if (fromForm || !(err instanceof ApiFailure && err.status === 401)) {
        setError(err instanceof Error ? err.message : 'something went wrong');
      }
    } finally {
      setUnlocking(false);
    }
  }

  useEffect(() => {
    const saved = recallPasscode();
    if (saved) void load(saved, false);
  }, []);

  // Server rows carry dates; local-only rows (an older database, a trip made
  // before the passcode existed) are kept so nothing ever disappears.
  const known = new Set((server ?? []).map((t) => t.hostToken));
  const rows: { hostToken: string; title: string; startDate?: string; endDate?: string }[] = [
    ...(server ?? []),
    ...local.filter((t) => !known.has(t.hostToken)),
  ];
  const now = today();
  const upcoming = rows.filter((t) => !t.endDate || t.endDate >= now);
  const past = rows.filter((t) => t.endDate && t.endDate < now);

  const row = (trip: (typeof rows)[number]) => (
    <div className="slat" key={trip.hostToken}>
      <a {...linkProps(`/t/${trip.hostToken}`)}>
        {trip.title || 'your trip'}
        {trip.startDate && trip.endDate ? ` · ${rangeLabel(trip.startDate, trip.endDate)}` : ''}{' '}
        →
      </a>
    </div>
  );

  return (
    <section aria-label="trips you host">
      <div className="tag">trips you host</div>
      {error ? <Alert>{error}</Alert> : null}

      {rows.length === 0 && server === null && !unlocking ? (
        <p className="sub" style={{ marginTop: 4 }}>
          none on this device yet.
        </p>
      ) : null}
      {server !== null && rows.length === 0 ? (
        <p className="sub" style={{ marginTop: 4 }}>
          no trips yet — make your first one below.
        </p>
      ) : null}

      {upcoming.map(row)}
      {past.length ? (
        <>
          <div className="tag" style={{ marginTop: 12 }}>
            past trips
          </div>
          {past.map(row)}
        </>
      ) : null}

      {unlocking && server === null ? <p className="sub">finding your trips…</p> : null}

      {server === null && !unlocking ? (
        askingForPasscode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (passcode.trim()) void load(passcode.trim(), true);
            }}
          >
            <input
              className="field"
              type="password"
              placeholder="host passcode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              aria-label="host passcode"
              autoComplete="current-password"
              autoFocus
            />
            <button type="submit" className="pill">
              show all my trips
            </button>
          </form>
        ) : (
          <button type="button" className="pill" onClick={() => setAskingForPasscode(true)}>
            show all my trips
          </button>
        )
      ) : null}
    </section>
  );
}
