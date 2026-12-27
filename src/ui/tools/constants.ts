// Scissors numbers: sizes in CSS pixels, times in milliseconds, opacities 0 to 1.

import type { DecorSetId } from '../../core/decorSets.ts';
import type { DecorStyle, Place } from '../../core/decor.ts';
import type { StampId } from '../../core/stamps.ts';
import type { DecorShelf } from '../../state/store.ts';

export const SCISSORS = {
  /** The raw finger path: a thin white line. */
  raw: { width: 1, opacity: 0.35 },
  /** The fitted path: the amber line that shows what will be cut. */
  fitted: { width: 2 },
  /** The pieces that would fall: an amber fill plus a hatch, so color is not the only signal. */
  fallen: { opacity: 0.3, hatchOpacity: 0.2, hatchGap: 6, hatchAngle: 45, hatchWidth: 1 },
  /** A stroke that cuts nothing: shakes sideways this far, this many times, and fades. */
  shake: { distance: 6, times: 2, ms: 240 },
  /** The hint after a miss: shown for this long, for the first this many misses of a session. */
  hint: { ms: 3000, count: 2, text: 'Cut all the way across, or close a loop.' },
  /**
   * A line so tangled that cutting it would hold the page still is not cut: the most work it may
   * weigh (`workOfCut`), under a second of cutting on a laptop, and the hint that says so. Two and
   * a half times what a link holds. Half a minute of scribbling over the paper weighs about 700.
   */
  tangled: { work: 10_000, text: 'Too detailed to cut.' },
  /** "Keep the other piece" stays for this long after a cut with a choice. */
  keepChip: { ms: 4000, text: 'Keep the other piece' },
} as const;

/** The stamps: sizes in CSS pixels, times in milliseconds, opacities 0 to 1. */
export const STAMPS = {
  /** The pending stamp: the hole it would make shows the night ground; the outline is amber. */
  hole: { opacity: 0.85 },
  outline: { width: 1.5 },
  /** A stamp that is off the paper shakes sideways this far, this many times. */
  shake: { distance: 6, times: 2, ms: 240 },
  /** A press this close to the stamp's center grabs it, however small it is. */
  grabRadius: 22,
  /**
   * The confirm and discard buttons sit `gap` below the stamp (above it when below would reach the
   * messages at the foot of the free area, which take up to `dock` px), `between` apart, this big,
   * and at least `edge` px inside the screen.
   */
  actions: { gap: 8, size: 44, between: 8, edge: 4, dock: 60 },
  /** Where a stamp may be put, in paper units from the center: keeps it from being lost. */
  reach: 1.5,
  /** `[` and `]` turn a pending stamp by this many degrees. */
  rotateKeyDeg: 5,
  /**
   * The handles: a disc of this diameter in a square hit area of `hit`. They stand on the stamp's box,
   * or on one of `box` about its middle where the stamp is smaller, so no two hit areas share their
   * place. The rotate handle is on a `stalk`; its hit area begins `reach` further out than its disc's
   * middle would have it, clear of the top handle's.
   */
  handle: { disc: 14, hit: 44, box: 88, stalk: 28, reach: 16 },
  /** Soft snaps: rotation to multiples of `rotateStepDeg` within `rotateWithinDeg`, the center to a
   * fold edge or the bisector within `linePx`; a snap lets go once the pointer is `releasePx` further. */
  snap: { rotateStepDeg: 15, rotateWithinDeg: 4, linePx: 8, releasePx: 6 },
  /** The dashed amber guide that shows a snap. */
  guide: { width: 1, dash: '4 4', opacity: 0.85, length: 1.6, rotateReach: 0.9 },
  /** Keys: an arrow moves this many pixels (Shift: the larger), `+` `-` and `,` `.` change by 5%. */
  keys: { nudgePx: 2, nudgeShiftPx: 10, scale: 1.05 },
  /**
   * Tray icons: the drawing box, in CSS pixels, and its stroke; the outline is drawn in a `view` px
   * square, a unit of the shape's own coordinates being `unit` px.
   */
  icon: { size: 28, stroke: 1.75, view: 24, unit: 20 },
} as const;

