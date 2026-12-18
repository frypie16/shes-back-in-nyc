import { useState } from 'react';
import type { HostEventView } from '../../shared/types';
import { dayHeading, slotLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { byDay, eventTimeLabel } from '../lib/events';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Notice, Screen } from '../components/Screen';

/**
 * What the host already has planned, from their own calendar, so a guest can
 * tag along instead of carving out a separate slot. Only events the host left
 * visible show up here; busy-only ones are just taken time on the busy strip.
 *
 * Tagging along replaces the guest's current plan. Any number of people can
 * join the same event, so nobody ends up in a bidding war over a dinner.
 */
export function HostPlans({ guestToken }: { guestToken: string }) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);
  const [pending, setPending] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  if (guest.loading) return <Loading what={`loading the plans`} />;
  if (!guest.data) {
    return <Dead title="this link doesn't work" body={guest.error ?? 'ask for a fresh one.'} />;
  }

  const { trip, thread, hostEvents } = guest.data;
  const host = trip.hostName;

  // A plan already in place, that tagging along would replace.
  const current =
    thread.state === 'floated' || thread.state === 'released'
      ? null
      : thread.slotDate
        ? slotLabel(thread.slotDate, thread.slotTime)
        : thread.candidateDates.length
          ? thread.candidateDates.map((d) => slotLabel(d, null)).join(' or ')
          : null;

  async function join(event: HostEventView) {
    // Swapping out a plan that is already in place takes a second tap.
    if (current && !thread.eventId && confirming !== event.id) {
      setConfirming(event.id);
      return;
    }
    setPending(event.id);
    await guest.run(() => api.joinEvent(guestToken, event.id));
    setPending(null);
    setConfirming(null);
  }

  async function leave() {
    setPending('leave');
    await guest.run(() => api.release(guestToken));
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
        things already in {host}'s calendar. join one and it becomes your plan — {host} still
        confirms.
      </p>

      {guest.error ? <Alert>{guest.error}</Alert> : null}

      {current && !thread.eventId ? (
        <Notice>you have {current} on the table. tagging along swaps it for the new plan.</Notice>
      ) : null}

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
                busy={pending !== null}
                joining={pending === event.id}
                confirming={confirming === event.id}
                onJoin={() => void join(event)}
                onLeave={() => void leave()}
              />
            ))}
          </div>
        ))
      )}

      <button type="button" className="btn" onClick={() => navigate(`/g/${guestToken}`)}>
        {thread.eventId ? 'see your plan →' : 'back to your plan'}
      </button>
      <a className="link-note" {...linkProps(`/g/${guestToken}/availability`)}>
        or pick your own time
      </a>
    </Screen>
  );
}

function EventCard({
  event,
  busy,
  joining,
  confirming,
  onJoin,
  onLeave,
}: {
  event: HostEventView;
  busy: boolean;
  joining: boolean;
  confirming: boolean;
  onJoin: () => void;
  onLeave: () => void;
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
            you're tagging along ✓
          </span>
          <button
            type="button"
            className="pill"
            style={{ margin: 0 }}
            disabled={busy}
            onClick={onLeave}
          >
            drop out
          </button>
        </div>
      ) : (
        <button type="button" className="btn ghost event-join" disabled={busy} onClick={onJoin}>
          {joining ? 'joining…' : confirming ? 'tap again to swap your plan →' : "i'm in →"}
        </button>
      )}
    </div>
  );
}
