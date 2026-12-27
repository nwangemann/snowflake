// Interface numbers: times in milliseconds.

import type { CSSProperties } from 'react';
import type { StartingShape } from '../core/shapes.ts';
import type { DecorStyle } from '../core/decor.ts';
import type { Traits } from '../core/traits.ts';
import { arrivalType, colors, controlStates, halo, motion, nameType } from '../design/tokens.ts';
import { BARS, DOCK, HISTORY_PAIR, MENU_PANEL, MUTE_PLACE } from '../scene/layout.ts';
import { LINK_KEY } from '../state/constants.ts';
import type { DecorShelf, LinkProblem, ToolId } from '../state/store.ts';
import { SCISSORS_CURSOR } from './cursor.ts';

const counted = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;

const ORDINAL_ENDS: Readonly<Record<string, string>> = { one: 'st', two: 'nd', few: 'rd' };
const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' });
/** "5th". */
const ordinal = (n: number): string => `${n}${ORDINAL_ENDS[ordinalRules.select(n)] ?? 'th'}`;

export const TOAST = {
  /** "Start a new one" offers Undo for this long. */
  undoNewMs: 8000,
  /** Deleting a flake from the shelf offers Undo for this long. */
  undoDeleteMs: 8000,
  /** The message for a flake that did not open shows this long. */
  linkMs: 5000,
  /** The message that the saved paper needs a newer page, which asks for a reload, this long. */
  workMs: 10_000,
  /** The message that the paper is open in another tab shows this long. */
  otherTabMs: 8000,
  /** What there is to say about saving shows this long: it asks for something to be done. */
  saveNewsMs: 10_000,
} as const;

/** What a tab says, once, when another tab is the one that saves the paper. */
export const OTHER_TAB_LINE = 'Your paper is open in another tab.';

/**
 * What the page says, once, when what the visitor made is not being kept, or a flake could not be put
 * with the saved ones, and once it is kept after all: in the cutting view, and on the card, where
 * Save picture is.
 */
export const SAVE_NEWS = {
  paper: 'Your paper is not saved. Unfold to save a picture.',
  card: 'This snowflake is not saved. Save picture keeps it.',
  again: 'Saving works again.',
} as const;

/**
 * What the toast says when the paper was replaced: by a new sheet, by a shelf flake, or by an
 * order kept from the points dial, where `n` is the points of the paper now on the table.
 */
export const REPLACED = {
  new: () => 'Started a new one.',
  shelf: () => 'Your other paper was put away.',
  kept: (n: number) => `Now cutting the ${n}-point one.`,
  late: () => 'Your earlier paper was put away.',
} as const;

/** What the page says when a shared link, a shelf flake or the saved paper (`work`) did not open. */
export const LINK_PROBLEM: Readonly<Record<LinkProblem, string>> = {
  bad: "That link didn't open.",
  heavy: 'That snowflake was too detailed to open.',
  newer: 'This page is too old for that link. Reload it.',
  shelf: 'That snowflake could not be opened.',
  work: 'This page is too old for your paper. Reload it.',
};

/** The card for a flake opened from a link: its line, and its primary action. */
export const SHARED_CARD = {
  line: 'Someone made this for you.',
  makeYourOwn: 'Make your own',
} as const;

/**
 * Sharing a flake: the link's hash key, the words the share sheet sends with it, and
 * the short message after a tap, shown for `messageMs`.
 */
export const SHARE = {
  hashKey: LINK_KEY,
  text: 'I made you a snowflake.',
  copied: 'Link copied',
  tooLong: 'Too detailed to fit in a link.',
  failed: 'The link could not be copied.',
  messageMs: 3000,
} as const;

/**
 * The shelf: its pictures are drawn `render` pixels square and kept at `thumb`, which smooths
 * small holes, and the menu shows the newest `recent` of them. People read "Saved snowflakes", never
 * "shelf". The words it uses, and the shelf flake's card's.
 */
const cutCount = (cuts: number): string => (cuts === 1 ? '1 cut' : `${cuts} cuts`);

