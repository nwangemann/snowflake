// Input numbers: distances in CSS pixels, times in milliseconds.

export const INPUT = {
  /** Travel before a press becomes a stroke; less is a tap. */
  strokeSlop: 4,
  /** A press shorter than this and under the slop is a tap. */
  tapMaxMs: 350,
  /** Two taps within this time and distance make a double tap. */
  doubleTapMs: 300,
  doubleTapDistance: 24,
  /** A second finger cancels a stroke only within this time or travel of its start. */
  pinchCancelMs: 150,
  pinchCancelTravel: 10,
  /** A two- or three-finger tap: every finger down and up within this time, each moving less than this. */
  multiTapMs: 250,
  multiTapTravel: 10,
  /** While a finger is on one of these (the check and the cross), another finger does nothing. */
  holds: '.stamp-action',
  /** Pixels a wheel "line" is worth. */
  wheelLinePx: 16,
  /**
   * After a press skips the reveal and lifts, its click is swallowed if it comes within this time,
   * so it cannot land on the card that has just appeared.
   */
  skipSwallowMs: 1000,
} as const;

/**
 * Arrow keys among buttons: edges may overlap by `slack` pixels, a pixel aside counts as
 * `asideWeight` pixels onward, and one out of line comes after every one in line (`outOfLine`,
 * more than any screen).
 */
export const ARROWS = { slack: 1, asideWeight: 2, outOfLine: 1e5 } as const;

/**
 * The open flake turned by the arrow keys, in the pixels a drag would cover: a press turns it by
 * `stepPx` at the least (10°), and a held key goes on at `pxPerSecond` (60° a second, about six times the idle turn at its quickest).
 */
export const TURN_KEYS = { stepPx: 25, pxPerSecond: 150 } as const;

/** Undo and Redo held down: the first repeat comes after `afterMs`, then one every `everyMs`. */
export const HOLD = { afterMs: 400, everyMs: 140 } as const;
