import { useState } from 'react';
import type { EventVisibility, HostEventRow, HostPayload } from '../../shared/types';
import { dayHeading } from '../../shared/dates';
import { api } from '../lib/api';
import { byDay, eventTimeLabel } from '../lib/events';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Notice, Screen } from '../components/Screen';

const VISIBILITY: { value: EventVisibility; label: string; hint: string }[] = [
  { value: 'shown', label: 'show', hint: 'guests see it and can tag along' },
  { value: 'busy', label: 'busy only', hint: 'taken time, no title' },
  { value: 'hidden', label: 'hide', hint: 'ignored' },
];

/** "3 minutes ago", "yesterday" — when the calendar was last read. */
function ago(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/**
 * The host's own calendar, read into the trip. Connect a published link once
 * and it re-reads every hour; then choose, per event, whether guests see it,
 * see it only as busy time, or not at all.
 */
export function HostEvents({ hostToken }: { hostToken: string }) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);
  const [link, setLink] = useState('');
  const [working, setWorking] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [replacing, setReplacing] = useState(false);
  // A problem caught before any request is made, such as a file too big.
  const [localError, setLocalError] = useState<string | null>(null);

  if (host.loading) return <Loading what="loading your calendar" />;
  if (!host.data) {
    return <Dead title="this host link doesn't work" body={host.error ?? 'check the link.'} />;
  }

  const { trip, hostCalendar: cal } = host.data;
  const connected = cal.source !== null;

  /** Run one change; true when it worked, so a form only clears on success. */
  async function act(label: string, action: () => Promise<HostPayload>): Promise<boolean> {
    setWorking(label);
    setLocalError(null);
    host.clearError();
    try {
      host.set(await action());
      return true;
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'something went wrong');
      return false;
    } finally {
      setWorking(null);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5_000_000) {
      host.clearError();
      setLocalError('that file is over 5MB — export just the one calendar instead');
      return;
    }
    const text = await file.text();
    if (await act('file', () => api.importCalendarFile(hostToken, text))) setReplacing(false);
  }

  const counts = {
    shown: cal.events.filter((e) => e.visibility === 'shown').length,
    busy: cal.events.filter((e) => e.visibility === 'busy').length,
    hidden: cal.events.filter((e) => e.visibility === 'hidden').length,
  };

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">Your calendar</div>
      </div>

      <a className="link-note" {...linkProps(`/t/${hostToken}`)}>
        ↩ back to Host dashboard
      </a>

      <h1 className="h1">your own plans</h1>
      <p className="sub">
        Bring in what's already in your calendar for {dayHeading(trip.startDate)} to{' '}
        {dayHeading(trip.endDate)}, so people can tag along to things you're doing anyway.
      </p>

      {localError || host.error ? <Alert>{localError ?? host.error}</Alert> : null}

      {/* --- connection --- */}
      {connected && !replacing ? (
        <div className="share">
          <div className="tag" style={{ marginBottom: 6 }}>
            {cal.source === 'url' ? 'synced from your calendar link' : 'imported from a file'}
          </div>
          <div className="sub" style={{ marginBottom: 10 }}>
            {cal.events.length} {cal.events.length === 1 ? 'event' : 'events'} in the trip ·{' '}
            {cal.syncedAt ? `read ${ago(cal.syncedAt)}` : 'not read yet'}
            {cal.source === 'url' ? ' · re-reads every hour' : ' · a snapshot, re-upload to update'}
          </div>
          {cal.error ? <Alert>last sync failed: {cal.error}</Alert> : null}
          <div className="row">
            {cal.source === 'url' ? (
              <button
                type="button"
                className="btn"
                disabled={working !== null}
                onClick={() => void act('sync', () => api.syncCalendar(hostToken))}
              >
                {working === 'sync' ? 'syncing…' : 'sync now'}
              </button>
            ) : (
              <label className="btn" style={{ cursor: 'pointer' }}>
                {working === 'file' ? 'reading…' : 're-upload .ics'}
                <input
                  type="file"
                  accept=".ics,text/calendar"
                  hidden
                  onChange={(e) => void onFile(e.target.files?.[0])}
                />
              </label>
            )}
            <button
              type="button"
              className="btn ghost"
              disabled={working !== null}
              onClick={() => setReplacing(true)}
            >
              change
            </button>
          </div>
          <button
            type="button"
            className="pill"
            style={{ marginTop: 12 }}
            disabled={working !== null}
            onClick={() => void act('disconnect', () => api.setCalendarLink(hostToken, ''))}
          >
            disconnect
          </button>
        </div>
      ) : (
        <>
          <div className="tag">connect your calendar</div>
          <input
            className="field"
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            placeholder="webcal://p…-caldav.icloud.com/published/…"
            aria-label="published calendar link"
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              setLocalError(null);
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={!link.trim() || working !== null}
            onClick={async () => {
              if (await act('link', () => api.setCalendarLink(hostToken, link.trim()))) {
                setLink('');
                setReplacing(false);
              }
            }}
          >
            {working === 'link' ? 'reading your calendar…' : 'connect & sync →'}
          </button>

          <button type="button" className="link-note as-button" onClick={() => setShowHelp(!showHelp)}>
            {showHelp ? 'hide the steps' : 'where do I find this link? →'}
          </button>
          {showHelp ? <LinkHelp /> : null}

          <div className="tag" style={{ marginTop: 16 }}>
            or upload a file instead
          </div>
          <label className="btn ghost" style={{ display: 'block', cursor: 'pointer' }}>
            {working === 'file' ? 'reading…' : 'choose an .ics file'}
            <input
              type="file"
              accept=".ics,text/calendar"
              hidden
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </label>
          <div className="tag" style={{ marginTop: 8 }}>
            a one-off snapshot: Calendar on a Mac → File → Export. nothing gets published.
          </div>
          {replacing ? (
            <button type="button" className="btn ghost" onClick={() => setReplacing(false)}>
              cancel
            </button>
          ) : null}
        </>
      )}

      {/* --- per-event choices --- */}
      {connected ? (
        <>
          <div className="divider" />
          <div className="tag">what guests see</div>
          <p className="sub">
            {counts.shown} shown · {counts.busy} busy only · {counts.hidden} hidden. Busy-only
            events still block the time, with no title. A choice covers every repeat of an event,
            and stays put when the calendar re-syncs.
          </p>

          <div className="tag" style={{ marginBottom: 8 }}>
            new events start as
          </div>
          <div className="pills">
            {VISIBILITY.map((v) => (
              <button
                type="button"
                key={v.value}
                className={`pill${cal.defaultVisibility === v.value ? ' on' : ''}`}
                disabled={working !== null}
                onClick={() =>
                  void act('default', () => api.setDefaultVisibility(hostToken, v.value))
                }
              >
                {v.label}
              </button>
            ))}
          </div>
          {cal.events.some((e) => e.chosen) ? (
            <button
              type="button"
              className="link-note as-button"
              disabled={working !== null}
              onClick={() =>
                void act('reset', () =>
                  api.setDefaultVisibility(hostToken, cal.defaultVisibility, true),
                )
              }
            >
              reset every event to "{VISIBILITY.find((v) => v.value === cal.defaultVisibility)?.label}"
            </button>
          ) : null}

          {cal.events.length === 0 ? (
            <div className="empty" style={{ marginTop: 12 }}>
              nothing in your calendar between those dates.
            </div>
          ) : (
            byDay(cal.events).map(([date, events]) => (
              <div key={date} style={{ marginTop: 14 }}>
                <div className="tag">{dayHeading(date)}</div>
                {events.map((event) => (
                  <HostEventSlat
                    key={event.id}
                    event={event}
                    disabled={working !== null}
                    onPick={(visibility) =>
                      void act(`v:${event.id}`, () =>
                        api.setEventVisibility(hostToken, event.uid, visibility),
                      )
                    }
                  />
                ))}
              </div>
            ))
          )}
        </>
      ) : null}

      <button type="button" className="btn ghost" onClick={() => navigate(`/t/${hostToken}`)}>
        back to the dashboard
      </button>
    </Screen>
  );
}

