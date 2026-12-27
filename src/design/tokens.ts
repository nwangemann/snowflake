// Design tokens: the palette, radii and control motion. Every color the interface or the scene
// uses comes from here.

export const colors = {
  /** The winter-night page ground and backdrop base. */
  night: '#15111A',
  /** Backdrop corners (the vignette). */
  nightDeep: '#0E0B12',
  /** Center of the lamp pool under the paper. */
  lamp: '#2A1D1A',
  /** Far warm lights; drawn at no more than 60% alpha. */
  ember: '#3A2620',
  /** Paper white, slightly warm. */
  paper: '#F6F4EF',
  /** Paper as the stage's light leaves it on an open flake lying flat, in its pictures. */
  paperLit: '#EEEBE5',
  /** The creases of a sheet drawn small in the interface. */
  crease: '#C4BCB4',
  /** Cut edges. */
  paperEdge: '#FFFFFF',
  /** Active tool, cut preview, focus ring, the Unfold button. */
  amber: '#F2A541',
  /** Text on amber. */
  amberInk: '#1B1206',
  /** Reveal rim light and the "pieces" hint; never for controls. */
  iceBlue: '#A9D4F5',
  /** Text on night. */
  ink: '#F3EEE8',
  /** Secondary text. */
  inkSoft: '#B9AFA8',
  /** Bars, card and chips (with a 14 px backdrop blur). */
  panel: 'rgba(32, 25, 30, 0.82)',
  /** Borders. */
  hairline: 'rgba(255, 244, 230, 0.10)',
  /** Window backdrop: top and bottom of the vertical gradient. */
  windowTop: '#14101A',
  windowBottom: '#1A1320',
} as const;

/** The print template's inks on white paper, and the fill of the saved drawing. */
export const print = {
  ground: '#FFFFFF',
  ink: '#000000',
  /** Fold lines. */
  fold: '#595959',
  /** The parts of the wedge that fall away. */
  waste: '#CFCFCF',
} as const;

export const radii = {
  /** Panels. */
  panel: 14,
  /** Chips and buttons. */
  pill: 999,
} as const;

/**
 * A snowflake's name is set in a serif of the system's own; everything else is in the interface
 * face. Its sizes in pixels: on a phone, on a wide screen, and where the card is short of room.
 * On an upright phone a long name is set smaller, so that it stays on one line, with `slack` to spare (a
 * share of its width).
 */
export const nameType = {
  family: "ui-serif, 'Iowan Old Style', Palatino, Georgia, serif",
  phonePx: 30,
  widePx: 34,
  tightPx: 24,
  weight: 500,
  slack: 0.01,
} as const;

/** The opening words: the app's name in the snowflakes' serif, and the line under it, in pixels. */
export const arrivalType = { namePx: 24, nameWidePx: 48, linePx: 15, lineWidePx: 18 } as const;

export const motion = {
  /** Fades and slides of whole controls, in milliseconds; nothing bounces or overshoots. */
  controlMs: 160,
  /** The controls fade out for the reveal over this long and back in over `controlMs`. */
  fadeOutMs: 200,
  /** As they fade out, the controls slide this many pixels toward the edge they sit on. */
  slidePx: 16,
  /** The menu fades in over `controlMs` as it rises this many pixels, and fades out over `menuCloseMs`. */
  menuRisePx: 8,
  menuCloseMs: 120,
  /** The wedge on the table stands aside for the open menu, and goes back, over this long. */
  menuAsideMs: 240,
  /** The card rises from the bottom over this long. */
  cardMs: 400,
  /**
   * After a reveal the name sets in letter by letter over `nameMs`, each letter fading in over
   * `letterMs`. It starts with the third note of the bell, when the card has nearly risen.
   */
  nameDelayMs: 220,
  nameMs: 500,
  letterMs: 160,
  controlEase: 'ease-out',
  /** The arrow of Undo and Redo is drawn along its curve once, over this long, on a press. */
  arrowSweepMs: 160,
  /** The thumb of a two-position switch slides to the other side over this long. */
  thumbMs: 120,
  /**
   * The small picture of a sheet folds up over `foldMs`, picking up speed (`foldEase`), and fans out
   * again over `fanMs`.
   */
  foldMs: 160,
  fanMs: 420,
  foldEase: 'ease-in',
  /** A glint runs once round Surprise's star over this long. */
  twinkleMs: 600,
} as const;

/**
 * The halo of `amber` round Unfold: one slow breath of `breathMs`, out to `spreadPx` and a blur of
 * `blurPx`, `alpha` strong at its height, and then nothing.
 */
export const halo = {
  breathMs: 2400,
  ease: 'ease-in-out',
  blurPx: 24,
  spreadPx: 5,
  alpha: 0.7,
} as const;

/** Blur behind panels, in pixels. */
export const PANEL_BLUR_PX = 14;

/** Focus ring: a ring of `amber` with a gap of `night` inside it. */
export const focusRing = { widthPx: 2, gapPx: 2 } as const;

/**
 * The six states every control shares; the style sheet's "Control states" section draws them.
 * A veil is a wash of `veil.color` over whatever fill the control has, so a filled control (Unfold)
 * and a clear one brighten alike.
 */
export const controlStates = {
  veil: { color: '#FFF4E6' },
  /** At rest: the control's own fill, no veil. */
  rest: { veil: 0 },
  /** A pointer over the control: half a step brighter. Never on touch. */
  hover: { veil: 0.08 },
  /** Held down: a full step brighter and sunk to `scale`, at once; back in `returnMs`. */
  pressed: { veil: 0.16, scale: 0.96, returnMs: 120 },
  /**
   * The chosen tool, or a switch that is on: `amber` at `fill`, an `amber` outline, and an `amber`
   * mark `markPx` thick and `markLengthPx` long, `markInsetPx` in from the side facing the paper.
   * Its veils are half as strong, so amber text on it keeps 4.5:1 while it is held.
   */
  on: {
    fill: 0.18,
    outlinePx: 1.5,
    markPx: 2,
    markLengthPx: 16,
    markInsetPx: 4,
    hoverVeil: 0.04,
    pressedVeil: 0.08,
  },
  /**
   * Nothing to do: its text and glyph are dimmed (never its focus ring), and the glyph drops its
   * filled accents. It takes no hover or press, unless a tap on it still answers (`data-resting`).
   */
  unavailable: { opacity: 0.4 },
  /** Keyboard focus. */
  focus: focusRing,
} as const;
