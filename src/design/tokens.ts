// Design tokens: the palette, radii and control motion. Every colour the interface or the scene
// uses comes from here.

export const colors = {
  /** The winter-night page ground and backdrop base. */
  night: '#15111A',
  /** Backdrop corners (the vignette). */
  nightDeep: '#0E0B12',
  /** Centre of the lamp pool under the paper. */
  lamp: '#2A1D1A',
  /** Far warm lights; drawn at no more than 60% alpha. */
  ember: '#3A2620',
  /** Paper white, slightly warm. */
  paper: '#F6F4EF',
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

export const motion = {
  /** Control transitions, in milliseconds; nothing bounces. */
  controlMs: 160,
  /** The controls fade out for the reveal over this long and back in over `controlMs`. */
  fadeOutMs: 200,
  /** As they fade out, the controls slide this many pixels toward the edge they sit on. */
  slidePx: 16,
  /** The card rises from the bottom over this long. */
  cardMs: 400,
  controlEase: 'ease-out',
} as const;

/** Blur behind panels, in pixels. */
export const PANEL_BLUR_PX = 14;

/** Focus ring: a ring of `amber` with a gap of `night` inside it. */
export const focusRing = { widthPx: 2, gapPx: 2 } as const;
