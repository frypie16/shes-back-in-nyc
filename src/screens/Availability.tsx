import { useState } from 'react';
import type { BusyDay, Fidelity } from '../../shared/types';
import {
  PLAN_HOURS,
  slotLabel,
  spansOverlap,
  timeLabel,
  toMinutes,
  windowLabel,
} from '../../shared/dates';
import { api } from '../lib/api';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Notice, Screen } from '../components/Screen';
import { FidelityTabs } from '../components/FidelityTabs';

const TIMES = ['09:00', '10:00', '11:00', '12:00', '13:00', '17:00', '18:00', '19:00', '20:00', '21:00'];

const LEVEL_SUFFIX: Record<BusyDay['level'], string> = {
  free: '',
  some: ' · slightly busier',
  busy: ' · mostly booked',
};

interface Draft {
  fidelity: Fidelity;
  slotDate: string;
  slotTime: string;
  candidateDates: string[];
  planNote: string;
  plusOne: string;
}

/** Guest step 2: when's good, how precise, and what the plan might be. */
export function Availability({ guestToken }: { guestToken: string }) {
  const guest = useResource(() => api.getGuest(guestToken), `guest:${guestToken}`);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [adding, setAdding] = useState(false);
  const [dayToAdd, setDayToAdd] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (guest.loading) return <Loading what="loading your plan" />;
  if (!guest.data) {
    return <Dead title="this link doesn't work" body={guest.error ?? 'ask for a fresh one.'} />;
  }

  const { trip, thread, busyDays, hostEvents } = guest.data;

  // When the host has settled on a day and is waiting for a time, start on
  // the exact-time tab with that day already filled in.
  const awaitingTime = thread.state === 'needs_time' && !!thread.slotDate;
  const form: Draft =
    draft ??
    {
      fidelity: awaitingTime ? 2 : thread.fidelity,
      slotDate: thread.slotDate ?? thread.candidateDates[0] ?? busyDays[0]?.date ?? trip.startDate,
      slotTime: thread.slotTime ?? '19:00',
      candidateDates: thread.candidateDates.length
        ? thread.candidateDates
        : thread.slotDate
          ? [thread.slotDate]
          : [],
      planNote: thread.planNote ?? '',
      plusOne: thread.plusOne ?? '',
    };
  const update = (patch: Partial<Draft>) => setDraft({ ...form, ...patch });

  const dayOf = (date: string) => busyDays.find((d) => d.date === date);
  const optionLabel = (day: BusyDay) =>
    `${day.weekday} ${day.dayOfMonth}${LEVEL_SUFFIX[day.level]}`;

  // Does the chosen time run into something already in the host's diary?
  const chosenDay = dayOf(form.slotDate);
  const clash =
    form.fidelity === 2 && chosenDay
      ? chosenDay.windows.find((w) =>
          spansOverlap(
            [toMinutes(form.slotTime), toMinutes(form.slotTime) + PLAN_HOURS * 60],
            [toMinutes(w.start), toMinutes(w.end)],
          ),
        )
      : undefined;

  const unchosen = busyDays.filter((d) => !form.candidateDates.includes(d.date));

  function addDay() {
    const date = dayToAdd || unchosen[0]?.date;
    if (!date) return;
    update({ candidateDates: [...form.candidateDates, date].sort() });
    setAdding(false);
    setDayToAdd('');
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.saveAvailability(guestToken, {
        fidelity: form.fidelity,
        slotDate: form.fidelity === 2 ? form.slotDate : null,
        slotTime: form.fidelity === 2 ? form.slotTime : null,
        candidateDates: form.fidelity === 1 ? form.candidateDates : [],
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

      {hostEvents.length > 0 ? (
        <a className="tagalong-link" {...linkProps(`/g/${guestToken}/plans`)}>
          <span>
            <strong>or tag along</strong>
            <br />
            {hostEvents.length} {hostEvents.length === 1 ? 'thing' : 'things'} {trip.hostName}{' '}
            already has planned
          </span>
          <span aria-hidden="true">→</span>
        </a>
      ) : null}

      {awaitingTime && thread.slotDate ? (
        <Notice>
          {trip.hostName} went with {slotLabel(thread.slotDate, null)} — add a time to hold it.
        </Notice>
      ) : null}

      <form onSubmit={submit}>
        {error ? <Alert>{error}</Alert> : null}

        <FidelityTabs value={form.fidelity} onChange={(fidelity) => update({ fidelity })} />

        <div className="tag">slot</div>

        {form.fidelity === 0 ? (
          <div className="empty">
            no day yet — say you're around and come back to pick a day and time once your own
            schedule firms up.
          </div>
        ) : null}

        {form.fidelity === 1 ? (
          <>
            {form.candidateDates.length === 0 ? (
              <div className="empty">no days yet — add every one that would work.</div>
            ) : (
              <div className="chosen-days">
                {form.candidateDates.map((date) => {
                  const day = dayOf(date);
                  return (
                    <button
                      type="button"
                      key={date}
                      className="pill line-yellow on"
                      style={{ margin: 0 }}
                      title="remove this day"
                      onClick={() =>
                        update({ candidateDates: form.candidateDates.filter((d) => d !== date) })
                      }
                    >
                      {day ? `${day.weekday} ${day.dayOfMonth}` : slotLabel(date, null)} ✕
                    </button>
                  );
                })}
              </div>
            )}

            {/* The day list stays shut until you ask for it. */}
            {adding ? (
              <div className="row">
                <select
                  className="field"
                  aria-label="which day to add"
                  value={dayToAdd || unchosen[0]?.date || ''}
                  onChange={(e) => setDayToAdd(e.target.value)}
                >
                  {unchosen.map((day) => (
                    <option key={day.date} value={day.date}>
                      {optionLabel(day)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ marginTop: 0, width: 'auto', padding: '13px 16px' }}
                  onClick={addDay}
                >
                  add
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="pill"
                disabled={unchosen.length === 0}
                onClick={() => setAdding(true)}
              >
                + add a day
              </button>
            )}
          </>
        ) : null}

        {form.fidelity === 2 ? (
          <>
            <span className="pill line-orange on" style={{ cursor: 'default' }}>
              {slotLabel(form.slotDate, form.slotTime)}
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
                    {optionLabel(day)}
                  </option>
                ))}
              </select>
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
            </div>
            {clash ? (
              <Notice>
                heads up — {trip.hostName} has something {windowLabel(clash.start, clash.end)} that
                day. you can still ask.
              </Notice>
            ) : null}
          </>
        ) : null}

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

        <button
          type="submit"
          className="btn"
          disabled={busy || (form.fidelity === 1 && form.candidateDates.length === 0)}
        >
          {busy ? 'sending…' : 'send it →'}
        </button>
      </form>
    </Screen>
  );
}
