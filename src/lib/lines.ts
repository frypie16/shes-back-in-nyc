import type { DayMark, ThreadState } from '../../shared/types';

/**
 * The MTA line colors, and what each one means. Every status color in the app
 * comes from here so one state never shows up in two colors.
 */
export const LINE = {
  red: '#EE352E',
  orange: '#FF6319',
  yellow: '#FCCC0A',
  green: '#00933C',
  grey: '#A7A9AC',
  blue: '#0039A6',
  rule: '#e3ddd0',
  ink: '#141414',
} as const;

export const STATE_COLOR: Record<ThreadState, string> = {
  floated: LINE.grey,
  candidate: LINE.yellow,
  // Still a candidate, just narrowed to one day — same line, own label.
  needs_time: LINE.yellow,
  soft_held: LINE.orange,
  confirmed: LINE.green,
  released: LINE.rule,
};

/** Yellow and grey are light, so text on them stays ink. */
export const STATE_TEXT: Record<ThreadState, string> = {
  floated: LINE.ink,
  candidate: LINE.ink,
  needs_time: LINE.ink,
  soft_held: '#fff',
  confirmed: '#fff',
  released: LINE.ink,
};

export const STATE_LABEL: Record<ThreadState, string> = {
  floated: 'floated',
  candidate: 'candidate',
  needs_time: 'needs a time',
  soft_held: 'soft-held',
  confirmed: 'confirmed',
  released: 'released',
};

export const DAY_MARK_STYLE: Record<Exclude<DayMark, null>, { background: string; color: string }> =
  {
    contested: { background: LINE.red, color: '#fff' },
    confirmed: { background: LINE.green, color: '#fff' },
    soft_held: { background: LINE.orange, color: LINE.ink },
    candidate: { background: LINE.yellow, color: LINE.ink },
    busy: { background: LINE.grey, color: LINE.ink },
    // Part of the day taken: the grey shows through rather than filling.
    partly_busy: { background: LINE.rule, color: LINE.ink },
  };

/**
 * The order a plan moves through, for the status timeline. needs_time sits at
 * the candidate step rather than adding a fifth dot.
 */
export const PROGRESSION: ThreadState[] = ['floated', 'candidate', 'soft_held', 'confirmed'];

export function progressionIndex(state: ThreadState): number {
  if (state === 'needs_time') return PROGRESSION.indexOf('candidate');
  return PROGRESSION.indexOf(state);
}
