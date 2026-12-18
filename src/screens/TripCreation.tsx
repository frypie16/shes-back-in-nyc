import { useState } from 'react';
import type { BusyBlock } from '../../shared/types';
import { addDays } from '../../shared/dates';
import { api } from '../lib/api';
import { recallHostTrips, rememberHostTrip } from '../lib/memory';
import { linkProps, navigate } from '../lib/router';
import { Alert, Screen } from '../components/Screen';
import { BusyBlockForm, describeBlock } from '../components/BusyBlockForm';

const today = () => new Date().toISOString().slice(0, 10);

/** The host's first screen: name the trip, set the dates, get a link to share. */
export function TripCreation() {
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

  const existing = recallHostTrips();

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
      });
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

      {existing.length ? (
        <>
          <div className="divider" />
          <div className="tag">trips you host</div>
          {existing.map((trip) => (
            <div className="slat" key={trip.hostToken}>
              <a {...linkProps(`/t/${trip.hostToken}`)}>{trip.title || 'your trip'} →</a>
            </div>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
