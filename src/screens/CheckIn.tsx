import { EXPIRY_HOURS_BEFORE_SLOT, slotLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';
import { Ring } from '../components/Ring';

/**
 * The 72h check-in. A soft-hold that nobody has locked in gets one prompt
 * before the hourly job releases it, 24h before the slot.
 */
export function CheckIn({ guestToken }: { guestToken: string }) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);

  if (guest.loading) return <Loading what="checking your hold" />;
  if (!guest.data) {
    return <Dead title="this link doesn't work" body={guest.error ?? 'ask for a fresh one.'} />;
  }

  const { trip, thread } = guest.data;
  if (!thread.slotDate || thread.state !== 'soft_held') {
    return (
      <Screen trip={trip}>
        <h1 className="h1">nothing to check in on</h1>
        <p className="sub">this slot isn't being held right now.</p>
        <button type="button" className="btn" onClick={() => navigate(`/g/${guestToken}`)}>
          back to your plan →
        </button>
      </Screen>
    );
  }

  const where = slotLabel(thread.slotDate, thread.slotTime);
  const hoursLeft = Math.max(0, (thread.hoursUntilSlot ?? 0) - EXPIRY_HOURS_BEFORE_SLOT);

  return (
    <Screen trip={trip}>
      <div className="scr-label">
        <span className="badge-aux">{`${72}h nudge`}</span>
        <div className="scr-name">Check-in</div>
      </div>

      <Ring hoursLeft={hoursLeft} />

      <h1 className="h1" style={{ textAlign: 'center' }}>
        still on for {where}?
      </h1>
      <p className="sub" style={{ textAlign: 'center' }}>
        it's been soft-held for a while — confirm before it auto-releases
      </p>

      {guest.error ? <Alert>{guest.error}</Alert> : null}

      <button
        type="button"
        className="btn"
        onClick={async () => {
          await guest.run(() => api.confirm(guestToken));
          navigate(`/g/${guestToken}`);
        }}
      >
        yes, still in →
      </button>
      <button
        type="button"
        className="btn ghost"
        onClick={async () => {
          await guest.run(() => api.release(guestToken));
          navigate(`/g/${guestToken}/availability`);
        }}
      >
        actually, let it go
      </button>
    </Screen>
  );
}