function HostEventSlat({
  event,
  disabled,
  onPick,
}: {
  event: HostEventRow;
  disabled: boolean;
  onPick: (visibility: EventVisibility) => void;
}) {
  return (
    <div className={`event-card host vis-${event.visibility}`}>
      <div className="event-time">
        {eventTimeLabel(event)}
        {event.free ? ' · marked free' : ''}
      </div>
      <div className="event-title">{event.title}</div>
      {event.location ? <div className="event-where">{event.location}</div> : null}
      {event.joiners.length ? (
        <div className="event-going">tagging along: {event.joiners.join(', ')}</div>
      ) : null}
      <div className="seg" role="radiogroup" aria-label={`who sees ${event.title}`}>
        {VISIBILITY.map((v) => (
          <button
            type="button"
            key={v.value}
            role="radio"
            aria-checked={event.visibility === v.value}
            title={v.hint}
            className={event.visibility === v.value ? 'on' : ''}
            disabled={disabled}
            onClick={() => onPick(v.value)}
          >
            {v.label}
          </button>
        ))}
      </div>
      {event.visibility !== 'shown' && event.joiners.length ? (
        <Notice>
          still on {event.joiners.join(', ')}'s plan — hiding it doesn't drop them. open their
          plan from the dashboard to change that.
        </Notice>
      ) : null}
    </div>
  );
}

/** Where the published link lives, for Apple Calendar first, since that's the ask. */
function LinkHelp() {
  return (
    <div className="mini-day help">
      <p>
        <strong>Tip first:</strong> make a calendar just for the trip (say, "NYC") and share
        only that one. Anyone with a published link can read it, and this way your whole diary
        stays private. Your other calendars can still mark you busy if you also add them, or
        add busy blocks in trip settings.
      </p>
      <p>
        <strong>iPhone:</strong> Calendar → Calendars → tap ⓘ next to the calendar → turn on{' '}
        <em>Public Calendar</em> → <em>Share Link…</em> → Copy, and paste it here.
      </p>
      <p>
        <strong>Mac:</strong> Calendar → right-click the calendar in the sidebar → Share
        Calendar… → tick <em>Public Calendar</em> → copy the webcal:// link.
      </p>
      <p>
        <strong>Google Calendar:</strong> Settings → your calendar → Integrate calendar →
        "Secret address in iCal format".
      </p>
      <p style={{ marginBottom: 0 }}>
        The link only ever lives on your host link. Guests see the event titles and times you
        leave showing, never the link, notes or attendees.
      </p>
    </div>
  );
}
