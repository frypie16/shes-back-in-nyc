import { useState } from 'react';
import { api } from '../lib/api';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';
import { BusyBlockForm, describeBlock } from '../components/BusyBlockForm';

/**
 * Everything about the trip after it exists: the dates, the things already in
 * the diary, and the way out of a pile of test guests.
 */
export function TripSettings({ hostToken }: { hostToken: string }) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);
  const [trip, setTrip] = useState<{
    title: string;
    hostName: string;
    headline: string;
    startDate: string;
    endDate: string;
    hostEmail: string;
  } | null>(null);
  const [savedTrip, setSavedTrip] = useState(false);
  const [resetText, setResetText] = useState('');
  const [showReset, setShowReset] = useState(false);

  if (host.loading) return <Loading what="loading your trip" />;
  if (!host.data) {
    return <Dead title="this host link doesn't work" body={host.error ?? 'check the link.'} />;
  }

  const data = host.data;
  const form = trip ?? {
    title: data.trip.title,
    hostName: data.trip.hostName,
    headline: data.trip.headline,
    startDate: data.trip.startDate,
    endDate: data.trip.endDate,
    hostEmail: data.hostEmail ?? '',
  };

  const guestCount = data.threads.length;

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">Trip settings</div>
      </div>

      <a className="link-note" {...linkProps(`/t/${hostToken}`)}>
        ↩ back to Host dashboard
      </a>

      {host.error ? <Alert>{host.error}</Alert> : null}

      {/* --- the trip itself --- */}
      <div className="tag">the trip</div>
      <input
        className="field"
        aria-label="trip name"
        value={form.title}
        maxLength={80}
        onChange={(e) => {
          setTrip({ ...form, title: e.target.value });
          setSavedTrip(false);
        }}
      />
      <input
        className="field"
        aria-label="your name"
        value={form.hostName}
        maxLength={60}
        onChange={(e) => {
          setTrip({ ...form, hostName: e.target.value });
          setSavedTrip(false);
        }}
      />
      <input
        className="field"
        aria-label="landing headline"
        value={form.headline}
        maxLength={60}
        onChange={(e) => {
          setTrip({ ...form, headline: e.target.value });
          setSavedTrip(false);
        }}
      />
      <input
        className="field"
        type="email"
        aria-label="your email, for updates"
        placeholder="your email, for updates and nudges"
        value={form.hostEmail}
        maxLength={200}
        onChange={(e) => {
          setTrip({ ...form, hostEmail: e.target.value });
          setSavedTrip(false);
        }}
      />
      {form.hostEmail && !data.emailReady ? (
        <p className="sub" style={{ marginTop: -4 }}>
          saved, but email isn't switched on for this app yet — see “Email” in the README.
        </p>
      ) : null}
      <div className="row">
        <input
          className="field"
          type="date"
          aria-label="first day"
          value={form.startDate}
          onChange={(e) => {
            setTrip({ ...form, startDate: e.target.value });
            setSavedTrip(false);
          }}
        />
        <input
          className="field"
          type="date"
          aria-label="last day"
          value={form.endDate}
          min={form.startDate}
          onChange={(e) => {
            setTrip({ ...form, endDate: e.target.value });
            setSavedTrip(false);
          }}
        />
      </div>
      <button
        type="button"
        className="btn"
        onClick={async () => {
          await host.run(() =>
            api.updateTrip(hostToken, { ...form, hostEmail: form.hostEmail.trim() || null }),
          );
          setSavedTrip(true);
          setTrip(null);
        }}
      >
        {savedTrip ? 'saved ✓' : 'save the trip'}
      </button>

      <div className="divider" />

      {/* --- busy blocks --- */}
      <div className="tag">already busy</div>
      <p className="sub">
        Part-day blocks are the point: work 9:30 to 5:30 on weekdays leaves your evenings free, and
        guests see the gaps rather than a day written off.
      </p>

      {data.busyBlocks.length === 0 ? (
        <div className="empty">nothing blocked out yet.</div>
      ) : (
        data.busyBlocks.map((b) => (
          <div className="slat" key={b.id ?? b.label} style={{ borderColor: 'var(--line-yellow)' }}>
            <span>
              <strong>{b.label}</strong>
              <br />
              <span style={{ color: 'var(--ink-soft)', fontSize: 13 }}>{describeBlock(b)}</span>
            </span>
            <button
              type="button"
              className="pill"
              style={{ margin: 0 }}
              aria-label={`remove ${b.label}`}
              onClick={() => {
                if (b.id) void host.run(() => api.deleteBusyBlock(hostToken, b.id as string));
              }}
            >
              ✕
            </button>
          </div>
        ))
      )}

      <BusyBlockForm
        tripStart={data.trip.startDate}
        tripEnd={data.trip.endDate}
        onAdd={(block) => host.run(() => api.addBusyBlock(hostToken, block))}
      />

      <a className="link-note" {...linkProps(`/t/${hostToken}/events`)}>
        {data.hostCalendar.sources.length
          ? `${data.hostCalendar.sources.length} ${data.hostCalendar.sources.length === 1 ? 'calendar' : 'calendars'} connected · ${data.hostCalendar.events.length} events →`
          : 'or bring these in from your own calendars →'}
      </a>

      {/* --- clearing out test data --- */}
      <div className="danger">
        <div className="tag">done testing?</div>
        <p className="sub" style={{ marginBottom: 12 }}>
          {guestCount === 0
            ? 'no guests on this trip yet.'
            : `this trip has ${guestCount} ${guestCount === 1 ? 'person' : 'people'} on it. removing them deletes their plans and bids and stops their links working. the trip, your dates and your blocks stay.`}
        </p>

        {showReset ? (
          <>
            <label className="tag" htmlFor="reset-confirm">
              type “remove everyone” to confirm
            </label>
            <input
              id="reset-confirm"
              className="field"
              value={resetText}
              placeholder="remove everyone"
              onChange={(e) => setResetText(e.target.value)}
            />
            <button
              type="button"
              className="btn danger-btn"
              disabled={resetText.trim() !== 'remove everyone'}
              onClick={async () => {
                await host.run(() => api.resetGuests(hostToken, resetText.trim()));
                setResetText('');
                setShowReset(false);
              }}
            >
              remove all {guestCount} →
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setShowReset(false);
                setResetText('');
              }}
            >
              cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn ghost"
            disabled={guestCount === 0}
            onClick={() => setShowReset(true)}
          >
            remove every guest
          </button>
        )}
        <div className="tag" style={{ marginTop: 12, marginBottom: 0 }}>
          to remove one person instead, open their plan from the dashboard
        </div>
      </div>

      <button type="button" className="btn ghost" onClick={() => navigate(`/t/${hostToken}`)}>
        back to the dashboard
      </button>
    </Screen>
  );
}
