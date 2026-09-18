import { useState } from 'react';
import type { Fidelity } from '../../shared/types';
import { slotLabel, timeLabel } from '../../shared/dates';
import { api } from '../lib/api';
import { navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';
import { FidelityTabs } from '../components/FidelityTabs';

const TIMES = ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00'];

/** Guest step 2: when's good, how precise, and what the plan might be. */
export function Availability({ guestToken }: { guestToken: string }) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);
  const [draft, setDraft] = useState<{
    fidelity: Fidelity;
    slotDate: string;
    slotTime: string;
    planNote: string;
    plusOne: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (guest.loading) return <Loading what="loading your plan" />;
  if (!guest.data) {
    return <Dead title="this link doesn't work" body={guest.error ?? 'ask for a fresh one.'} />;
  }

  const { trip, thread, busyDays } = guest.data;
  const form =
    draft ??
    {
      fidelity: thread.fidelity,
      slotDate: thread.slotDate ?? busyDays[0]?.date ?? trip.startDate,
      slotTime: thread.slotTime ?? '19:00',
      planNote: thread.planNote ?? '',
      plusOne: thread.plusOne ?? '',
    };
  const update = (patch: Partial<typeof form>) => setDraft({ ...form, ...patch });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.saveAvailability(guestToken, {
        fidelity: form.fidelity,
        slotDate: form.fidelity >= 1 ? form.slotDate : null,
        slotTime: form.fidelity === 2 ? form.slotTime : null,
        planNote: form.planNote.trim() || null,
        plusOne: form.plusOne.trim() || null,
      });
      // Walking into a contested slot goes straight to the bidding war.
      navigate(result.contest ? `/g/${guestToken}/contested` : `/g/${guestToken}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something went wrong');
      setBusy(false);
    }
  }

  return (
    <Screen trip={trip}>
      <div className="scr-label">
        <div className="scr-num">2</div>
        <div className="scr-name">Availability</div>
      </div>
      <h1 className="h1">when's good?</h1>

      <form onSubmit={submit}>
        {error ? <Alert>{error}</Alert> : null}

        <FidelityTabs value={form.fidelity} onChange={(fidelity) => update({ fidelity })} />

        <div className="tag">slot</div>
        {form.fidelity === 0 ? (
          <div className="empty">
            no day yet — {trip.hostName} will slot you in somewhere that week.
          </div>
        ) : (
          <>
            <span className="pill line-orange on" style={{ cursor: 'default' }}>
              {slotLabel(form.slotDate, form.fidelity === 2 ? form.slotTime : null)}
            </span>
            <div className="row" style={{ marginTop: 8 }}>
              <select
                className="field"
                aria-label="which day"
                value={form.slotDate}
                onChange={(e) => update({ slotDate: e.target.value })}
              >
                {busyDays.map((day) => (
                  <option key={day.date} value={day.date}>
                    {day.weekday} {day.dayOfMonth}
                    {day.busy ? ' · busy' : ''}
                  </option>
                ))}
              </select>
              {form.fidelity === 2 ? (
                <select
                  className="field"
                  aria-label="what time"
                  value={form.slotTime}
                  onChange={(e) => update({ slotTime: e.target.value })}
                >
                  {TIMES.map((time) => (
                    <option key={time} value={time}>
                      {timeLabel(time)}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          </>
        )}

        <label className="tag" htmlFor="plan-note">
          the plan
        </label>
        <textarea
          id="plan-note"
          className="field"
          placeholder="photo walk? museum? that ramen spot?"
          value={form.planNote}
          maxLength={140}
          onChange={(e) => update({ planNote: e.target.value })}
        />

        <label className="tag" htmlFor="plus-one">
          add a friend to the plan
        </label>
        <input
          id="plus-one"
          className="field"
          placeholder="(optional) a name"
          value={form.plusOne}
          maxLength={60}
          onChange={(e) => update({ plusOne: e.target.value })}
        />

        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'sending…' : 'send it →'}
        </button>
      </form>
    </Screen>
  );
}
