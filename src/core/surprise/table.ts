// Surprise's table: the kinds of cut it makes, every number it is tuned by, and the types the
// other parts share. No algorithm lives here.

import type { CutSource } from '../document.ts';
import type { Vec2 } from '../symmetry.ts';

/** The kinds of cut Surprise makes. */
export const SURPRISE_KINDS = ['interior', 'edge', 'notch', 'trim', 'pattern', 'row'] as const;
export type SurpriseKind = (typeof SURPRISE_KINDS)[number];

/** The stages of a sheet's arc, in order. */
export type StageName = 'shape' | 'detail' | 'adorn';

export const SURPRISE = {
  /** One choice builds up to this many candidates, at up to this many targets. */
  candidates: 10,
  targets: 3,
  /** When no candidate passes, fresh targets are drawn and tried, up to this many times in all. */
  rounds: 3,
  /**
   * When none passes then either, a last sweep: every kind that fits is tried once at each of
   * this many of the points with the most room, and a row at every place one could go on.
   */
  sweep: 12,
  /** The cut is drawn evenly from this many of the best-scored candidates. */
  best: 3,
  /** Given a clock, a choice with a candidate builds no more after this many milliseconds. */
  budgetMs: 24,
  /** What a candidate's score is made of (the weights sum to 1). */
  score: { room: 0.4, novelty: 0.3, balance: 0.3 },
  /** Balance: the cut edges' lengths in this many bands from centre to rim, walked in steps. */
  bands: 3,
  bandStep: 0.02,
  /**
   * From this many cuts on the sheet, a band that still has no cut edge is cut first: the targets
   * are drawn there, and a candidate that reaches it goes before any that does not.
   */
  bareAfter: 3,
  /**
   * From as many cuts, a band that holds this share of the sheet's cuts (by their middles) is
   * crowded: no target is drawn there, and a candidate elsewhere goes before any in it.
   */
  crowded: 0.6,
  /** The sheet's palette, and what repeating it costs. */
  palette: {
    /** How many stamps a sheet keeps to. */
    stamps: 2,
    /** A stamp comes back at least this many times larger or smaller than its last use. */
    resize: 1.25,
    /** A candidate's novelty is scaled by this for the stamp used last, and for a like size. */
    repeat: 0.5,
    /** A stamp centred this close to a fold edge or the rim was hung on it. */
    onEdge: 1e-3,
    /** The seed the palette's hash of the sheet's first cut starts from. */
    seed: 0x811c9dc5,
  },
  /** The share of the starting sheet's area one cut may take at any stage: least and most. */
  share: [0.004, 0.06],
  /**
   * The arc: a sheet's progress is the larger of its cuts over `cuts` and the paper taken over
   * `taken`, held to 1. A stage ends at `until`; the `blend` of progress before that, its
   * share range, patch sizes and fill run smoothly into the next stage's, as do the kinds'
   * weights (each kind's own, in `KINDS`). `share` is what one cut takes of the sheet; `patch`
   * is a pattern patch's radius; `fill` is the most of the room where a cut is built that it
   * reaches over, so a later cut may be made to leave more paper round it.
   */
  arc: {
    cuts: 9,
    taken: 0.32,
    blend: 0.15,
    shape: {
      until: 0.4,
      share: [0.035, 0.06],
      patch: [0.1, 0.2],
      fill: 0.7,
    },
    detail: {
      until: 0.75,
      share: [0.01, 0.025],
      patch: [0.07, 0.14],
      fill: 0.7,
    },
    adorn: {
      until: 1,
      share: [0.004, 0.01],
      patch: [0.05, 0.1],
      fill: 0.4,
    },
  },
  /** A row: the stamp cut again beside one of the sheet's latest stamps, at the same size. */
  row: {
    /** How many of the sheet's latest stamps a row may carry on from. */
    back: 3,
    /** The paper left between two stamps of a row, as a multiple of the narrowest bridge. */
    gap: 1.5,
    /** Two sizes, or a distance and the row's step, this close are the same. */
    same: 1e-3,
  },
  /** What a cut must leave true of the paper. Shares are of the starting sheet. */
  guards: {
    /** The most that may fall only because it was cut loose, beyond what was drawn. */
    loose: 0.015,
    /** The least paper left after a cut. */
    floor: 0.5,
    /** A cut that leaves less paper than `from` is a finishing touch: it takes this share. */
    finishing: { from: 0.6, share: [0.01, 0.025] },
    /** The farthest paper point from the centre, as a share of the sheet's. */
    reach: 0.9,
    /** The share of the sheet's rim length that is still paper. */
    rim: 0.35,
    /** The narrowest bridge of paper a cut may leave beside it. */
    bridge: 0.02,
    /** A cut this close to an edge runs into it: no bridge lies between them. */
    touch: 2e-4,
    /** A neck beside a fold is one where the paper widens to this many times it on both sides. */
    neckRise: 1.5,
    /** A fallen piece under this share of the sheet is dust: an adorning cut may shed it. */
    speck: 1e-5,
    /**
     * A cut's clean-up may move an edge elsewhere on the paper by this much: a neck or a crossing
     * that was already narrow is not called narrower for it.
     */
    settle: 1e-5,
    /**
     * The same clean-up, read on the rim and the reach, as a share of the sheet's: it shifts the
     * corner where an older cut meets the rim, and the rim kept falls by up to 4.8e-4 for it
     * (the reach by 2e-6) over seeded runs on every order and starting shape. An adorning cut
     * is held to this, about twice the largest fall seen.
     */
    drift: 1e-3,
  },
  /** The calm map the candidates are aimed by (`calm.ts`). */
  calm: {
    /** About how many sample points an order's wedge gets. */
    points: 240,
    /** An outline segment this close to a fold edge or the sheet's rim is not a cut edge. */
    onSheet: 2e-4,
    /** The share of the on-paper points, calmest first, a target is drawn from. */
    calmShare: 1 / 3,
    /** Room is scaled by this at a recent cut's centre, back to 1 this far from it. */
    recentFloor: 0.4,
    recentReach: 0.25,
  },
  /** How many of the latest cuts, of any tool, count as recent. */
  recentCuts: 2,
  /**
   * A sheet gets at most this many cuts in its rim from Surprise (trims and stamps hung on the
   * rim, the person's own included): the silhouette is shaped once or twice, not nibbled.
   */
  rimCuts: 1,
  /** The part of a stamp hung on an edge that lies on the paper: the rest hangs off it. */
  hung: 0.5,
  /** A target this close to the bisector is moved onto it, so the cut mirrors onto itself. */
  bisectorSnap: 0.05,
  /** A stamp is sized to take its stage's share of the sheet, held to the room and to this. */
  stampMost: 0.2,
  /** A stamp the room holds below this size is not made: it would not read as a cut. */
  stampFloor: 0.04,
  /** Stamps are turned in steps of this many degrees. */
  stampStepDeg: 15,
  /** Notch depth, and its width as a multiple of the depth. */
  notchDepth: [0.04, 0.14],
  notchWidth: [0.9, 1.7],
  /**
   * A notch the room holds shallower than this is not made, and an open stroke that takes a
   * shorter piece of the rim than this is not read as a cut in the rim.
   */
  notchFloor: 0.03,
  /** The notch's first end starts this far past the edge, so the line cuts clean through. */
  overshoot: 0.015,
  /** A V notch or an arc notch: the share of notches that are arcs, and the arc's points. */
  arcShare: 0.4,
  arcPoints: 9,
  /** A rim trim runs this far along each side of the corner, and an arc bulges by this share. */
  trimReach: [0.1, 0.32],
  /** A trim runs along at most this share of a side, and is not made shorter than the floor. */
  trimSide: 0.6,
  trimFloor: 0.06,
  trimArcShare: 0.4,
  trimBulge: 0.18,
  /** Pattern density (held to what leaves the bridge between holes), and the guide's corners. */
  density: [0.4, 0.9],
  patchCorners: 40,
  /** A motif's densest lattice is measured on a patch this many hole spacings in radius. */
  probe: 3,
} as const;