/** What a stamp is called, where its id is not a word. */
export const STAMP_NAMES: Partial<Record<StampId, string>> = {
  star5: 'Five-pointed star',
  star6: 'Six-pointed star',
};

/** The patterns: sizes in CSS pixels, times in milliseconds, opacities 0 to 1. */
export const PATTERNS = {
  /** The holes the pattern would make show the night ground; each patch outline is dashed amber. */
  hole: { opacity: 0.85 },
  outline: { width: 1, dash: '5 4' },
  /** A patch that makes no holes shakes sideways, then is dropped. */
  shake: STAMPS.shake,
  /** A press this close to a patch's edge resizes it; inside the patch it moves it. */
  edgeGrabPx: 14,
  /** Where a patch may be put, in paper units from the center. */
  reach: 1.5,
  /** Corners of the polygon drawn for a circular patch. */
  circleSegments: 56,
  /** The lattice angle moves in steps of this many degrees. */
  angleStepDeg: 15,
  /** The knob: its diameter, and how far a needle reaches from the middle, in pixels. */
  knob: { size: 44, needle: 14 },
  /** The density slider's width in pixels, and its step. */
  density: { width: 110, step: 0.05 },
  /** A swatch is a lattice of the motif cut on a small square patch of a unit sheet. */
  swatch: { size: 28, half: 0.1, density: 0.9 },
  /** The confirm and discard buttons, as for a stamp. */
  actions: STAMPS.actions,
} as const;

