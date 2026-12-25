// The format's limits: which sizes, depths and places a document from outside (the saved work, a
// share link) may hold. They decide whether a snowflake made long ago still opens, so they are
// written out here once, as plain numbers, and are worked out from nothing.
//
// THIS TABLE MAY BE WIDENED, NEVER NARROWED, once links are out: a narrower range refuses
// snowflakes already saved and links already sent. Raise a greatest, lower a least, add a place
// or a style; never the other way. (A wider range is read by newer pages only: a page from before
// it refuses what lies past its own.)
//
// Widening is safe for what is accepted and for the papers already stored. One thing it can move:
// the view of a snowflake at another number of points shrinks its patches and stamps no further
// than the least sizes here (`warp.ts`), so a lower least size changes how some snowflakes look,
// and what they are named, in that view.
//
// The tools have ranges of their own, which may change freely inside these: `PATTERN` and
// `STAMP_LIMITS` for sizes and stretch, `DECOR_STYLE` for a decoration's depths and places. A
// tool that is to offer more than the format holds needs the format widened first, or what it
// makes could not be opened again; `formatLimits.test.ts` fails when a tool reaches past it.
//
// Lengths and stretches are whole steps of the document's grid (`QUANT` in `document.ts`), as a
// link stores them: a length is steps / 16384 paper units, a stretch steps / 256. Both ends of a
// range are allowed.
//
// The other limits are plain numbers where they are used: an amount and a density run from 0 to
// 1, and what one link may hold in all is `SHARE_LIMITS`.

import type { DecorStyle, Place } from './decor.ts';

/** The least and the greatest allowed, in whole steps. */
export type StepRange = readonly [least: number, greatest: number];

/** What the format holds of one decoration style. */
export interface DecorLimits {
  /** Where it may be asked for. */
  readonly places: readonly Place[];
  /** Its depth, in length steps. */
  readonly depth: StepRange;
}

export interface FormatLimits {
  /** A patch's size (radius or half side), in length steps. */
  readonly patchSize: StepRange;
  /** A stamp's size, in length steps. */
  readonly stampSize: StepRange;
  /** A stamp's stretch, in ratio steps. */
  readonly stampStretch: StepRange;
  /** Patches a decoration is kept to; none means the whole sheet. */
  readonly decorPatches: StepRange;
  /** Each decoration style by itself, so that one may be widened alone. */
  readonly decor: Readonly<Record<DecorStyle, DecorLimits>>;
}

/**
 * A pattern's work grows with its patch area, so a patch without a greatest size would let a
 * short link freeze or crash the tab: that end is widened with care.
 */
export const FORMAT_LIMITS: FormatLimits = {
  patchSize: [655, 6554],
  stampSize: [492, 9830],
  stampStretch: [90, 717],
  decorPatches: [0, 16],
  decor: {
    beads: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    scallops: { places: ['rim'], depth: [328, 983] },
    echo: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    graded: { places: ['open'], depth: [0, 0] },
    pinking: { places: ['rim'], depth: [328, 983] },
    fringe: { places: ['rim'], depth: [328, 983] },
    picots: { places: ['rim'], depth: [328, 983] },
    eyelets: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    stitches: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    teardrops: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    leaves: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    ladder: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    stamps: { places: ['rim', 'windows', 'all'], depth: [492, 1474] },
    rings: { places: ['open'], depth: [0, 0] },
    rays: { places: ['open'], depth: [0, 0] },
  },
};