export const SHELF = {
  thumb: 256,
  render: 512,
  recent: 4,
  title: 'Saved snowflakes',
  seeAll: 'See all',
  empty: 'Every snowflake you unfold is saved here, on this device.',
  /** Under the title of the view that shows them all. */
  where:
    'They stay on this device. A copy is one file that holds them all, to keep or to open on another device.',
  noStorage: 'This browser is not saving your snowflakes.',
  remove: 'Delete',
  back: 'Back to your paper',
  deleted: 'Deleted.',
  removeFailed: 'The snowflake could not be deleted.',
  /** A paper put away before it was unfolded: the name of its entry, which is also its tooltip. */
  folded: (cuts: number): string =>
    `Folded paper, ${cutCount(cuts)}, not unfolded yet. Keep cutting it.`,
  /** Where a flake's name stands in the view of them all: a folded paper has none yet. */
  notUnfolded: 'Not unfolded yet',
  /** The name of a folded paper's Delete, which shows as `remove`. */
  removeFolded: (cuts: number): string => `Delete folded paper, ${cutCount(cuts)}`,
  foldedRemoveFailed: 'The paper could not be deleted.',
  /** Beside `deleted`, in the view of them all. */
  undo: 'Undo',
  /**
   * A folded paper's picture: how much of the picture's side the uncut wedge takes, by its longer
   * side, and the decimals in its path (pixels).
   */
  foldedFill: 0.86,
  foldedDecimals: 2,
  /**
   * A new flake's picture is drawn this long after its reveal ends, once the card has risen,
   * so the drawing shares no frame with the reveal's last.
   */
  pictureDelayMs: 600,
  /**
   * Pictures drawn from documents, in a worker (`shelfPictures.ts`): the time it has to say that it
   * runs; the time one picture may take, which a slow phone stays well under with anything that was
   * cut by hand; the time one that took longer may take once all the others are drawn; how many of
   * those given up end the drawing for this visit; and how many pictures are saved at a time.
   */
  startMs: 10_000,
  drawMs: 2_000,
  heavyMs: 20_000,
  giveUps: 3,
  pictureBatch: 8,
  /** A new flake that storage has not taken this long after its reveal is taken not to be saved. */
  answerMs: 5000,
} as const;

/** Another sheet takes the place of the one on the table with a cross-fade of this many milliseconds. */
export const POINTS_FADE_MS = 400;

/**
 * The pressed tile's picture takes POINTS_FADE_MS to reach the table, folding up over the first
 * `motion.foldMs` while it is still small (`ease` holds it back at first), and starts to fade into the
 * new sheet at `fadeFrom` of that time.
 */
export const LANDING = {
  ease: 'cubic-bezier(0.7, 0, 0.3, 1)',
  fadeFrom: 0.6,
} as const;

/** The order marked "classic" on its tile; the first sheet is folded to it. */
export const CLASSIC_ORDER = 6;

/**
 * The `?perf` readout: it reads the last `windowMs`, updates every `updateMs`, and counts two
 * frames further apart than `gapMs` as separate runs rather than one long frame. It sits `gap`
 * pixels under the top row and in from the right, at most `width` wide.
 */
export const PERF_READOUT = {
  windowMs: 1000,
  updateMs: 500,
  gapMs: 250,
  gap: 4,
  width: 240,
} as const;

/**
 * Icon sizes in CSS pixels: every control's, the small one of the card's sound switch, and the
 * larger ones of the tools and of Undo and Redo on a wide screen; one line width. All are drawn in a square `box` units a side.
 */
export const GLYPHS = {
  box: 24,
  size: 24,
  small: 20,
  tool: 26,
  pairWide: 28,
  stroke: 1.75,
} as const;

/**
 * The bar sizes and the places of Undo and Redo and the sound switch as CSS custom properties, so the style sheet and the
 * paper's fit share one source.
 */
