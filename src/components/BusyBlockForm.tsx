import { useState } from 'react';
import type { BusyBlock } from '../../shared/types';
import { rangeLabel, windowLabel } from '../../shared/dates';

const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WORK_WEEK = [1, 2, 3, 4, 5];

/** "9:30am–5:30pm, weekdays" */
export function describeBlock(block: BusyBlock): string {
  const when =
    block.startTime && block.endTime ? windowLabel(block.startTime, block.endTime) : 'all day';
  let days: string;
  if (block.weekdays.length === 0) {
    days = rangeLabel(block.startDate, block.endDate);
  } else if (
    block.weekdays.length === WORK_WEEK.length &&
    WORK_WEEK.every((d) => block.weekdays.includes(d))
  ) {
    days = 'weekdays';
  } else {
    days = block.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ');
  }
  return `${when}, ${days}`;
}

/**
 * One busy block: what it is, over which dates, at which times, on which
 * weekdays. The times and the weekday repeat are what let "work, 9:30 to
 * 5:30, weekdays" be a single block instead of a fortnight written off.
 *
 * Shared by trip creation and trip settings so both behave identically.
 */
export function BusyBlockForm({
  tripStart,
  tripEnd,
  onAdd,
  submitLabel = 'add this block',
}: {
  tripStart: string;
  tripEnd: string;
  onAdd: (block: BusyBlock) => void | Promise<void>;
  submitLabel?: string;
}) {
  const blank = {
    label: '',
    startDate: tripStart,
    endDate: tripEnd,
    allDay: false,
    startTime: '09:30',
    endTime: '17:30',
    weekdays: [] as number[],
  };
  const [form, setForm] = useState(blank);
  const [error, setError] = useState<string | null>(null);

  const toggleDay = (day: number) =>
    setForm({
      ...form,
      weekdays: form.weekdays.includes(day)
        ? form.weekdays.filter((d) => d !== day)
        : [...form.weekdays, day].sort(),
    });

  async function submit() {
    const label = form.label.trim();
    if (!label) return;
    if (form.endDate < form.startDate) {
      setError('that block ends before it starts');
      return;
    }
    if (!form.allDay && form.endTime <= form.startTime) {
      setError('the end time is before the start time');
      return;
    }
    setError(null);
    await onAdd({
      label,
      startDate: form.startDate,
      endDate: form.endDate,
      startTime: form.allDay ? null : form.startTime,
      endTime: form.allDay ? null : form.endTime,
      weekdays: form.weekdays,
    });
    setForm(blank);
  }

  return (
    <div className="mini-day">
      {error ? (
        <div className="alert" role="alert">
          {error}
        </div>
      ) : null}

      <input
        className="field"
        placeholder="what is it? e.g. Work"
        aria-label="what is it"
        value={form.label}
        maxLength={40}
        onChange={(e) => setForm({ ...form, label: e.target.value })}
      />

      <div className="row">
        <input
          className="field"
          type="date"
          aria-label="block starts"
          value={form.startDate}
          onChange={(e) => setForm({ ...form, startDate: e.target.value })}
        />
        <input
          className="field"
          type="date"
          aria-label="block ends"
          value={form.endDate}
          onChange={(e) => setForm({ ...form, endDate: e.target.value })}
        />
      </div>

      <div className="pills">
        <button
          type="button"
          className={`pill${form.allDay ? ' on' : ''}`}
          aria-pressed={form.allDay}
          onClick={() => setForm({ ...form, allDay: !form.allDay })}
        >
          all day
        </button>
      </div>

      {form.allDay ? null : (
        <div className="row">
          <input
            className="field"
            type="time"
            aria-label="busy from"
            value={form.startTime}
            onChange={(e) => setForm({ ...form, startTime: e.target.value })}
          />
          <input
            className="field"
            type="time"
            aria-label="busy until"
            value={form.endTime}
            onChange={(e) => setForm({ ...form, endTime: e.target.value })}
          />
        </div>
      )}

      <div className="tag">repeat on (leave empty for every day in the range)</div>
      <div className="pills">
        {WEEKDAY_LABELS.map((label, day) => (
          <button
            type="button"
            key={day}
            className={`pill${form.weekdays.includes(day) ? ' on' : ''}`}
            aria-label={WEEKDAY_NAMES[day]}
            aria-pressed={form.weekdays.includes(day)}
            onClick={() => toggleDay(day)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="pill"
          onClick={() => setForm({ ...form, weekdays: [...WORK_WEEK] })}
        >
          weekdays
        </button>
      </div>

      <button
        type="button"
        className="btn ghost"
        disabled={!form.label.trim()}
        onClick={() => void submit()}
      >
        {submitLabel}
      </button>
    </div>
  );
}
