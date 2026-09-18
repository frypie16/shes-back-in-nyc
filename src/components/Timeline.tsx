import type { ThreadState } from '../../shared/types';
import {
  LINE,
  PROGRESSION,
  STATE_COLOR,
  STATE_LABEL,
  STATE_TEXT,
  progressionIndex,
} from '../lib/lines';

/**
 * floated → candidate → soft-held → confirmed, with the current step called
 * out. Steps already passed get a tick, the one ahead stays an empty circle.
 */
export function Timeline({ state }: { state: ThreadState }) {
  const current = progressionIndex(state);
  return (
    <div className="timeline">
      {PROGRESSION.map((step, i) => {
        const passed = i < current;
        const active = i === current;
        const upcoming = i > current;
        return (
          <div className="tl-step" key={step}>
            {i < PROGRESSION.length - 1 ? <div className="tl-line" /> : null}
            <div
              className="tl-dot"
              style={{
                background: upcoming ? LINE.rule : STATE_COLOR[step],
                color: upcoming ? LINE.ink : STATE_TEXT[step],
              }}
              aria-hidden="true"
            >
              {passed ? '✓' : active ? '●' : '○'}
            </div>
            <div className={`tl-label${active ? ' active' : ''}`}>
              {/* At the candidate step, say which of the two it is. */}
              {active && state === 'needs_time' ? STATE_LABEL.needs_time : STATE_LABEL[step]}
              {active ? ' — you are here' : ''}
            </div>
          </div>
        );
      })}
    </div>
  );
}