export const BAR_VARS = {
  '--bar-bottom': `${BARS.bottom}px`,
  '--bar-options': `${BARS.options}px`,
  '--bar-tiles': `${BARS.tiles}px`,
  '--bar-rail': `${BARS.leftRail}px`,
  '--bar-top': `${BARS.top}px`,
  '--pair-width-wide': `${HISTORY_PAIR.wide.width}px`,
  '--pair-height-wide': `${HISTORY_PAIR.wide.height}px`,
  '--pair-left-wide': `${HISTORY_PAIR.wide.left}px`,
  '--pair-width-on-side': `${HISTORY_PAIR.onSide.width}px`,
  '--pair-height-on-side': `${HISTORY_PAIR.onSide.height}px`,
  '--pair-left-on-side': `${HISTORY_PAIR.onSide.left}px`,
  '--pair-width-in-bar': `${HISTORY_PAIR.inBar.width}px`,
  '--pair-height-in-bar': `${HISTORY_PAIR.inBar.height}px`,
  '--pair-glyph-wide': `${GLYPHS.pairWide}px`,
  '--pair-stroke-wide': (GLYPHS.stroke * GLYPHS.box) / GLYPHS.pairWide,
  '--glyph-small': `${GLYPHS.small}px`,
  '--glyph-small-stroke': (GLYPHS.stroke * GLYPHS.box) / GLYPHS.small,
  '--dock-gap': `${DOCK.gap}px`,
  '--dock-line': `${DOCK.line}px`,
  '--mute-left': `${MUTE_PLACE.left}px`,
  '--mute-right': `${MUTE_PLACE.right}px`,
  '--mute-right-beside-unfold': `${MUTE_PLACE.rightBesideUnfold}px`,
  '--perf-gap': `${PERF_READOUT.gap}px`,
  '--perf-width': `${PERF_READOUT.width}px`,
} as CSSProperties;

/** The name's type and the timing of its letters as CSS custom properties, for the card. */
export const NAME_VARS = {
  '--name-family': nameType.family,
  '--name-phone': `${nameType.phonePx}px`,
  '--name-wide': `${nameType.widePx}px`,
  '--name-tight': `${nameType.tightPx}px`,
  '--name-weight': nameType.weight,
  '--name-delay': `${motion.nameDelayMs}ms`,
  '--name-spread': `${motion.nameMs - motion.letterMs}ms`,
  '--letter-fade': `${motion.letterMs}ms`,
} as CSSProperties;

/** The control states of `src/design/tokens.ts` as CSS custom properties, for the style sheet. */
export const STATE_VARS = {
  '--veil-color': controlStates.veil.color,
  '--veil-rest': `${controlStates.rest.veil * 100}%`,
  '--veil-hover': `${controlStates.hover.veil * 100}%`,
  '--veil-pressed': `${controlStates.pressed.veil * 100}%`,
  '--press-scale': controlStates.pressed.scale,
  '--press-return': `${controlStates.pressed.returnMs}ms`,
  '--on-fill': `${controlStates.on.fill * 100}%`,
  '--on-outline': `${controlStates.on.outlinePx}px`,
  '--on-mark': `${controlStates.on.markPx}px`,
  '--on-mark-length': `${controlStates.on.markLengthPx}px`,
  '--on-veil-hover': `${controlStates.on.hoverVeil * 100}%`,
  '--on-veil-pressed': `${controlStates.on.pressedVeil * 100}%`,
  '--on-mark-inset': `${controlStates.on.markInsetPx}px`,
  '--unavailable': controlStates.unavailable.opacity,
  '--ring-gap': `${controlStates.focus.gapPx}px`,
  '--ring-reach': `${controlStates.focus.gapPx + controlStates.focus.widthPx}px`,
  '--ring-width': `${controlStates.focus.widthPx}px`,
  '--thumb-slide': `${motion.thumbMs}ms`,
  '--menu-open': `${motion.controlMs}ms`,
  '--menu-close': `${motion.menuCloseMs}ms`,
  '--menu-rise': `${motion.menuRisePx}px`,
  '--halo': `0 0 ${halo.blurPx}px ${halo.spreadPx}px color-mix(in srgb, ${colors.amber} ${halo.alpha * 100}%, transparent)`,
  '--scissors-cursor': SCISSORS_CURSOR,
} as CSSProperties;

/**
 * The cutting tools in bar order. A tool that is not `ready` shows dimmed and does nothing. The
 * pattern tool has no entry and no key: it is part of Decorate, opened from its Fills shelf.
 */
export const TOOLS: readonly {
  id: ToolId;
  label: string;
  key: string;
  ready: boolean;
  hint: string;
}[] = [
  {
    id: 'scissors',
    label: 'Scissors',
    key: 's',
    ready: true,
    hint: 'Drag across the paper to cut.',
  },
  {
    id: 'stamp',
    label: 'Stamps',
    key: 't',
    ready: true,
    hint: '',
  },
  { id: 'decor', label: 'Decorate', key: 'p', ready: true, hint: '' },
];

