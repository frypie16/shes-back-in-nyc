import { SOFT_HOLD_NUDGE_HOURS } from '../../shared/dates';

/**
 * The countdown on the check-in nudge. The filled arc is how much of the
 * soft-hold window is left before the slot auto-releases.
 */
export function Ring({ hoursLeft }: { hoursLeft: number }) {
  const pct = Math.max(4, Math.min(100, (hoursLeft / SOFT_HOLD_NUDGE_HOURS) * 100));
  const label = hoursLeft >= 48 ? `${Math.round(hoursLeft / 24)}d left` : `${hoursLeft}h left`;
  return (
    <div
      className="ring"
      style={{ ['--ring-pct' as string]: `${pct}%` }}
      role="img"
      aria-label={`${label} to confirm`}
    >
      <span>{label}</span>
    </div>
  );
}