/** A slider from none to all, in words. */
export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** Decorate: sizes in CSS pixels, times in milliseconds, opacities 0 to 1. */
export const DECORATE = {
  /**
   * The holes a pending decoration would make show the night ground; `stale` while a slider is
   * moving and the holes shown are those of where it was.
   */
  hole: { opacity: PATTERNS.hole.opacity, stale: 0.4 },
  /** A decoration that turns out to cut nothing shakes sideways, then is dropped. */
  shake: STAMPS.shake,
  /** The confirm and discard buttons, as for a stamp, under the paper. */
  actions: STAMPS.actions,
  /**
   * A style's tile: the picture is `picture` px a side and shows a square of an uncut six-point
   * flake wearing the style at `amount`, `span` paper units a side, its middle `inset` in from
   * the middle of a side of the rim (`fillInset` for a fill, which lies on the open paper).
   * `views` are the styles framed otherwise, so that no two tiles of a shelf look alike.
   */
  tile: {
    picture: 36,
    span: 0.3,
    inset: 0.08,
    fillInset: 0.3,
    amount: 0.75,
    decimals: 4,
    views: {
      pinking: { span: 0.24, inset: 0.065 },
      fringe: { span: 0.2, inset: 0.05 },
      picots: { span: 0.36, inset: 0.1 },
      eyelets: { span: 0.2, inset: 0.055 },
      stitches: { span: 0.2, inset: 0.055 },
      teardrops: { span: 0.2, inset: 0.055 },
      leaves: { span: 0.2, inset: 0.055 },
      ladder: { span: 0.2, inset: 0.055 },
      stamps: { span: 0.16, inset: 0.045 },
      rings: { span: 0.5, inset: 0.42 },
      rays: { span: 0.5, inset: 0.6 },
    } as Partial<Record<DecorStyle, { span: number; inset: number }>>,
  },
  /** The tile that opens the patterns: its name, the motif its picture shows, its shelf. */
  patch: { label: 'Paint a patch', motif: 'honeycomb', shelf: 'fills' },
  /**
   * A row of a stamp takes the stamp chosen in the stamps' tray. A row of the tray's plain
   * circle would be Beads again, so it is then a row of `rowStamp`.
   */
  rowStamp: 'star6' as StampId,
  /**
   * Amount and Depth: a slider is `width` px wide; Amount moves in steps of `amountStep` (a
   * whole number of the document's ratio steps), Depth in steps of `depthStep` of its length grid.
   */
  sliders: { width: 96, amountStep: 8 / 256, depthStep: 32 },
  /**
   * While a slider moves the holes are worked out again once a frame. A decoration that took
   * longer than `budgetMs` to work out is worked out when the slider has rested `restMs` instead,
   * the last holes showing dimmed meanwhile.
   */
  live: { budgetMs: 12, restMs: 140 },
  /** An upright phone, as the style sheet has it: the tabs over the tiles, and Ideas the first tab. */
  upright: '(max-width: 899px) and (min-height: 480px)',
  ideas: { id: 'ideas', label: 'Ideas' },
  /**
   * "Just here": a drag on the paper leaves round patches of `radius` paper units, one
   * every `step` along its way, and the decoration is kept to them. Their outlines
   * are drawn as a pattern's patches are.
   */
  brush: { label: 'Just here', radius: 0.07, step: 0.06, outline: PATTERNS.outline },
  /**
   * Stacking: a border moved in past one already on the sheet leaves `gap` paper units of paper
   * between the two rows. A row whose reach could not be measured is taken to reach `unknown`
   * to either side of its depth. `slack` is a share of a depth step, against rounding.
   */
  stack: { gap: 0.012, unknown: 0.02, slack: 1e-6 },
  /**
   * "For this one": `count` decorations picked for the sheet lead the tiles. A sheet is busy
   * from `busy.cuts` cuts, or with less than `busy.left` of its paper left. A decoration is
   * offered when it would cut at least `least` units of its kind on this sheet. They are picked
   * `waitMs` after the sheet last changed, one try at a time.
   */
  suggest: {
    label: 'For this one',
    count: 3,
    roundWindows: ' round the windows',
    busy: { cuts: 6, left: 0.8 },
    least: { edges: 1, borders: 4, fills: 8 },
    waitMs: 60,
  },
  /** The sets of decorations, which lead the tiles; `label` names them together. */
  sets: {
    label: 'Sets',
    /**
     * A set's tile frames the same uncut flake as a style's, wider, so that every part shows:
     * `span` paper units a side, the middle `inset` in from the middle of a side of the rim.
     */
    views: {
      lace: { span: 0.3, inset: 0.11 },
      frost: { span: 0.36, inset: 0.14 },
      folk: { span: 0.2, inset: 0.065 },
      night: { span: 0.36, inset: 0.13 },
      garden: { span: 0.22, inset: 0.075 },
    } satisfies Record<DecorSetId, { span: number; inset: number }>,
  },
  /** What the dock says when a style has nothing to cut on this sheet. */
  lines: {
    windows: 'Cut a window first, then frame it.',
    nothing: 'There is no room for that on this sheet.',
    harm: 'That would take too much from this sheet.',
    brush: 'Nothing to decorate there. Brush along an edge.',
    late: 'Decorate did not load. Try it again.',
    /** From the second refusal on: the part's file may have gone with a release. */
    lateAgain: 'Reload the page to get Decorate.',
  },
} as const;

/** The three shelves of Decorate, in the order of the switch. */
export const DECOR_SHELVES: readonly { id: DecorShelf; label: string }[] = [
  { id: 'edges', label: 'Edges' },
  { id: 'borders', label: 'Borders' },
  { id: 'fills', label: 'Fills' },
];

/** Where a border goes on a sheet with windows, in the order of the switch. */
export const DECOR_WHERE: readonly { id: Place; label: string }[] = [
  { id: 'rim', label: 'Rim' },
  { id: 'windows', label: 'Windows' },
  { id: 'all', label: 'Both' },
];

/** What the two sliders are called. */
export const DECOR_SLIDERS = { amount: 'Amount', depth: 'Depth' } as const;

/** What a decoration style is called, where its name is not its id with a capital. */
export const DECOR_NAMES: Partial<Record<DecorStyle, string>> = {
  graded: 'Graded fill',
  stamps: 'Row of a stamp',
  rings: 'Rings of beads',
};