/** The scissors' two readings of a stroke, in switch order. */
export const SCISSORS_MODES = [
  { id: 'smooth', label: 'Smooth' },
  { id: 'exact', label: 'Exact' },
] as const;

/** The style sheet's own line between the two layouts: controls round the paper, or at its foot. */
export const WIDE = '(min-width: 900px) and (min-height: 480px), (max-height: 479px)';

/** What the pair of Undo and Redo is called. */
export const HISTORY_LABEL = 'Undo and redo';

/** What a screen reader is told of the paper: its picture in words, and what was just done. */
export const SPOKEN = {
  wedge: (cuts: number): string => `Folded paper wedge, ${counted(cuts, 'cut')}.`,
  open: (name: string, points: number): string => `Snowflake ${name}, ${points} points, unfolded.`,
  unfolded: (name: string): string => `Unfolded: ${name}`,
  snip: 'Cut made',
  undo: 'Undone',
  redo: 'Redone',
  noStroke: 'No cut: the stroke did not go across',
  nothing: 'Nothing was cut',
  waiting: 'Decorate is still loading',
  arrived: 'Decorate is ready',
} as const;

/** The single-letter keys that are not a tool's own. */
export const KEYS = { unfold: 'u', mode: 'e', mute: 'm' } as const;

/**
 * The one-tap random cut; it sits with the tools but is not a tool. `held` says why it rests
 * dimmed while there is nothing more for it to cut.
 */
export const SURPRISE = {
  label: 'Surprise',
  key: 'r',
  ready: true,
  held: 'Nothing more to cut',
  /** What the dock says when its late part could not be fetched for a tap: the first time, then after. */
  late: 'Surprise did not load. Try it again.',
  lateAgain: 'Reload the page to get Surprise.',
} as const;

/**
 * Surprise's invitation: once the sheet has cuts and nothing has happened for `idleMs`, a glint
 * `share` of the star's outline long runs round it once; never twice within `everyMs`.
 */
export const TWINKLE = { idleMs: 8000, everyMs: 60_000, share: 0.25 } as const;

/**
 * A control's name and key beside it: after the mouse has rested on it for `afterMs`, or at once
 * for keyboard focus or when another's is showing. It stays `graceMs` after the mouse leaves, so
 * the mouse can reach it, sits `gap` pixels from the control and keeps `edge` pixels inside the
 * screen.
 */
export const TOOLTIP = { afterMs: 500, graceMs: 150, gap: 8, edge: 8 } as const;

/**
 * A Surprise tap that cuts nothing: the button shakes sideways this far (CSS pixels), this many
 * times, as a stroke or a stamp that cuts nothing does. Under reduced motion it dims once to
 * `dip` instead, over the same time.
 */
export const SURPRISE_MISS = { distance: 6, times: 2, ms: 240, dip: 0.4 } as const;

/** As the arrow of Undo or Redo is drawn, its head starts to show this share of the way through. */
export const ARROW_HEAD_FROM = 0.5;

/** What the dock says, once a sheet, when Surprise finds nothing more to cut, and for how long. */
export const SURPRISE_READY = { text: 'This one is ready. Unfold it.', ms: 6000 } as const;

/** The words over the menu's points tiles, and what pressing one does. */
export const NEW_SHEET = {
  title: 'Start a new snowflake',
  line: 'Choose how many points it has.',
  shape: 'Starting shape',
  action: 'start a new snowflake',
} as const;

/** The three starting sheets, in the order of their switch, with what each is called. */
export const SHAPE_CHOICES = [
  { id: 'plain', label: 'Plain' },
  { id: 'round', label: 'Round' },
  { id: 'pointed', label: 'Pointed' },
] as const satisfies readonly { id: StartingShape; label: string }[];

/** The outline of a starting sheet on its switch: its side and line in pixels, decimals in its path. */
export const SHAPE_THUMB = { size: 18, stroke: 1.5, decimals: 3 } as const;

/**
 * A points tile: the side of its picture in pixels, in the menu on a phone and on a wide screen, the
 * side at or under which a tile given its size shows the picture and the number alone, the width of
 * the creases in pixels, the decimals in the path, and the folded wedge in the corner under reduced
 * motion (its box is in paper units: the widest wedge, the 4-point one, as it stands with its tip
 * down).
 */
