import { useState } from 'react';
import type { MyTrip } from '../../shared/types';
import { rangeLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { forgetHostTrip } from '../lib/memory';
import { linkProps } from '../lib/router';
import { Alert } from './Screen';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Every trip, upcoming first and then past, each one a link into its host
 * dashboard. Deleting asks twice, because it takes the guests and their plans
 * with it and there is no undo.
 */
export function TripsYouHost({
  trips,
  passcode,
  onDeleted,
}: {
  trips: MyTrip[];
  passcode: string;
  onDeleted: (hostToken: string) => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(hostToken: string) {
    setDeleting(hostToken);
    setError(null);
    try {
      await api.deleteTrip(hostToken, passcode);
      forgetHostTrip(hostToken);
      onDeleted(hostToken);
      setConfirming(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something went wrong');
    } finally {
      setDeleting(null);
    }
  }

  const now = today();
  const upcoming = trips.filter((t) => t.endDate >= now);
  const past = trips.filter((t) => t.endDate < now);

  const row = (trip: MyTrip) => (
    <div className="slat" key={trip.hostToken}>
      <a {...linkProps(`/t/${trip.hostToken}`)}>
        {trip.title || 'your trip'} · {rangeLabel(trip.startDate, trip.endDate)} →
      </a>
      {confirming === trip.hostToken ? (
        <div className="row" style={{ marginTop: 6 }}>
          <button
            type="button"
            className="pill"
            disabled={deleting === trip.hostToken}
            onClick={() => void remove(trip.hostToken)}
          >
            {deleting === trip.hostToken ? 'deleting…' : 'yes, delete it and all its plans'}
          </button>
          <button type="button" className="pill" onClick={() => setConfirming(null)}>
            keep it
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="pill"
          style={{ marginTop: 6 }}
          onClick={() => setConfirming(trip.hostToken)}
          aria-label={`delete ${trip.title || 'this trip'}`}
        >
          delete
        </button>
      )}
    </div>
  );

  return (
    <section aria-label="trips you host">
      <div className="tag">trips you host</div>
      {error ? <Alert>{error}</Alert> : null}
      {trips.length === 0 ? (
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
    </section>
  );
}