/** One chosen cut: what to commit, and the line the interface draws on before it happens. */
export interface Surprise {
  source: CutSource;
  /** Paper-unit points of the line to stroke on (a ring when `closed`). */
  guide: Vec2[];
  closed: boolean;
  /** The kind of cut it is. */
  kind: SurpriseKind;
  /** The calm point it was aimed at. */
  target: Vec2;
}

export type Random = () => number;

/** The least and the most of the starting sheet one cut may take. */
export type ShareRange = readonly [least: number, most: number];

/** Where a sheet is on its arc: what the next cut is drawn from and held to. */
export interface Stage {
  /** Progress, 0 to 1. */
  readonly p: number;
  /** The kinds' weights, blended between the stages. */
  readonly weights: Readonly<Record<SurpriseKind, number>>;
  /** The share of the sheet one cut takes at this point of the arc. */
  readonly share: ShareRange;
  /** A pattern patch's radius. */
  readonly patch: readonly [number, number];
  /** The most of the room where a cut is built that it reaches over. */
  readonly fill: number;
  /** True in the last stage: a cut is then cosmetic by rule. */
  readonly adorning: boolean;
}

export const between = (
  random: Random,
  [lo, hi]: readonly [number, number] | readonly number[],
): number => lo! + (hi! - lo!) * random();