export const POINTS_TILE = {
  picture: 52,
  pictureWide: 76,
  bare: 44,
  creasePx: 0.75,
  decimals: 3,
  corner: { width: 10, height: 17, viewBox: '-0.6 -1.03 0.63 1.06' },
} as const;

/**
 * The two sizes of a points tile's picture as CSS custom properties: in the menu the style sheet
 * goes from one to the other as the panel widens, for every tile that is not given a size of its
 * own.
 */
export const TILE_VARS = {
  '--tile-picture': `${POINTS_TILE.picture}px`,
  '--tile-picture-wide': `${POINTS_TILE.pictureWide}px`,
} as CSSProperties;

/**
 * The menu's panel (`MENU_PANEL` in scene/layout.ts) as CSS custom properties: its lengths, and as
 * plain numbers how fast it widens and rises as the window widens, and how fast a tile's picture
 * grows as the panel does.
 */
export const MENU_VARS = {
  '--menu-margin': `${MENU_PANEL.margin}px`,
  '--menu-sheet-to': `${MENU_PANEL.sheetTo}px`,
  '--menu-narrow': `${MENU_PANEL.narrow}px`,
  '--menu-wide': `${MENU_PANEL.wide}px`,
  '--menu-widen': (MENU_PANEL.wide - MENU_PANEL.narrow) / (MENU_PANEL.wideAt - MENU_PANEL.sheetTo),
  '--menu-raise': (BARS.top - MENU_PANEL.margin) / (MENU_PANEL.raisedAt - MENU_PANEL.sheetTo),
  '--menu-picture-from': `${MENU_PANEL.pictureFrom}px`,
  '--menu-picture-grow':
    (POINTS_TILE.pictureWide - POINTS_TILE.picture) / (MENU_PANEL.wide - MENU_PANEL.pictureFrom),
} as CSSProperties;

/** The card with the open flake: how far, or how fast, a downward swipe must go to hide it. */
export const CARD = {
  /**
   * A drag this many pixels down on the card's top hides it on release, and one as far up on the
   * small handle brings it back. The handle follows the finger no further than this.
   */
  swipePx: 64,
  /** A shorter drag still counts when released moving its way at least this fast (px per ms). */
  swipeFlingPxPerMs: 0.5,
  /** Travel under this many pixels is a tap on the handle, not a drag. */
  slopPx: 6,
  /** The release speed is read over the last this many milliseconds of the drag. */
  velocityWindowMs: 80,
  /**
   * Opened, the group stays where it is when at least this many pixels of it show there. A card that
   * hangs from its top edge (where `hangs` matches, as in the style sheet) asks for less, its title
   * and the first line: the title is then still under the pointer, for a second press.
   */
  groupShowsPx: { sheet: 160, hanging: 80 },
  hangs: '(min-width: 900px) and (min-height: 480px)',
} as const;

/**
 * The words of the card's label. Every flake carries one of `lines`, always the same one, chosen
 * by its hash: the remainder by how many there are. So the length and the order of `lines` are a
 * file format, frozen with the name lists; a line may be reworded, never added or removed.
 */
export const LABEL = {
  lines: [
    () => 'No two alike. This one is yours.',
    (name: string) => `Of all the snowflakes there could be, this one is ${name}.`,
    () => 'It began as a sheet of paper and a few folds.',
  ],
  count: (nth: number): string =>
    nth === 1 ? 'Your first snowflake' : `Your ${ordinal(nth)} snowflake`,
  /** The first facts of the line: the points and the cuts. */
  facts: ({ points, cuts }: Traits): string => `${points} points · ${counted(cuts, 'cut')}`,
  /** Its last: windows when there are any, else how much of the sheet is left (never "100%": it was cut). */
  open: ({ windows, paperShare }: Traits): string =>
    windows > 0
      ? counted(windows, 'window')
      : `${Math.min(99, Math.round(paperShare * 100))}% paper`,
  /** What it wears: a decoration on its own by its name, several by how many there are. */
  wears: ({ decorations, wears }: Traits): string | null => {
    if (wears === null) return null;
    return decorations === 1 ? WEARS[wears] : counted(decorations, 'decoration');
  },
} as const;

