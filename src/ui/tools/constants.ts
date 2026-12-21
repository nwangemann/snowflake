// Scissors numbers: sizes in CSS pixels, times in milliseconds, opacities 0 to 1.

import type { StrokeMode } from '../../core/stroke.ts';

/** The cutting mode until the Smooth | Exact switch exists. */
export const DEFAULT_SCISSORS_MODE: StrokeMode = 'smooth';

export const SCISSORS = {
  /** The raw finger path: a thin white line. */
  raw: { width: 1, opacity: 0.35 },
  /** The fitted path: the amber line that shows what will be cut. */
  fitted: { width: 2 },
  /** The pieces that would fall: an amber fill plus a hatch, so colour is not the only signal. */
  fallen: { opacity: 0.3, hatchOpacity: 0.2, hatchGap: 6, hatchAngle: 45, hatchWidth: 1 },
  /** A stroke that cuts nothing: shakes sideways this far, this many times, and fades. */
  shake: { distance: 6, times: 2, ms: 240 },
  /** The hint after a miss: shown for this long, for the first this many misses of a session. */
  hint: { ms: 3000, count: 2, text: 'Cut all the way across, or close a loop.' },
  /** "Keep the other piece" stays for this long after a cut with a choice. */
  keepChip: { ms: 4000, text: 'Keep the other piece', rise: 56, margin: 8, flipBelow: 120 },
} as const;
