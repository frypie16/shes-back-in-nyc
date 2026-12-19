import { EXPIRY_HOURS_BEFORE_SLOT, dayHeading, slotLabel } from '../../shared/dates';
import { eventTimeLabel } from '../lib/events';
import { api } from '../lib/api';
import { buildIcs, downloadIcs } from '../lib/ics';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Notice, Screen } from '../components/Screen';
import { Timeline } from '../components/Timeline';
import { BusyStrip } from '../components/BusyStrip';

/** Guest step 3: where the plan stands, and the two things you can do to it. */
export function YourPlan({ guestToken }: { guestToken: string }) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);

  if (guest.loading) return <Loading what="loading your plan" />;
  if (!guest.data) {
    return <Dead title="this link doesn't work" body={guest.error ?? 'ask for a fresh one.'} />;
  }

  const { trip, thread, busyDays, contest, hostEvents } = guest.data;
  const tagAlongs = hostEvents.filter((e) => e.joinedByMe);
  // A plan can be one settled slot, or several days still on the table.
  const where = thread.slotDate
    ? slotLabel(thread.slotDate, thread.slotTime)
    : thread.candidateDates.length
      ? thread.candidateDates.map((d) => slotLabel(d, null)).join(' or ')
      : null;
  const toAvailability = () => navigate(`/g/${guestToken}/availability`);

  return (
    <Screen trip={trip}>
      <div className="scr-label">
        <div className="scr-num">3</div>
        <div className="scr-name">Your plan</div>
      </div>

      {guest.error ? <Alert>{guest.error}</Alert> : null}

      {thread.releasedReason ? (
        <Alert>
          {thread.releasedReason === 'outbid'
            ? 'you lost the bidding war for that slot — pick another one and try again.'
            : 'that hold lapsed, so the slot went back in the pool. pick a new one.'}
        </Alert>
      ) : null}

      {contest ? (
        <Notice>
          <a {...linkProps(`/g/${guestToken}/contested`)}>
            someone else called this slot too — go outbid them →
          </a>
        </Notice>
      ) : null}

      {thread.needsNudge ? (
        <Notice>
          <a {...linkProps(`/g/${guestToken}/checkin`)}>
            still on for {where}? confirm before it auto-releases →
          </a>
        </Notice>
      ) : null}

      {/* A released plan has no position on the timeline, so it gets the
          same "nothing booked yet" treatment as a freshly floated one. */}
      {thread.state === 'floated' || thread.state === 'released' || !where ? (
        <>
          <h1 className="h1">no plan yet</h1>
          <p className="sub">
            {thread.planNote
              ? `you said: ${thread.planNote}`
              : `tell ${trip.hostName} when you're around and what you'd want to do.`}
          </p>
          {thread.candidateDates.length ? (
            <div className="tag">
              you offered {thread.candidateDates.map((d) => slotLabel(d, null)).join(', ')}
            </div>
          ) : where ? (
            <div className="tag">you had asked for {where}</div>
          ) : null}
          <button type="button" className="btn" onClick={toAvailability}>
            pick a day →
          </button>
        </>
      ) : (
        <>
          <h1 className="h1">your plan with {trip.hostName}</h1>
          <p className="sub">
            {where}
            {thread.planNote ? ` · ${thread.planNote}` : ''}
          </p>


          <Timeline state={thread.state} />

          {thread.state === 'confirmed' ? (
            <div className="tag" style={{ marginTop: 12 }}>
              locked in by both of you · see you then
            </div>
          ) : thread.state === 'needs_time' ? (
            <div className="tag" style={{ marginTop: 12 }}>
              the day is settled — it needs a time before either of you can lock it in
            </div>
          ) : (
            <div className="tag" style={{ marginTop: 12 }}>
              confirms once you both lock it in, or expires {EXPIRY_HOURS_BEFORE_SLOT}h before
            </div>
          )}

          {/* Nothing can be confirmed without a time, so when the day is
              settled the only move is to add one. */}
          {thread.state === 'needs_time' ? (
            <button type="button" className="btn" onClick={toAvailability}>
              add a time →
            </button>
          ) : thread.state === 'confirmed' ? (
            <button
              type="button"
              className="btn"
              onClick={() =>
                downloadIcs(
                  'my-plan.ics',
                  buildIcs(`${trip.hostName} in NYC`, [
                    {
                      uid: thread.id,
                      date: thread.slotDate as string,
                      time: thread.slotTime,
                      summary: `${trip.hostName}${thread.planNote ? ` · ${thread.planNote}` : ''}`,
                      state: thread.state,
                    },
                  ]),
                )
              }
            >
              add to my calendar →
            </button>
          ) : thread.guestLocked ? (
            <button type="button" className="btn" disabled>
              you're in — waiting on {trip.hostName}
            </button>
          ) : thread.state === 'soft_held' ? (
            <button
              type="button"
              className="btn"
              onClick={(e) => {
                e.currentTarget.classList.add('pressed');
                void guest.run(() => api.confirm(guestToken));
              }}
            >
              i'm in, confirm →
            </button>
          ) : thread.state === 'candidate' ? (
            <button type="button" className="btn" onClick={toAvailability}>
              add a time yourself →
            </button>
          ) : (
            <button type="button" className="btn" disabled>
              waiting on {trip.hostName} to hold it
            </button>
          )}

          {thread.state === 'candidate' ? (
            <div className="tag" style={{ marginTop: 10 }}>
              or wait for {trip.hostName} to pick one of your days
            </div>
          ) : null}

          <button type="button" className="btn ghost" onClick={toAvailability}>
            actually, let me change it
          </button>
        </>
      )}

      {tagAlongs.length > 0 ? (
        <>
          <div className="divider" />
          <div className="tag">also tagging along to</div>
          {tagAlongs.map((event) => (
            <div key={event.id} className="event-card joined compact">
              <div className="event-time">
                {dayHeading(event.startDate)} · {eventTimeLabel(event)}
              </div>
              <div className="event-title">{event.title}</div>
              <div className="event-going">
                {event.confirmedForMe
                  ? `${trip.hostName}'s in ✓`
                  : `waiting on ${trip.hostName} to say yes`}
              </div>
            </div>
          ))}
        </>
      ) : null}
      {hostEvents.length > 0 ? (
        <a className="tagalong-link" {...linkProps(`/g/${guestToken}/plans`)}>
          <span>
            <strong>{tagAlongs.length ? 'tag along to more' : 'or tag along'}</strong>
            <br />
            see what {trip.hostName} already has planned
          </span>
          <span aria-hidden="true">→</span>
        </a>
      ) : null}

      <div className="divider" />

      <div className="tag">
        how packed is {trip.hostName}'s trip? (doesn't affect your slot)
      </div>
      <BusyStrip days={busyDays} focusDate={thread.slotDate} />
    </Screen>
  );
}