/** A decoration on its own, as the card's line of facts says it. */
const WEARS: Readonly<Record<DecorStyle, string>> = {
  beads: 'a beaded border',
  scallops: 'a scalloped edge',
  echo: 'an echoed border',
  graded: 'a graded fill',
  pinking: 'a pinked edge',
  fringe: 'a fringed edge',
  picots: 'a picot edge',
  eyelets: 'an eyelet border',
  stitches: 'a stitched border',
  teardrops: 'a teardrop border',
  leaves: 'a leafy border',
  ladder: 'a ladder border',
  stamps: 'a stamped border',
  rings: 'rings of beads',
  rays: 'rays of beads',
};

/** The seal beside the name: the flake's outline, its side in pixels. */
export const SEAL = { size: 28 } as const;

/** The outline the seal and the copies in the snow share: the decimals in its path (paper units). */
export const OUTLINE = { decimals: 4 } as const;

/**
 * The card's group of things to try and to keep: its title, and the line under the name of
 * each of its rows.
 */
export const PLAY = {
  title: 'Play with it',
  twin: 'A second sheet behind it',
  wallpaper: "For your phone's lock screen",
  print: 'Fold and cut it from real paper',
  drawing: 'The outline, for a cutter or a printer',
} as const;

/** The twin's switch in the card's group. */
export const TWIN_LABEL = 'Twin';

/**
 * The points dial in the card's group: the open flake's cuts shown at each offered order, under a
 * cross-fade of `fadeMs`. Save this one puts the order on show on the shelf and makes it the
 * paper; `kept` is said once storage has answered.
 */
export const DIAL = {
  fadeMs: 350,
  label: 'Points',
  keep: 'Save this one',
  kept: 'Saved.',
  /** Said when an order that cannot be made for this flake is pressed. */
  refused: (n: number): string => `This one falls apart at ${n} points.`,
} as const;

/**
 * How it grew: the card's row of dots, one slider over the visitor's own cuts. A touch, the
 * mouse resting on it or an arrow key shows the open flake as it was after that cut, under a
 * cross-fade of `fadeMs`; letting go shows it finished again. A mouse has rested once it has stayed
 * within `restSlopPx` for `restMs`, so one on its way across the row changes nothing; from then on
 * the steps follow it at once. At most `maxDots` dots are drawn:
 * with more cuts than that they stand for evenly spaced cuts, the first and the last always
 * among them, and the arrow keys still reach every cut. It shows from `fromCuts` cuts (a short
 * phone screen leaves it out: `index.css`).
 */
export const STEPS = {
  fadeMs: 200,
  restMs: 150,
  restSlopPx: 4,
  maxDots: 24,
  fromCuts: 2,
  label: 'How it grew',
  /** The slider's value in words, and the row's caption while a step is on show. */
  after: (cut: number, cuts: number): string => `after cut ${cut} of ${cuts}`,
  finished: (cuts: number): string => `finished, ${counted(cuts, 'cut')}`,
  caption: (cut: number, cuts: number): string => `After cut ${cut} of ${cuts}`,
} as const;

/**
 * Try a border, in the card's group: every decoration as a tile, shelf after
 * shelf. A press shows the open flake wearing it under a cross-fade of `fadeMs`; `keep` makes it a
 * cut of the paper.
 */
export const TRY = {
  fadeMs: 250,
  label: 'Try a border',
  keep: 'Keep it',
  shelves: ['borders', 'edges', 'fills'] as readonly DecorShelf[],
} as const;

/** Save drawing: its row in the card's group. The file is named as a picture is, ending in .svg. */
export const DRAWING_LABEL = 'Save drawing (SVG)';

/**
 * The print template, one drawing in millimeters: `page` fits inside 10 mm margins on both
 * A4 (190 × 277) and Letter (196 × 259). The sheet stands with an arm up under the title, and the
 * folded wedge lies at the foot at the same scale (its long edge along `wedge.bottom`), the notes
 * to its right. Folds are named by how many parts they make.
 */