/** A set's name: its id with a capital. */
export const setName = (set: DecorSetId): string => set.charAt(0).toUpperCase() + set.slice(1);

/** A style's name: the table's, else its id with a capital, so a style new to the list has one. */
export const decorName = (style: DecorStyle): string =>
  DECOR_NAMES[style] ?? style.charAt(0).toUpperCase() + style.slice(1);

/** The paper guides: the dashed line for a fold the paper has let go of, and the first-visit labels. */
export const GUIDES = {
  /** The dashed fold line: `iceBlue` at this opacity. */
  fold: { width: 2, dash: '7 6', opacity: 0.6 },
  /** The "pieces" chip shows once per occurrence for this long. */
  chip: { ms: 6000 },
  /** First-visit labels: faint text this far (CSS px) outside the paper, fading over `fadeMs`. */
  label: { offsetPx: 18, size: 13, opacity: 0.7, fadeMs: 600 },
  /**
   * The rest of the open sheet round a first visitor's wedge: its edge and its creases, faint, and
   * fading with the labels. The creases start `gapPx` from the center, clear of its label.
   */
  sheet: { width: 1.25, rimOpacity: 0.34, creaseOpacity: 0.2, creaseDash: '2 6', gapPx: 40 },
  /** The text of the labels; the edges A and B share one. */
  words: { fold: 'fold', edge: 'edge', centre: 'center' },
} as const;

/** The chip's message for a flake that unfolds into `n` pieces. */
export const piecesText = (n: number): string => `This will unfold into ${n} pieces.`;

/**
 * Surprise: a spark of `spark` px radius flies from the button to where the cut begins over `flyMs`,
 * bowed by `bow` of the way; the line strokes on over `drawMs`, the cut happens, and its outline
 * glows, `glowWidth` px wide, and fades over `glowMs`. Another tap need not wait for the glow.
 */
export const SURPRISE_DRAW = {
  flyMs: 280,
  spark: 5,
  bow: 0.18,
  drawMs: 350,
  width: 2,
  glowMs: 900,
  glowWidth: 6,
} as const;

/**
 * Surprise, Decorate, the loupe and part of the card arrive late: their code is fetched when the page is idle, `idleTimeoutMs`
 * after start-up at the latest; where the browser has no idle callback, `fallbackMs` after start-up.
 */
export const LATE_LOAD = { idleTimeoutMs: 2000, fallbackMs: 500 } as const;

/** The arrival cue: after `afterMs` of no input a dotted amber arc sweeps across the rim corner once. */
export const IDLE_CUE = {
  afterMs: 6000,
  dots: 14,
  dotRadius: 3,
  /** The sweep takes `sweepMs`; each dot shows for `dotMs` and then fades. */
  sweepMs: 900,
  dotMs: 700,
  /** The dots are taken away this long after the sweep ends. */
  clearAfterMs: 100,
  opacity: 0.9,
} as const;

/**
 * The loupe: while a finger drags a tool, a `diameter` px circle shows the area under the
 * finger at `scale` times the view, centered `offset` px above the finger, or below it when the
 * finger is within `flipWithin` px of the top. It stays `margin` px inside every edge: just
 * below `flipWithin` it comes a little nearer the finger rather than leave the top.
 */
export const LOUPE = {
  diameter: 96,
  offset: 72,
  flipWithin: 110,
  scale: 2,
  margin: 4,
  /** The ring round the lens: `ink` at this opacity. */
  ring: { width: 2, opacity: 0.8 },
  /** A soft dark band just outside the ring, so the lens stands out over plain paper too. */
  shadow: { width: 6, opacity: 0.35 },
  /** The cut line inside the lens: amber, this wide on screen. */
  line: { width: 2 },
  /** A stamp's hole inside the lens shows the night ground at this opacity, as on the overlay. */
  holeOpacity: STAMPS.hole.opacity,
} as const;
