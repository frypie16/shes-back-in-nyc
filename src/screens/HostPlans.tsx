import { useState } from 'react';
import type { HostEventView } from '../../shared/types';
import { dayHeading } from '../../shared/dates';
import { api } from '../lib/api';
import { byDay, eventTimeLabel } from '../lib/events';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';

/**
 * What the host already has planned, from their own calendars, so a guest can
 * tag along. Only events the host left visible show up; busy-only ones are
 * just taken time on the busy strip.
 *
 * Tag-alongs sit beside the guest's own plan, not instead of it: a guest can
 * join as many as they like, and the host says yes to each. Any number of
 * people can join the same event, so nobody ends up in a bidding war.
 */
export function HostPlans({ guestToken }: { guestToken: string }) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);
  const [pending, setPending] = useState<string | null>(null);

  if (guest.loading) return <Loading what="loading the plans" />;
  if (!guest.data) {
    return <Dead title="this link doesn't work" body={guest.error ?? 'ask for a fresh one.'} />;
  }

  const { trip, hostEvents } = guest.data;
  const host = trip.hostName;
  const joinedCount = hostEvents.filter((e) => e.joinedByMe).length;

  async function toggle(event: HostEventView) {
    setPending(event.id);
    await guest.run(() =>
      event.joinedByMe
        ? api.leaveEvent(guestToken, event.id)
        : api.joinEvent(guestToken, event.id),
    );
    setPending(null);
  }

  return (
    <Screen trip={trip}>
      <div className="scr-label">
        <div className="scr-num">2</div>
        <div className="scr-name">Tag along</div>
      </div>
      <h1 className="h1">what {host}'s up to</h1>
      <p className="sub">
        things already in {host}'s calendar. join as many as you like — they sit alongside your
        own plan, and {host} says yes to each.
      </p>

      {guest.error ? <Alert>{guest.error}</Alert> : null}

      {hostEvents.length === 0 ? (
        <div className="empty">
          nothing on {host}'s calendar to join right now. pick your own time instead.
        </div>
      ) : (
        byDay(hostEvents).map(([date, events]) => (
          <div key={date}>
            <div className="tag">{dayHeading(date)}</div>
            {events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                host={host}
                busy={pending !== null}
                working={pending === event.id}
                onToggle={() => void toggle(event)}
              />
            ))}
          </div>
        ))
      )}

      <button type="button" className="btn" onClick={() => navigate(`/g/${guestToken}`)}>
        {joinedCount ? `done — see your plans →` : 'back to your plan'}
      </button>
      <a className="link-note" {...linkProps(`/g/${guestToken}/availability`)}>
        or pick your own time
      </a>
    </Screen>
  );
}

function EventCard({
  event,
  host,
  busy,
  working,
  onToggle,
}: {
  event: HostEventView;
  host: string;
  busy: boolean;
  working: boolean;
  onToggle: () => void;
}) {
  const others = event.othersJoined;
  return (
    <div className={`event-card${event.joinedByMe ? ' joined' : ''}`}>
      <div className="event-time">{eventTimeLabel(event)}</div>
      <div className="event-title">{event.title}</div>
      {event.location ? <div className="event-where">{event.location}</div> : null}
      {others > 0 ? (
        <div className="event-going">
          {others === 1 ? '1 other person is' : `${others} others are`} tagging along
        </div>
      ) : null}

      {event.joinedByMe ? (
        <div className="event-actions">
          <span className="pill line-blue on" style={{ cursor: 'default', margin: 0 }}>
            {event.confirmedForMe ? `${host}'s in ✓` : `you're in · waiting on ${host}`}
          </span>
          <button type="button" className="pill" style={{ margin: 0 }} disabled={busy} onClick={onToggle}>
            {working ? 'dropping…' : 'drop out'}
          </button>
        </div>
      ) : (
        <button type="button" className="btn ghost event-join" disabled={busy} onClick={onToggle}>
          {working ? 'joining…' : "i'm in →"}
        </button>
      )}
    </div>
  );
}