export const PRINT = {
  label: 'Print template',
  failed: 'This browser cannot print.',
  /** When the template's late part could not be fetched for a press: the first time, then after. */
  late: 'The template did not load. Try it again.',
  lateAgain: 'Reload the page to get the template.',
  page: { width: 190, height: 250 },
  text: { title: 6, titleBase: 6, body: 3.6, leading: 5 },
  /** Line widths, and the fold lines' dashes. */
  stroke: { sheet: 0.3, fold: 0.25, cut: 0.5, dash: '2.5 1.5' },
  /** Each number sits on its fold line, this share of the way out, on a clear disc. */
  sheet: { top: 12, across: 180, numberAt: 0.84, numberRadius: 2.6 },
  wedge: { left: 1, bottom: 246 },
  notes: { left: 102, top: 206 },
  /** Decimals kept in the paths. */
  decimals: 3,
  foldNames: {
    2: 'fold in half',
    3: 'fold in thirds, back and forth',
    5: 'fold in fifths, back and forth',
  } as Readonly<Record<number, string>>,
  howTo: [
    'Cut out the sheet and fold it in this order.',
    'The wedge shows the folded paper, full size:',
    'cut along the solid lines, and the shaded',
    'parts fall away.',
  ],
} as const;

/**
 * Save picture: the square picture and the phone wallpaper, in pixels; the file name's
 * start; the menu item for the wallpaper; and what the card says when no picture could be made.
 *
 * `label` is the snowflake's label in the lower left, `insetShare` of the shorter side in from
 * the left and bottom edges: the name in the display serif at `nameShare` of the picture's height,
 * and the catalog line in capitals of the interface face at `catalogShare`, its letters set
 * `tracking` of their size apart. In the square picture the catalog line stands under the name,
 * `leading` of its own size from baseline to baseline. In the wallpaper it follows the name on
 * one baseline, `gap` of the name's size after it, and the baseline is `lift` of the height above
 * the inset (a serif's tails hang lower than the interface face's), so the label keeps to the low
 * strip between a phone's home bar and the buttons of its lock screen. A name too long for the picture's width
 * between the insets is set smaller, with its catalog line.
 */
export const PICTURE = {
  square: { width: 2048, height: 2048 },
  wallpaper: { width: 1290, height: 2796 },
  insetShare: 0.05,
  label: {
    square: { nameShare: 0.03, catalogShare: 0.015, under: true, lift: 0 },
    wallpaper: { nameShare: 0.027, catalogShare: 0.0125, under: false, lift: 0.002 },
    nameWeight: 500,
    tracking: 0.12,
    leading: 1.9,
    gap: 0.4,
  },
  filePrefix: 'snowflake-',
  wallpaperLabel: 'Save wallpaper',
  failed: 'The picture could not be made.',
  /** The download's address is let go this long after the download starts. */
  revokeMs: 60_000,
} as const;

/**
 * The initials on a saved picture: the field's name and the line under it. At most `letters` letters
 * as a reader counts them, each of at most `points` code points with `marks` marks in a row, out of
 * the first `read` units of what was typed. On the picture they follow the catalog line after
 * `before`, in its type; where they would be wider than `wide`, or reach more than `tall` above or
 * `deep` below the baseline (all in sizes of that type), they are set smaller, so no sign can push
 * the label out of its place.
 */
export const INITIALS = {
  label: 'Initials',
  line: 'On saved pictures',
  letters: 3,
  points: 16,
  marks: 4,
  read: 200,
  before: ' · ',
  wide: 4.5,
  tall: 1.3,
  deep: 0.5,
} as const;

/**
 * The opening screen of a first visit: under the app's name, `line` says what the page is for. Both
 * fade over `fadeMs` at the first cut, with the labels round the paper (`GUIDES.label`).
 */
export const ARRIVAL = {
  line: 'Cut this folded paper. Unfold a snowflake that is yours alone.',
  name: 'Snowflake',
  fadeMs: 600,
} as const;

/** The type of the opening words: the name's and the line's sizes in pixels, on a phone and wide. */
export const ARRIVAL_VARS = {
  '--arrival-name': `${arrivalType.namePx}px`,
  '--arrival-name-wide': `${arrivalType.nameWidePx}px`,
  '--arrival-line': `${arrivalType.linePx / 16}rem`,
  '--arrival-line-wide': `${arrivalType.lineWidePx / 16}rem`,
  '--arrival-fade': `${ARRIVAL.fadeMs}ms`,
} as CSSProperties;
