// Decorations: fine work the app cuts for you, worked out from the paper as it is. First the
// paper's true edges and the contour that runs at a depth inside them; then the styles, each a
// row or a field of small units placed from those contours, and the guard rails every unit has
// to pass before it is cut.
//
// A fold edge is not an edge of the snowflake. The true edges are found from what is not paper:
// the wedge's surroundings less the paper are the voids, and each void is the outside (it reaches
// past the sheet) or a window (it unfolds into a hole). A void meets only its own mirror images
// across a fold, so the split made in the wedge holds for the whole flake.
//
// The contour at a depth is the edge of the voids grown by that depth, with round corners. The
// voids are laid beside their mirror images first, so the contour crosses a fold as it would on
// the open flake and the fold lines never appear in it. Near the center every wedge is close to
// every other, so the part of the voids within reach of the center is laid in all the other
// wedges too.
//
// Everything is a pure function of the plan, the paper, what was asked for and the numbers in
// `DECOR`.
//
// `DECOR` AND `DECOR_STYLES` ARE A FILE FORMAT. A saved flake stores what a
// decoration was asked to be (style, where, amount, depth), never its holes: they are worked out
// again from the paper by these numbers every time it is opened. A changed number here moves the
// contours and the units, and with them every decoration on every saved flake and link. Do not
// edit a number, a curve or the order of the style list once flakes have been shared; add a new
// number, or a new style at the end of the list, beside the old one. The lists of places
// (`DECOR_PLACES`) and lattices (`DECOR_LATTICES`) are format in the same way: a link stores a
// style, a place and a lattice each as its index.
//
// The depths and places in `DECOR_STYLE` are not: they are what the tools offer, and may change
// inside what the format holds (`FORMAT_LIMITS.decor`), which is what `decorate` goes by. So a
// decoration made at a depth or a place no longer offered is still cut as it was. The `shelf` in
// that table is format all the same: it decides which cap holds, whether the edge guards run and
// whether a border may be thinned (`isStrung`), so changing it changes the holes.
//
// What else shapes the holes, and so is format too:
// - Rounding. A contour's points are whole grid units (`GRID`). A size worked out from an amount,
//   a unit's center and a slit's two ends are rounded to `DECOR.grid` steps a paper unit (the
//   document's length grid) before anything is built from them. A value half way between two
//   steps, or within `DECOR.tie` of half way, goes up: many places are half way by plain
//   arithmetic (a dot of the honeycomb at six points stands on a whole number of quarter steps),
//   and the last bit of a product must not be what decides them.
// - Angles. No sine, cosine or tangent comes from the engine's own functions, which differ from
//   one browser to the next in the last bit. `turn` works them out from sums, products and
//   quotients alone, which every engine does alike: the fold's direction, the mirror images, the
//   corners of every round hole.
// - Counts. A row's count is the whole number of pitches in the contour's length, both in whole
//   `DECOR.grid` steps; the units then stand evenly, at the pitch or wider, never crowded.
// - Anchors and order. A contour that closes inside the wedge starts at its point farthest from
//   the center (the larger x, then the larger y, between equals) and runs counter-clockwise; one
//   that runs from fold to fold starts at its end with the smaller x (then y). Contours are taken
//   in the order of those first points. A closed row has a unit on its first point; a row from
//   fold to fold has half a gap at each end, so a whole gap lies on the fold. A row of bites out
//   of the rim is the one exception: it has a bite on each fold, half of it in the wedge, so no
//   sliver of rim is left standing on a fold between a bite and its mirror image. Units are
//   judged in that order, and one that fails a guard is left out without moving the others.
// - Rings of beads and Rays, the two fills that stand on no lattice. A circle of beads is wanted
//   at each distance of `DECOR.rings.at` in turn and slides from there a step at a time, inward
//   first, to the first place where enough of its beads fit; across the wedge it holds a whole
//   number of pitches with half a gap at each fold. A ray's dots stand a spacing apart from the
//   center out, on both fold lines together or on neither.
// - A fill's lattice. Rows run square to fold B, a row gap apart from the center out, each from
//   fold B to fold A. Row k holds a whole number of half steps, the nearest to its length, and
//   its dots stand every second half step: from fold B itself when k is even, from half a step
//   off it when k is odd. So both fold lines are mirror lines of the lattice at every number of
//   points, a dot on a fold is a whole dot, and the last dot of a row is either on fold A or
//   half a step short of it.
// - Easing. A decoration over its share of the sheet is worked out again at an amount lower by
//   `DECOR.ease`, as often as it takes; an edge treatment that would harm the flake is tried at
//   the shares of its depth in `DECOR.scallops.tries`. A decoration's share is what cutting it
//   takes from the paper, the clean-up after the cut included: an edge treatment is always
//   measured on a cut copy, anything else when its holes come within `DECOR.capNear` of the cap.
//   A border of small outlines that is over its share even at amount 0 is not refused there: its
//   units are set `DECOR.row.thin` pitches apart, each in turn, and the first row that fits is
//   cut. So on a paper with a great length of edge such a border is the same thin row at every
//   amount, and it is refused only when the widest of those is still too much.
// - Edge treatments other than Scallops. Units stand along the rim as a row's units do, with
//   half a unit's room at each fold, so the units of a row that tiles (Pinking, Picots) meet
//   their mirror images on the fold line and a tooth or a knob stands there. A unit is a fixed outline laid on the rim by the direction from one of its ends to the
//   other, and a tiling unit is as wide as its share of the stretch.
// - Borders of small outlines (every border after Beads and Echo). A unit is a fixed outline,
//   u along the line and v toward the edge the line follows, laid at its place on the contour
//   by the direction from the contour's point half the unit's length before the place to the one
//   half its length after, both on the rounding grid. Which side the edge lies is the side whose
//   point `DECOR.row.probe` off the line is nearer a true edge, the left between equals. A unit
//   is cut where its outline, on the grid, keeps a bridge and `DECOR.row.spare` from every true
//   edge and every unit before it, and half of that from both fold lines. Eyelets come in
//   threes: a row of three or more holds a whole number of threes, the large one first in a
//   closed row and second from each fold in a row from fold to fold, so the threes run on
//   across a fold. Leaves stand to the edge's side and away from it in turn.
// - The voids are grown one at a time and joined afterward (`grown`), for every contour and every
//   keep-out alike; a mirror image holds only the voids within reach of its fold line and
//   `DECOR.row.beside`. A void with a crumb of paper in it is grown with its own crumbs, and more
//   grown outlines than `DECOR.joinAtOnce.from` are joined a few at a time.
// - A row of a stamp takes its unit from the stamp's own outline (`stamps.ts`), first rounded to
//   `DECOR.stamps.fine` steps of its unit square, its top toward the edge. Nothing else is kept
//   for a stamp here, so a stamp added to the end of the stamp list has its row at once.
// - Lengths are square roots of sums of squares (`hypot` from `geom/vec.ts`), and the polygon
//   library works in whole numbers, so every engine places the same units. What is left to the
//   engine is inside the polygon library: the corners of its round joins, which it rounds to
//   whole grid units itself.
//
// What does not shape the holes: the work kept for a paper (`DECOR_KEPT`). A contour, a grown
// outline and the paper's own wholeness are each a pure function of the paper and a few numbers,
// so they are worked out once and kept beside the paper's true edges, for the next easing step,
// the next depth tried and the next decoration asked of the same paper. What is kept is exactly
// what would have been worked out again.

import {
  ClipType,
  Clipper64,
  EndType,
  FillRule,
  JoinType,
  PolyTree64,
  type PolyPath64,
  area as ringArea,
  booleanOpWithPolyTree,
  inflatePaths,
  intersect,
  union,
} from 'clipper2-ts';
import { hypot } from './geom/vec.ts';
import {
  GRID,
  MIN_PIECE_AREA,
  ON_EDGE,
  applyCut,
  containsPoint,
  pieces,
  regionArea,
  sheetRegion,
  type CutOutcome,
  type GridPoint,
  type Region,
  type Ring,
} from './paper.ts';
import { FORMAT_LIMITS } from './formatLimits.ts';
import type { Patch } from './patterns.ts';
import { STAMP_IDS, stampOutline, type StampId } from './stamps.ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';

/** A size that follows the amount: its value at amount 0 and at amount 1, straight between. */
export type Curve = readonly [number, number];

/** The numbers decorations are worked out by. */
export interface DecorNumbers {
  /** How far a round corner of a contour may stray from a true arc. */
  readonly arc: number;
  /** How far from the center the wedge's surroundings are taken: beyond any sheet. */
  readonly reach: number;
  /** A void with a point farther than this from the center is the outside. */
  readonly beyond: number;
  /** The center's reach is widened by this share, so nothing at its edge is missed. */
  readonly centreSlack: number;
  /** Sides of the many-sided disc the voids near the center are gathered with. */
  readonly centreSides: number;
  /** A wedge and its two mirror images: with more layers than this, the center needs the rest. */
  readonly beside: number;
  /** A stretch of contour shorter than this is dropped. */
  readonly shortest: number;
  /** The corner limit handed to the polygon library; round corners take no notice of it. */
  readonly miter: number;
  /**
   * The paper's mirror images are widened by this many times the grid's on-edge margin before
   * the thin-neck test, so they join the paper across the fold lines.
   */
  readonly lap: number;
  /**
   * Up to `from` grown outlines are joined in one call; more of them `of` at a time, in the order
   * they come, until that many are left.
   */
  readonly joinAtOnce: { readonly from: number; readonly of: number };
  /**
   * An outline of more than `from` corners is grown `of` corners at a time: grown whole, its round
   * corners all cross one another within the depth, which costs the square of their number.
   */
  readonly growAtOnce: { readonly from: number; readonly of: number };
  /** The least and the greatest depth a contour is worked out at; outside them there is none. */
  readonly depths: readonly [number, number];
  /** Sizes and places are rounded to this many steps a paper unit: the document's length grid. */
  readonly grid: number;
  /**
   * A value this near half way between two whole numbers, in steps or in grid units, is half way
   * and is rounded up. Far above what arithmetic loses, far below a step.
   */
  readonly tie: number;
  /** Terms of the series a sine or cosine is summed from: more than a double can tell apart. */
  readonly terms: number;
  /** Paper always left between a unit and any true edge, and between two units. */
  readonly bridge: number;
  /** The most of the sheet one decoration may take, and one edge treatment. */
  readonly cap: number;
  readonly edgeCap: number;
  /**
   * Holes that come this near their cap, as a share of the sheet, are measured again on a cut
   * copy of the paper: the clean-up after a cut can take a hair more than the holes themselves.
   */
  readonly capNear: number;
  /** A decoration over its cap is worked out again with its amount lowered by this, until it fits. */
  readonly ease: number;
  /** Beads: a row of round holes. */
  readonly beads: {
    readonly sides: number;
    readonly radius: Curve;
    /** Paper between two beads, along the contour. */
    readonly gap: Curve;
  };
  /** Scallops: half-round bites out of the rim, their radius the depth asked for. */
  readonly scallops: {
    readonly sides: number;
    /** Rim left standing between two bites. */
    readonly land: Curve;
    /** The bites are centered on the contour this far inside the rim. */
    readonly skin: number;
    /**
     * Where the paper holds the lesser part of the circle about a bite, the chord between the
     * circle's two crossings of the rim is at least this many radii: no bite on a point's tip.
     */
    readonly chord: number;
    /**
     * When the middle of the two crossings is nearer the bite's center than this many grid units,
     * the crossings face each other and the paper has half the circle.
     */
    readonly facing: number;
    /** The shares of the depth tried in turn when a row of bites would harm the flake. */
    readonly tries: readonly number[];
    /**
     * The shares on a paper of more corners than `over`, the first that holds. Each try cuts and
     * cleans the whole paper, so its cost goes by the tries times the corners.
     */
    readonly fewer: readonly { readonly over: number; readonly tries: readonly number[] }[];
  };
  /** What the edge treatments after Scallops share. */
  readonly edge: {
    /** A unit reaches this far out past the contour it stands on, so the rim there is cut clean. */
    readonly over: number;
    /** Which side of the contour is paper is asked this far to either side of it. */
    readonly probe: number;
    /**
     * A part of the paper this small, in paper units squared, still counts when a row is asked
     * whether it leaves anything hanging by less than a bridge.
     */
    readonly speck: number;
    /** The shares of a bridge the paper is shrunk by for that question. */
    readonly shrinks: readonly number[];
  };
  /** Pinking: a zigzag of V notches, tooth to tooth. */
  readonly pinking: {
    /** From one tooth to the next, along the rim. */
    readonly pitch: Curve;
    /**
     * Two notches leave no tooth between them where the rim turns toward the paper by more than
     * the angle with this sine.
     */
    readonly corner: number;
  };
  /** Fringe: thin slits square to the rim. */
  readonly fringe: {
    readonly width: number;
    readonly pitch: Curve;
  };
  /** Picots: the rim trimmed back by the depth, round knobs left standing. */
  readonly picots: {
    /** Corners of a knob's whole circle. */
    readonly sides: number;
    /** A knob's radius as a share of the depth. */
    readonly knob: number;
    /** Trimmed rim between two knobs. */
    readonly space: Curve;
    /** As Pinking's: past this turn no knob is left standing on the corner. */
    readonly corner: number;
  };
  /** What the borders made of small outlines share. */
  readonly row: {
    /** Paper a unit keeps beyond the bridge, so that rounding to the grid cannot bring it under. */
    readonly spare: number;
    /** Which side of the line the edge lies is asked this far to either side of it. */
    readonly probe: number;
    /**
     * A void is grown in a mirror image too when it comes within the depth and this of that
     * image's fold line: one farther off cannot reach the wedge from there.
     */
    readonly beside: number;
    /**
     * Where a row at the least amount still takes more than its share, its units are set this
     * many pitches apart instead, each in turn until the row fits.
     */
    readonly thin: readonly number[];
  };
  /** Eyelets: round holes, one in every `every` larger. */
  readonly eyelets: {
    readonly sides: number;
    readonly small: Curve;
    readonly large: Curve;
    readonly every: number;
    /** Paper between a small hole and a large one, along the line. */
    readonly gap: Curve;
  };
  /** Stitches: short straight dashes end to end. */
  readonly stitches: {
    readonly width: number;
    readonly dash: Curve;
    readonly gap: Curve;
  };
  /** Teardrops: drops with their points toward the edge. */
  readonly teardrops: {
    /** Corners of a drop. */
    readonly sides: number;
    /** From the point to the round end. */
    readonly long: Curve;
    /** How far a drop swells to either side, as a share of its length. */
    readonly wide: number;
    readonly gap: Curve;
  };
  /** Leaves: pointed leaves leaning along the line, to its two sides in turn. */
  readonly leaves: {
    /** Corners along each side of a leaf. */
    readonly sides: number;
    readonly long: Curve;
    /** How far each side swells, as a share of the length. */
    readonly bulge: number;
    /** The lean off the line: this many parts of a whole turn cut in that many. */
    readonly lean: readonly [number, number];
    readonly gap: Curve;
  };
  /** Ladder: thin slits square to the line, rungs of paper between. */
  readonly ladder: {
    readonly width: number;
    /** A slit's length, across the line. */
    readonly long: Curve;
    readonly rung: Curve;
  };
  /** A row of a stamp: any stamp's outline as the unit. */
  readonly stamps: {
    /** The stamp's unit square on the paper. */
    readonly size: Curve;
    readonly gap: Curve;
    /** A stamp's outline is rounded to this many steps of its unit square before it is sized. */
    readonly fine: number;
  };
  /** Echo: broken lines of slits parallel to the edge. */
  readonly echo: {
    readonly width: number;
    /** A slit's length and the paper between two slits, along the contour. */
    readonly dash: Curve;
    readonly gap: Curve;
    /** From one line to the next, and the most lines. */
    readonly step: number;
    readonly lines: number;
    /** A slit cut short by a guard is kept when it is still this long. */
    readonly shortest: number;
    /** Two slits are told apart by points along their middles this far apart, with this to spare. */
    readonly sample: number;
    readonly slack: number;
    /**
     * A slit bends back beside itself when two of its points come within a width and a bridge
     * of each other though they are more than this many times that far apart along it.
     */
    readonly bend: number;
  };
  /** Graded fill: dots on a lattice, small beside the edges and full in the open. */
  readonly graded: {
    readonly sides: number;
    /** From a dot to its nearest neighbors. */
    readonly spacing: Curve;
    /**
     * Each lattice as shares of the spacing: from one row to the next, and from dot to dot along
     * a row. Rows are staggered, so the first pair is a honeycomb and the second a square lattice
     * seen corner on.
     */
    readonly lattices: Record<FillLattice, readonly [number, number]>;
    /** No row farther than this from the center: beyond any sheet. */
    readonly rows: number;
    /** A dot's full radius. */
    readonly radius: Curve;
    /** A dot beside an edge is this share of full size. */
    readonly least: number;
    /** No dot nearer a true edge than this; full size from `full` on, or from the most open place. */
    readonly margin: number;
    readonly full: number;
    /** The grading is spread over at least this much distance. */
    readonly span: number;
    /**
     * A place on a fold line is asked about this share of the margin inside the wedge, where
     * whether it is paper is plain.
     */
    readonly inside: number;
  };
  /** Rings of beads: round holes on circles about the center. */
  readonly rings: {
    readonly sides: number;
    readonly radius: Curve;
    /** Paper between two beads, along the circle. */
    readonly gap: Curve;
    /** Where the circles are wanted, as distances from the center, in the order they are taken. */
    readonly at: readonly number[];
    /** A circle is tried this far to either side of where it is wanted, a `step` at a time. */
    readonly slide: number;
    readonly step: number;
    /** A circle is cut when at least this share of its places can hold a bead. */
    readonly whole: number;
  };
  /** Rays: graded dots along both fold lines and up the middle of the wedge. */
  readonly rays: {
    readonly sides: number;
    /** From one dot to the next, along a ray. */
    readonly spacing: Curve;
    /** A dot's full radius. */
    readonly radius: Curve;
    /** The middle line is laid only on a sheet folded into this many wedges or fewer. */
    readonly middle: number;
  };
}

export const DECOR: DecorNumbers = {
  arc: 0.0004,
  reach: 1.5,
  beyond: 1.25,
  centreSlack: 0.05,
  centreSides: 24,
  beside: 3,
  shortest: 0.002,
  miter: 2,
  lap: 2,
  joinAtOnce: { from: 300, of: 40 },
  growAtOnce: { from: 400, of: 16 },
  depths: [0.0005, 0.25],
  grid: 16384,
  tie: 1 / 1048576,
  terms: 9,
  bridge: 0.01,
  cap: 0.04,
  edgeCap: 0.05,
  capNear: 0.002,
  ease: 0.125,
  beads: { sides: 14, radius: [0.006, 0.016], gap: [0.04, 0.016] },
  scallops: {
    sides: 24,
    land: [0.04, 0.008],
    skin: 0.001,
    chord: 1.6,
    facing: 1,
    tries: [1, 0.5, 0.25],
    fewer: [
      { over: 11_000, tries: [1] },
      { over: 6000, tries: [1, 0.5] },
    ],
  },
  edge: { over: 0.004, probe: 0.0005, speck: 1e-6, shrinks: [0.5, 0.45, 0.4] },
  pinking: { pitch: [0.08, 0.04], corner: 0.9 },
  fringe: { width: 0.006, pitch: [0.04, 0.02] },
  picots: { sides: 24, knob: 2 / 3, space: [0.05, 0.016], corner: 0.6 },
  row: { spare: 0.0001, probe: 0.004, beside: 0.001, thin: [1.5, 2, 3, 4, 6, 8] },
  eyelets: {
    sides: 14,
    small: [0.005, 0.009],
    large: [0.008, 0.015],
    every: 3,
    gap: [0.03, 0.013],
  },
  stitches: { width: 0.007, dash: [0.018, 0.034], gap: [0.026, 0.013] },
  teardrops: { sides: 20, long: [0.02, 0.035], wide: 0.38, gap: [0.03, 0.013] },
  leaves: { sides: 8, long: [0.022, 0.034], bulge: 0.24, lean: [1, 16], gap: [0.016, 0.012] },
  ladder: { width: 0.006, long: [0.016, 0.028], rung: [0.022, 0.013] },
  stamps: { size: [0.02, 0.035], gap: [0.026, 0.013], fine: 65536 },
  echo: {
    width: 0.006,
    dash: [0.03, 0.06],
    gap: [0.04, 0.02],
    step: 0.025,
    lines: 3,
    shortest: 0.02,
    sample: 0.003,
    slack: 0.0005,
    bend: 2,
  },
  graded: {
    sides: 14,
    spacing: [0.085, 0.05],
    lattices: { honeycomb: [Math.sqrt(3) / 2, 1], dots: [Math.SQRT1_2, Math.SQRT2] },
    rows: 1.25,
    radius: [0.0045, 0.0095],
    least: 0.4,
    margin: 0.02,
    full: 0.1,
    span: 0.04,
    inside: 0.5,
  },
  rings: {
    sides: 14,
    radius: [0.006, 0.013],
    gap: [0.034, 0.016],
    at: [0.5, 0.32, 0.68],
    slide: 0.08,
    step: 0.02,
    whole: 0.6,
  },
  rays: { sides: 14, spacing: [0.065, 0.045], radius: [0.006, 0.012], middle: 8 },
};

/**
 * Every style, in a fixed order. A saved flake stores a style as its index here, so this list is
 * a file format: append only, never reorder or remove.
 */
export const DECOR_STYLES = [
  'beads',
  'scallops',
  'echo',
  'graded',
  'pinking',
  'fringe',
  'picots',
  'eyelets',
  'stitches',
  'teardrops',
  'leaves',
  'ladder',
  'stamps',
  'rings',
  'rays',
] as const;
export type DecorStyle = (typeof DECOR_STYLES)[number];

/**
 * Every place a decoration can be asked for, in a fixed order: along true edges, or over the open
 * paper away from them. A share link stores a place as its index here, so this list is a file
 * format: append only, never reorder or remove.
 */
export const DECOR_PLACES = ['rim', 'windows', 'all', 'open'] as const;
export type Place = (typeof DECOR_PLACES)[number];

/** What a border of small outlines may be asked for: any true edge, at the depths Beads has. */
const BORDER = {
  shelf: 'borders',
  places: ['rim', 'windows', 'all'],
  depth: [0.03, 0.09, 0.05],
  amount: 0.5,
} as const;

/** What a fill may be asked for: the open paper, and no depth. */
const FILL = { shelf: 'fills', places: ['open'], depth: [0, 0, 0], amount: 0.5 } as const;

/**
 * What the tools offer of each style: its shelf, where it goes, its depths (least, greatest,
 * usual), its usual amount. Never more than `FORMAT_LIMITS.decor` holds.
 */
export const DECOR_STYLE: Record<
  DecorStyle,
  {
    readonly shelf: 'edges' | 'borders' | 'fills';
    readonly places: readonly Place[];
    readonly depth: readonly [number, number, number];
    readonly amount: number;
  }
> = {
  beads: {
    shelf: 'borders',
    places: ['rim', 'windows', 'all'],
    depth: [0.03, 0.09, 0.05],
    amount: 0.5,
  },
  scallops: { shelf: 'edges', places: ['rim'], depth: [0.02, 0.06, 0.035], amount: 0.5 },
  echo: {
    shelf: 'borders',
    places: ['rim', 'windows', 'all'],
    depth: [0.03, 0.09, 0.03],
    amount: 0.5,
  },
  graded: { shelf: 'fills', places: ['open'], depth: [0, 0, 0], amount: 0.5 },
  pinking: { shelf: 'edges', places: ['rim'], depth: [0.02, 0.06, 0.03], amount: 0.5 },
  fringe: { shelf: 'edges', places: ['rim'], depth: [0.02, 0.06, 0.04], amount: 0.5 },
  picots: { shelf: 'edges', places: ['rim'], depth: [0.02, 0.06, 0.025], amount: 0.5 },
  eyelets: BORDER,
  stitches: BORDER,
  teardrops: BORDER,
  leaves: BORDER,
  ladder: BORDER,
  stamps: BORDER,
  rings: FILL,
  rays: FILL,
};

/** True for the style whose unit is a stamp: only such a style's source names one. */
export const takesStamp = (style: DecorStyle): boolean => style === 'stamps';

/** Which true edges a decoration follows. */
export type Where = Exclude<Place, 'open'>;

/** What is not paper in and around the wedge, split by what it unfolds into. */
export interface TrueEdges {
  readonly plan: FoldPlan;
  /** The void that reaches past the sheet: its edge is the flake's outer outline. */
  readonly outside: Region;
  /** The voids that unfold into holes. */
  readonly windows: Region;
}

/** One stretch of a contour inside the wedge. */
export interface Contour {
  /** In paper units. A closed contour does not repeat its first point. */
  readonly points: Vec2[];
  /** True when it closes on itself inside the wedge; otherwise it runs from edge to edge. */
  readonly closed: boolean;
  readonly length: number;
}

/** A number times itself: a product, which every engine works out alike, never a power. */
const squared = (v: number): number => v * v;

/** The nearest whole number; half way, or within `tie` of it, goes up. `+ 0` turns -0 into 0. */
const nearest = (v: number, numbers: DecorNumbers): number => Math.floor(v + 0.5 + numbers.tie) + 0;

const onGrid = (x: number, y: number, numbers: DecorNumbers): GridPoint => ({
  x: nearest(x, numbers),
  y: nearest(y, numbers),
});

/**
 * The cosine and sine of `i` parts in `sides` of a whole turn, from sums, products and quotients
 * only, so every engine gives the same two numbers. The angle is brought into the first eighth of
 * a turn by whole numbers (a quarter turn is 0 and 1 exactly), then each is summed from its
 * series, which at an eighth of a turn is past a double's last bit after `terms` terms.
 */
export function turn(
  i: number,
  sides: number,
  numbers: DecorNumbers = DECOR,
): readonly [number, number] {
  const part = (((8 * i) % (8 * sides)) + 8 * sides) % (8 * sides);
  const eighth = Math.floor(part / sides);
  const over = part - eighth * sides;
  // An odd eighth is measured back from its far end.
  const angle = ((eighth % 2 === 1 ? sides - over : over) / sides) * (Math.PI / 4);
  const square = angle * angle;
  let c = 1;
  let s = 1;
  for (let k = numbers.terms; k >= 1; k--) {
    c = 1 - (square / ((2 * k - 1) * (2 * k))) * c;
    s = 1 - (square / (2 * k * (2 * k + 1))) * s;
  }
  s *= angle;
  switch (eighth) {
    case 0:
      return [c, s];
    case 1:
      return [s, c];
    case 2:
      return [-s + 0, c];
    case 3:
      return [-c, s];
    case 4:
      return [-c, -s + 0];
    case 5:
      return [-s, -c];
    case 6:
      return [s, -c];
    default:
      return [c, -s];
  }
}

/** The fold's angles: fold A is the x axis, fold B stands the wedge angle from it. */
interface Fold {
  /** Fold B's direction. */
  readonly cos: number;
  readonly sin: number;
  readonly tan: number;
  /** The wedge's middle line. */
  readonly halfCos: number;
  readonly halfSin: number;
}

/** The wedge angle is one part in `layers` of a whole turn. */
function foldOf(plan: FoldPlan, numbers: DecorNumbers): Fold {
  const [cos, sin] = turn(1, plan.layers, numbers);
  const [halfCos, halfSin] = turn(1, 2 * plan.layers, numbers);
  return { cos, sin, tan: sin / cos, halfCos, halfSin };
}

/**
 * The flat sheet's symmetry that lays wedge 0 on wedge k, as [a, b, c, d] with
 * (x, y) → (a·x + c·y, b·x + d·y). Odd wedges are mirror images: reflect in the x axis, then turn.
 */
function image(
  plan: FoldPlan,
  k: number,
  numbers: DecorNumbers,
): readonly [number, number, number, number] {
  const odd = k % 2 === 1;
  const [c, s] = turn(odd ? k + 1 : k, plan.layers, numbers);
  return odd ? [c, s, s, -c] : [c, s, -s, c];
}

/** The wedge's surroundings: its sector out to `reach`, kept just clear of both fold lines. */
function sector(plan: FoldPlan, numbers: DecorNumbers): Ring {
  // Paper that touches a fold line may stop a few grid units short of it. Standing clear by the
  // same margin keeps that from reading as a void along the fold.
  const clear = ON_EDGE;
  const far = numbers.reach * GRID;
  const { cos: cb, sin: sb, halfCos, halfSin } = foldOf(plan, numbers);
  const tip = clear / halfSin;
  return [
    onGrid(tip * halfCos, tip * halfSin, numbers),
    onGrid(far, clear, numbers),
    onGrid(far * cb + clear * sb, far * sb - clear * cb, numbers),
  ];
}

/** The paper's true edges, as the voids they bound. Worked out once per paper. */
export function trueEdges(plan: FoldPlan, paper: Region, numbers: DecorNumbers = DECOR): TrueEdges {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(
    ClipType.Difference,
    [sector(plan, numbers)],
    paper,
    tree,
    FillRule.NonZero,
  );
  const beyond = squared(numbers.beyond * GRID);
  const outside: Region = [];
  const windows: Region = [];
  const visit = (node: PolyPath64): void => {
    for (let i = 0; i < node.count; i++) {
      const outer = node.child(i);
      const rings: Region = [outer.polygon!];
      for (let h = 0; h < outer.count; h++) {
        const hole = outer.child(h);
        rings.push(hole.polygon!);
        visit(hole);
      }
      if (regionArea(rings) < MIN_PIECE_AREA) continue;
      const past = rings[0]!.some((p) => p.x * p.x + p.y * p.y > beyond);
      (past ? outside : windows).push(...rings);
    }
  };
  visit(tree as unknown as PolyPath64);
  return { plan, outside, windows };
}

/** A region as it lies in wedge k of the open sheet. */
function copyTo(plan: FoldPlan, region: Region, k: number, numbers: DecorNumbers): Region {
  const [a, b, c, d] = image(plan, k, numbers);
  const odd = k % 2 === 1;
  return region.map((ring) => {
    const moved = ring.map((p) => onGrid(a * p.x + c * p.y, b * p.x + d * p.y, numbers));
    // A mirror image runs the other way round: turn it back, for the non-zero fill.
    return odd ? moved.toReversed() : moved;
  });
}

/** True when some edge of the region comes within `radius` (grid units) of the center. */
function nearCentre(region: Region, radius: number): boolean {
  const r2 = radius * radius;
  for (const ring of region) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p = ring[j]!;
      const q = ring[i]!;
      const vx = q.x - p.x;
      const vy = q.y - p.y;
      const l2 = vx * vx + vy * vy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, -(p.x * vx + p.y * vy) / l2)) : 0;
      const x = p.x + vx * t;
      const y = p.y + vy * t;
      if (x * x + y * y < r2) return true;
    }
  }
  return false;
}

/**
 * The voids as they stand around the wedge on the open flake, as far as anything within `depth`
 * of the wedge can tell: the wedge's own, its two mirror images, and for the other wedges the
 * part near enough to the center to matter. With `beside`, a mirror image holds only the rings
 * that come within that of its fold line.
 */
function around(
  plan: FoldPlan,
  voids: Region,
  depth: number,
  numbers: DecorNumbers,
  beside?: number,
): Region {
  let byA = voids;
  let byB = voids;
  if (beside !== undefined) {
    const { cos, sin } = foldOf(plan, numbers);
    const near = beside * GRID;
    // The corner of a ring nearest a line is the ring's nearest point to it.
    byA = voids.filter((ring) => ring.some((p) => p.y <= near));
    byB = voids.filter((ring) => ring.some((p) => p.x * sin - p.y * cos <= near));
  }
  // Wedge 1 is the mirror image in fold B, the last wedge the one in fold A.
  const out: Region = [
    ...voids,
    ...copyTo(plan, byB, 1, numbers),
    ...copyTo(plan, byA, plan.layers - 1, numbers),
  ];
  // A point of a wedge two or more away is no nearer than its distance from the center times
  // sin ω, so only what lies inside depth / sin ω of the center can reach this wedge.
  const radius = (depth / foldOf(plan, numbers).sin) * (1 + numbers.centreSlack) * GRID;
  if (plan.layers > numbers.beside && nearCentre(voids, radius)) {
    const sides = numbers.centreSides;
    // Half a side's turn: the disc's corners stand this much farther out than its sides.
    const corner = radius / turn(1, 2 * sides, numbers)[0];
    const disc: Ring = Array.from({ length: sides }, (_, i) => {
      const [c, s] = turn(i, sides, numbers);
      return onGrid(corner * c, corner * s, numbers);
    });
    const core = intersect(voids, [disc], FillRule.NonZero);
    for (let k = 2; k <= plan.layers - 2; k++) out.push(...copyTo(plan, core, k, numbers));
  }
  return out;
}

/** The voids one by one, each an outer ring and the holes that follow it, as `trueEdges` lists them. */
function withHoles(voids: Region): Region[] {
  const out: Region[] = [];
  for (const ring of voids) {
    if (out.length > 0 && ringArea(ring) < 0) out[out.length - 1]!.push(ring);
    else out.push([ring]);
  }
  return out;
}

/**
 * The voids grown by `depth` all round, with round corners. `reach` is how far from the wedge
 * the result will be asked about, when that is farther than the depth.
 *
 * It is worked out a void at a time: each ring is grown alone and the grown rings are joined in
 * one call afterward, and a void too far from a fold to be met from its mirror image is left
 * out of that image. Growing many windows in one call costs the library every crossing of every
 * raw outline with every other: seconds on a paper that wears rows of a many-pointed stamp, or a
 * pattern and one fine line. A void with a hole in it (a crumb of paper left standing in a window)
 * cannot be grown ring by ring, so on such a paper each void is grown with its own holes and its
 * own images. How it is done is part of the file format: another way moves points, most by a grid
 * unit or so.
 */
function grown(
  plan: FoldPlan,
  voids: Region,
  depth: number,
  numbers: DecorNumbers,
  reach: number = depth,
): Region {
  if (voids.length === 0) return [];
  const grow = (region: Region): Region => {
    const inflate = (paths: Region, end: EndType): Region =>
      inflatePaths(paths, depth * GRID, JoinType.Round, end, numbers.miter, numbers.arc * GRID);
    const { from, of } = numbers.growAtOnce;
    const ofBands = numbers.joinAtOnce.of;
    if (region.reduce((sum, ring) => sum + ring.length, 0) <= from)
      return inflate(region, EndType.Polygon);
    // What lies within the depth of an outline, a stretch at a time, and the void itself.
    const bands: Region[] = [region];
    for (const ring of region)
      for (let i = 0; i < ring.length; i += of) {
        const stretch = ring.slice(i, i + of + 1);
        if (i + of >= ring.length) stretch.push(ring[0]!);
        bands.push(inflate([stretch], EndType.Round));
      }
    return joinOutlines(bands, { ...numbers, joinAtOnce: { from: ofBands, of: ofBands } });
  };
  const parts: Region[] = [];
  const beside = reach + numbers.row.beside;
  if (voids.some((ring) => ringArea(ring) < 0)) {
    for (const one of withHoles(voids)) parts.push(grow(around(plan, one, reach, numbers, beside)));
  } else {
    for (const ring of around(plan, voids, reach, numbers, beside)) parts.push(grow([ring]));
  }
  return joinOutlines(parts, numbers);
}

/**
 * Grown outlines joined into one region. Outlines that lie over one another cost the library
 * every crossing of each with each, so more than `joinAtOnce.from` of them are joined `of` at a
 * time, each with its own holes, and what comes of that is joined again. Where that begins is part
 * of the file format.
 */
function joinOutlines(parts: readonly Region[], numbers: DecorNumbers): Region {
  const { from, of } = numbers.joinAtOnce;
  if (parts.length <= from) return union(parts.flat(), FillRule.Positive);
  const next: Region[] = [];
  for (let i = 0; i < parts.length; i += of)
    next.push(union(parts.slice(i, i + of).flat(), FillRule.Positive));
  return joinOutlines(next, numbers);
}

/**
 * How much is kept for one paper: this many sets of contours and this many grown outlines, the
 * oldest dropped first. Not part of the file format: it changes how long a decoration takes and
 * never which holes it cuts.
 */
export const DECOR_KEPT = { most: 16 } as const;

/** The work kept for one paper, beside its true edges. */
interface Kept {
  readonly numbers: DecorNumbers;
  /** Contours by where and depth. */
  readonly lines: Map<string, Line[]>;
  /** Grown voids by which voids, depth and reach. */
  readonly outlines: Map<string, Region>;
  /** How whole the paper is before a cut, and the paper that was measured. */
  whole?: { readonly paper: Region; readonly hold: number; readonly thin: number[] };
  /** What was laid out on a paper, by request. */
  readonly rows: WeakMap<Region, Map<string, Row>>;
  /** A paper joined to its mirror images, and shrunk by each amount asked so far. */
  readonly shrunk: WeakMap<Region, { readonly whole: Region; readonly by: Map<number, Region> }>;
}

const KEPT = new WeakMap<TrueEdges, Kept>();

/** What is kept for these edges, started afresh when the numbers are not the ones it was made by. */
function keptFor(edges: TrueEdges, numbers: DecorNumbers): Kept {
  const had = KEPT.get(edges);
  if (had && had.numbers === numbers) return had;
  const made: Kept = {
    numbers,
    lines: new Map(),
    outlines: new Map(),
    rows: new WeakMap(),
    shrunk: new WeakMap(),
  };
  KEPT.set(edges, made);
  return made;
}

/** The value kept under a key, worked out and kept when it is not there yet. */
function keep<K, T>(kept: Map<K, T>, key: K, make: () => T): T {
  const had = kept.get(key);
  if (had !== undefined) return had;
  const made = make();
  if (kept.size >= DECOR_KEPT.most)
    for (const oldest of kept.keys()) {
      kept.delete(oldest);
      break;
    }
  kept.set(key, made);
  return made;
}

const voidsOf = (edges: TrueEdges, where: Where): Region =>
  where === 'rim'
    ? edges.outside
    : where === 'windows'
      ? edges.windows
      : [...edges.outside, ...edges.windows];

/** True when two grid points are the same point: whole numbers, so compared exactly. */
const same = (p: GridPoint, q: GridPoint): boolean => p.x - q.x === 0 && p.y - q.y === 0;

/** Join stretches that share an end: a ring cut at its own first point comes back as two. */
function stitch(parts: Ring[]): Ring[] {
  const lines = parts.map((p) => p.slice());
  for (let a = 0; a < lines.length; a++) {
    let joinedOne = true;
    while (joinedOne) {
      joinedOne = false;
      const line = lines[a]!;
      if (line.length > 2 && same(line[0]!, line[line.length - 1]!)) break; // already a ring
      for (let b = a + 1; b < lines.length; b++) {
        const other = lines[b]!;
        const tail = line[line.length - 1]!;
        const head = line[0]!;
        if (same(tail, other[0]!)) line.push(...other.slice(1));
        else if (same(tail, other[other.length - 1]!)) line.push(...other.toReversed().slice(1));
        else if (same(head, other[other.length - 1]!)) line.unshift(...other.slice(0, -1));
        else if (same(head, other[0]!)) line.unshift(...other.toReversed().slice(0, -1));
        else continue;
        lines.splice(b, 1);
        joinedOne = true;
        break;
      }
    }
  }
  return lines;
}

/** The wedge as far out as its surroundings go: what lies between the two fold lines. */
function fan(plan: FoldPlan, numbers: DecorNumbers): Ring {
  const far = numbers.reach * GRID;
  const { cos, sin } = foldOf(plan, numbers);
  return [{ x: 0, y: 0 }, onGrid(far, 0, numbers), onGrid(far * cos, far * sin, numbers)];
}

/** One stretch of a contour on the grid, from its settled first point in its settled direction. */
interface Line {
  /** A closed stretch does not repeat its first point. */
  readonly ring: Ring;
  readonly closed: boolean;
  /** The length walked to reach each point, in paper units; a closed stretch has one more, back at the start. */
  readonly along: number[];
  readonly length: number;
}

/** Whole numbers, so compared exactly: p before q by x, then by y. */
const before = (p: GridPoint, q: GridPoint): number => p.x - q.x || p.y - q.y;

/**
 * Give a stretch the first point and direction the header names: the polygon library's own
 * depend on how it happened to walk the outline.
 */
function settled(ring: Ring, closed: boolean): Ring {
  if (!closed) return before(ring[ring.length - 1]!, ring[0]!) < 0 ? ring.toReversed() : ring;
  let first = 0;
  let far = -1;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    // Whole numbers under 2^53: exact.
    const d = p.x * p.x + p.y * p.y;
    if (d > far || (d - far === 0 && before(p, ring[first]!) > 0)) {
      far = d;
      first = i;
    }
  }
  const turned = [...ring.slice(first), ...ring.slice(0, first)];
  return ringArea(turned) < 0 ? [turned[0]!, ...turned.slice(1).toReversed()] : turned;
}

function measured(ring: Ring, closed: boolean): Line {
  const along = [0];
  let walked = 0;
  const last = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < last; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    walked += hypot(q.x - p.x, q.y - p.y) / GRID;
    along.push(walked);
  }
  return { ring, closed, along, length: walked };
}

/**
 * The voids named by `where` grown by `depth`, kept for the paper. `reach` is as in `grown`.
 */
function grownOf(
  edges: TrueEdges,
  where: Where,
  depth: number,
  numbers: DecorNumbers,
  reach: number = depth,
): Region {
  return keep(keptFor(edges, numbers).outlines, `${where} ${depth} ${reach}`, () =>
    grown(edges.plan, voidsOf(edges, where), depth, numbers, reach),
  );
}

/**
 * The contours of `contours`, on the grid and in their settled order, kept for the paper.
 */
function stretches(edges: TrueEdges, where: Where, depth: number, numbers: DecorNumbers): Line[] {
  // Under the least depth the outline is the fold lines themselves; over the greatest it passes
  // the far side of the surroundings. Anything that is not a number fails both tests.
  if (!(depth >= numbers.depths[0] && depth <= numbers.depths[1])) return [];
  return keep(keptFor(edges, numbers).lines, `${where} ${depth}`, () =>
    contoursAt(edges, where, depth, numbers),
  );
}

function contoursAt(edges: TrueEdges, where: Where, depth: number, numbers: DecorNumbers): Line[] {
  const voids = voidsOf(edges, where);
  if (voids.length === 0) return [];
  const { plan } = edges;
  const clipper = new Clipper64();
  const outline = grown(plan, voids, depth, numbers);
  clipper.addOpenSubject(outline.map((ring) => [...ring, ring[0]!]));
  clipper.addClip([fan(plan, numbers)]);
  const closed: Region = [];
  const open: Region = [];
  clipper.execute(ClipType.Intersection, FillRule.NonZero, closed, open);
  const out: Line[] = [];
  for (const raw of stitch(open)) {
    const ring = raw.length > 2 && same(raw[0]!, raw[raw.length - 1]!);
    const line = measured(settled(ring ? raw.slice(0, -1) : raw, ring), ring);
    if (line.length >= numbers.shortest) out.push(line);
  }
  return out.toSorted(
    (a, b) =>
      before(a.ring[0]!, b.ring[0]!) ||
      a.ring.length - b.ring.length ||
      Number(a.closed) - Number(b.closed),
  );
}

/**
 * The contours at `depth` inside the true edges named by `where`, cut off at the two fold lines
 * and nowhere else. A contour is where the paper is `depth` from those edges and takes no notice
 * of what lies under it: a rim contour runs on over a window that stands nearer the rim than the
 * depth, and a window's contour runs on past the rim. So every stretch closes on itself inside
 * the wedge or runs from fold to fold, and on the open flake every contour is a closed ring.
 * Whether paper lies under a point of it is for the caller to ask.
 *
 * Each stretch has the first point, the direction and the place in the list that the header
 * names. A depth outside `DECOR.depths`, or one that is not a number, has no contour.
 */
export function contours(
  edges: TrueEdges,
  where: Where,
  depth: number,
  numbers: DecorNumbers = DECOR,
): Contour[] {
  return stretches(edges, where, depth, numbers).map((line) => ({
    points: line.ring.map((p): Vec2 => [p.x / GRID, p.y / GRID]),
    closed: line.closed,
    length: line.length,
  }));
}

// ------------------------------------------------------------------ placing

/** A size or a place on the rounding grid. `+ 0` turns -0 into 0. */
const rounded = (v: number, numbers: DecorNumbers): number =>
  nearest(v * numbers.grid, numbers) / numbers.grid;
/** The whole rounding steps a length stands for. */
const steps = (v: number, numbers: DecorNumbers): number => nearest(v * numbers.grid, numbers);
/** A curve's value at an amount, on the rounding grid. */
const curve = (c: Curve, amount: number, numbers: DecorNumbers): number =>
  rounded(c[0] + (c[1] - c[0]) * amount, numbers);

/** The point a length along the stretch, in paper units. A closed stretch goes round again. */
function pointAt(line: Line, s: number): Vec2 {
  const { ring, along, closed, length } = line;
  const t = closed ? ((s % length) + length) % length : Math.min(length, Math.max(0, s));
  let lo = 0;
  let hi = along.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (along[mid]! <= t) lo = mid;
    else hi = mid;
  }
  const p = ring[lo]!;
  const q = ring[hi % ring.length]!;
  const l = along[hi]! - along[lo]!;
  const f = l > 0 ? (t - along[lo]!) / l : 0;
  return [(p.x + (q.x - p.x) * f) / GRID, (p.y + (q.y - p.y) * f) / GRID];
}

/**
 * How many units a stretch holds and where their middles are, as lengths along it: evenly, the
 * count fitted so the row closes. The units stand at `pitch` or wider, never closer. With `every`,
 * a row long enough for that many holds a whole multiple of it.
 */
function placesAlong(
  line: Line,
  pitch: number,
  numbers: DecorNumbers,
  onFolds = false,
  every = 1,
): number[] {
  const fit = Math.floor(steps(line.length, numbers) / steps(pitch, numbers));
  if (!(fit >= 1)) return [];
  // A row whose units come in sets holds whole sets, when it holds one at all.
  const count = fit >= every ? fit - (fit % every) : fit;
  // A row of bites from fold to fold has a unit on each fold, shared with its mirror image.
  if (onFolds && !line.closed)
    return Array.from({ length: count + 1 }, (_, i) => (i * line.length) / count);
  // A closed row has a unit on its first point. A row from fold to fold has half a gap at each
  // end: it meets its mirror image with a whole gap on the fold, never half a unit.
  return Array.from(
    { length: count },
    (_, i) => ((line.closed ? i : i + 0.5) * line.length) / count,
  );
}

/** The stretch between two lengths along a line, its two ends on the rounding grid. */
function cutOut(line: Line, from: number, to: number, numbers: DecorNumbers): Ring {
  const { ring, along, closed, length } = line;
  const out: Ring = [];
  const push = (p: GridPoint): void => {
    const last = out[out.length - 1];
    if (!last || !same(last, p)) out.push(p);
  };
  const end = (s: number): GridPoint => {
    const [x, y] = pointAt(line, s);
    return onGrid(rounded(x, numbers) * GRID, rounded(y, numbers) * GRID, numbers);
  };
  if (!closed) {
    const a = Math.max(0, from);
    const b = Math.min(length, to);
    push(end(a));
    for (let i = 0; i < ring.length; i++) if (along[i]! > a && along[i]! < b) push(ring[i]!);
    push(end(b));
    return out;
  }
  const a = ((from % length) + length) % length;
  const span = Math.min(length, to - from);
  push(end(a));
  let start = 0;
  while (start < ring.length && along[start]! <= a) start++;
  for (let t = 0; t < ring.length; t++) {
    const i = (start + t) % ring.length;
    const walked = along[i]! - a + (start + t >= ring.length ? length : 0);
    if (walked >= span) break;
    push(ring[i]!);
  }
  push(end(a + span));
  return out;
}

/** A many-sided disc on the grid, counter-clockwise. The center and radius are in paper units. */
function roundHole(x: number, y: number, r: number, sides: number, numbers: DecorNumbers): Ring {
  return Array.from({ length: sides }, (_, i) => {
    const [c, s] = turn(i, sides, numbers);
    return onGrid((x + r * c) * GRID, (y + r * s) * GRID, numbers);
  });
}

// ------------------------------------------------------------------ guard rails

/** What a style placed. */
interface Row {
  /** The holes to cut. Empty when nothing fits. */
  removal: Region;
  /** How many places the style offered, and how many passed the guards. */
  placed: number;
  kept: number;
}

/** A unit as the other units see it: round blobs of one radius along its middle. */
interface Unit {
  /** x, y pairs in paper units. */
  readonly at: number[];
  readonly r: number;
  readonly box: readonly [number, number, number, number];
}

function unitOf(at: number[], r: number): Unit {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < at.length; i += 2) {
    x0 = Math.min(x0, at[i]!);
    x1 = Math.max(x1, at[i]!);
    y0 = Math.min(y0, at[i + 1]!);
    y1 = Math.max(y1, at[i + 1]!);
  }
  return { at, r, box: [x0, y0, x1, y1] };
}

/** True when the unit keeps `gap` of paper between itself and every unit already taken. */
function apart(taken: readonly Unit[], unit: Unit, gap: number): boolean {
  for (const other of taken) {
    const need = unit.r + other.r + gap;
    if (
      unit.box[0] - other.box[2] >= need ||
      other.box[0] - unit.box[2] >= need ||
      unit.box[1] - other.box[3] >= need ||
      other.box[1] - unit.box[3] >= need
    )
      continue;
    const need2 = need * need;
    for (let i = 0; i < unit.at.length; i += 2)
      for (let j = 0; j < other.at.length; j += 2)
        if (
          squared(unit.at[i]! - other.at[j]!) + squared(unit.at[i + 1]! - other.at[j + 1]!) <
          need2
        )
          return false;
  }
  return true;
}

/** What every style works from. */
interface Job {
  readonly plan: FoldPlan;
  readonly paper: Region;
  readonly edges: TrueEdges;
  readonly numbers: DecorNumbers;
  /** Every void, the outside and the windows: what a fill is graded by. */
  readonly voids: Region;
  /** Fold B's direction, cosine and sine: fold A is the x axis. */
  readonly cos: number;
  readonly sin: number;
  readonly fold: Fold;
  /** True where the decoration was asked for: everywhere, or inside a patch. */
  readonly here: (x: number, y: number) => boolean;
}

/** How far a point of the wedge stands from fold B. Fold A is the x axis: its distance is y. */
const fromFoldB = (job: Job, x: number, y: number): number => x * job.sin - y * job.cos;

/**
 * True when a round unit stands clear of both fold lines by its radius and half a bridge, so a
 * whole bridge lies between it and its mirror image. A point that clear of both folds is at
 * least a bridge from its image in every other wedge too.
 */
const clearOfFolds = (job: Job, x: number, y: number, r: number): boolean =>
  y >= r + job.numbers.bridge / 2 && fromFoldB(job, x, y) >= r + job.numbers.bridge / 2;

/** A strip along each fold line, `half` to either side, counter-clockwise. */
function foldStrips(job: Job, half: number): Region {
  const far = job.numbers.reach * GRID;
  const h = half * GRID;
  const strip = (c: number, s: number): Ring => [
    onGrid(-far * c + h * s, -far * s - h * c, job.numbers),
    onGrid(far * c + h * s, far * s - h * c, job.numbers),
    onGrid(far * c - h * s, far * s + h * c, job.numbers),
    onGrid(-far * c - h * s, -far * s + h * c, job.numbers),
  ];
  return [strip(1, 0), strip(job.cos, job.sin)];
}

/** How a circle meets the outline of a region: how often it crosses, and its first two crossings. */
function crossings(
  region: Region,
  cx: number,
  cy: number,
  radius: number,
): { count: number; x1: number; y1: number; x2: number; y2: number } {
  const r2 = radius * radius;
  const found = { count: 0, x1: 0, y1: 0, x2: 0, y2: 0 };
  for (const ring of region) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const px = ring[j]!.x - cx;
      const py = ring[j]!.y - cy;
      const qx = ring[i]!.x - cx;
      const qy = ring[i]!.y - cy;
      // Far off on one side: no need to look closer.
      if ((px > radius && qx > radius) || (px < -radius && qx < -radius)) continue;
      if ((py > radius && qy > radius) || (py < -radius && qy < -radius)) continue;
      const pIn = px * px + py * py < r2;
      const qIn = qx * qx + qy * qy < r2;
      const dx = qx - px;
      const dy = qy - py;
      const a = dx * dx + dy * dy;
      if (a === 0) continue; // a ring's point repeated: whole numbers, so exact
      const b = px * dx + py * dy;
      const c = px * px + py * py - r2;
      const root = b * b - a * c;
      const meet = (t: number): void => {
        if (found.count === 0) [found.x1, found.y1] = [cx + px + dx * t, cy + py + dy * t];
        else if (found.count === 1) [found.x2, found.y2] = [cx + px + dx * t, cy + py + dy * t];
        found.count++;
      };
      if (pIn !== qIn) {
        meet((-b + (pIn ? 1 : -1) * Math.sqrt(Math.max(0, root))) / a);
      } else if (!pIn && root > 0 && -b > 0 && -b < a) {
        // In and out again within one edge.
        meet((-b - Math.sqrt(root)) / a);
        meet((-b + Math.sqrt(root)) / a);
      }
    }
  }
  return found;
}

/**
 * True when a circle about a point of the rim crosses the rim twice and no more: on one side
 * paper, on the other the outside, and nothing else within reach. With `chord`, the paper's part
 * of the circle may not be a narrow one either (the tip of a point).
 */
function oneBay(
  outside: Region,
  x: number,
  y: number,
  r: number,
  chord?: number,
  facing = 0,
): boolean {
  const cx = x * GRID;
  const cy = y * GRID;
  const radius = r * GRID;
  const met = crossings(outside, cx, cy, radius);
  if (met.count !== 2) return false;
  if (chord === undefined) return true;
  const mx = (met.x1 + met.x2) / 2 - cx;
  const my = (met.y1 + met.y2) / 2 - cy;
  const m = hypot(mx, my);
  if (m < facing) return true; // the crossings face each other: half the circle is paper
  // The middle of the lesser arc. If it is outside, the paper has the greater arc.
  if (containsPoint(outside, [(cx + (mx / m) * radius) / GRID, (cy + (my / m) * radius) / GRID]))
    return true;
  return hypot(met.x2 - met.x1, met.y2 - met.y1) >= chord * radius;
}

/** How well a piece holds the flake together: 2 joined across both folds, 1 across one, 0 loose. */
const hold = (piece: { touchesA: boolean; touchesB: boolean } | undefined): number =>
  piece ? Number(piece.touchesA) + Number(piece.touchesB) : 0;

/** The paper shrunk by half a bridge, beside its mirror images: what breaks here was a thin neck. */
function shrunk(job: Job, region: Region): Region {
  return shrunkBy(job, region, job.numbers.bridge / 2);
}

/**
 * The paper without the holes that stand farther than a bridge from a fold line: what its
 * mirror image needs for a shrinking of half a bridge, seen from the wedge. A hole farther off
 * cannot reach over the fold.
 */
function nearFold(job: Job, region: Region, fold: 'a' | 'b'): Region {
  const near = job.numbers.bridge * GRID;
  return region.filter(
    (ring) =>
      ringArea(ring) > 0 ||
      ring.some((p) => (fold === 'a' ? p.y : p.x * job.sin - p.y * job.cos) <= near),
  );
}

/** The paper beside its mirror images, shrunk by `by` all round and cut back to the wedge. */
function shrunkBy(job: Job, region: Region, by: number): Region {
  const { plan, numbers } = job;
  // One paper is shrunk by several amounts, some of them twice: its images are joined on once.
  const { shrunk: kept } = keptFor(job.edges, numbers);
  let had = kept.get(region);
  if (!had) {
    const images = inflatePaths(
      [
        ...copyTo(plan, nearFold(job, region, 'b'), 1, numbers),
        ...copyTo(plan, nearFold(job, region, 'a'), plan.layers - 1, numbers),
      ],
      numbers.lap * ON_EDGE,
      JoinType.Miter,
      EndType.Polygon,
      numbers.miter,
    );
    had = { whole: union(region, images, FillRule.NonZero), by: new Map() };
    kept.set(region, had);
  }
  const { whole } = had;
  return keep(had.by, by, () => {
    const less = inflatePaths(
      whole,
      -by * GRID,
      JoinType.Round,
      EndType.Polygon,
      numbers.miter,
      numbers.arc * GRID,
    );
    return intersect(less, sheetRegion(plan), FillRule.NonZero);
  });
}

/**
 * True when a cut copy of the paper is as whole as the paper was: no piece falls, it is joined
 * across as many folds as before, and no neck is thinned under a bridge.
 */
function holds(job: Job, cut: { paper: Region; fallen: Region[] }): boolean {
  const { plan, paper } = job;
  if (cut.fallen.length > 0) return false;
  // The uncut paper is measured once, however many rows are tried on it.
  const kept = keptFor(job.edges, job.numbers);
  if (kept.whole?.paper !== paper) {
    const thin = pieces(plan, shrunk(job, paper));
    kept.whole = { paper, hold: hold(pieces(plan, paper)[0]), thin: [thin.length, hold(thin[0])] };
  }
  const was = kept.whole;
  if (hold(pieces(plan, cut.paper)[0]) < was.hold) return false;
  const thinNow = pieces(plan, shrunk(job, cut.paper));
  return thinNow.length <= was.thin[0]! && hold(thinNow[0]) >= was.thin[1]!;
}

/** How many parts the paper falls into when it is shrunk by a share of a bridge, small ones counted. */
function partsOf(job: Job, region: Region, share: number): number {
  const floor = job.numbers.edge.speck * GRID * GRID;
  return shrunkBy(job, region, job.numbers.bridge * share).filter((ring) => ringArea(ring) >= floor)
    .length;
}

/**
 * True when a cut copy has no more parts under that shrinking than the paper had, at each share
 * in the table: no tooth, tab or knob, however small, is left hanging by less than a bridge. A
 * thin tooth with a head a little wider than its neck shows at one share and not at the next.
 */
function fine(job: Job, cut: { paper: Region }): boolean {
  const { shrinks } = job.numbers.edge;
  const most = Math.max(...shrinks);
  // Every share has to pass, so the order is free: the least first, where a row fails most often.
  return shrinks.toReversed().every((share) => {
    const now = partsOf(job, cut.paper, share);
    // What is left of the paper shrunk the most is still there shrunk less: one part at least.
    if (now <= 1 && partsOf(job, job.paper, most) >= 1) return true;
    return now <= partsOf(job, job.paper, share);
  });
}

// ------------------------------------------------------------------ the styles

/** A bead's radius at an amount, and how far along the contour the next one stands. */
function beadSize(amount: number, numbers: DecorNumbers): { r: number; pitch: number } {
  const r = curve(numbers.beads.radius, amount, numbers);
  return { r, pitch: 2 * r + curve(numbers.beads.gap, amount, numbers) };
}

/** A place along a contour, on the rounding grid. */
function placeAt(line: Line, s: number, numbers: DecorNumbers): Vec2 {
  const [x, y] = pointAt(line, s);
  return [rounded(x, numbers), rounded(y, numbers)];
}

/**
 * Beads: a row of round holes along the contours at `depth`. A bead is cut only where it lies
 * wholly on the paper with a bridge to every true edge, to every other bead and to its own
 * mirror images.
 */
function beads(job: Job, where: Where, depth: number, amount: number): Row {
  const { numbers } = job;
  const { sides } = numbers.beads;
  const { r, pitch } = beadSize(amount, numbers);
  // Where a bead's center may not sit: nearer than its radius and a bridge to any true edge.
  const guard = grownOf(job.edges, 'all', r + numbers.bridge, numbers);
  const taken: Unit[] = [];
  const row: Row = { removal: [], placed: 0, kept: 0 };
  for (const line of stretches(job.edges, where, depth, numbers)) {
    for (const s of placesAlong(line, pitch, numbers)) {
      const [x, y] = placeAt(line, s, numbers);
      if (!job.here(x, y)) continue;
      row.placed++;
      if (!clearOfFolds(job, x, y, r) || containsPoint(guard, [x, y])) continue;
      const unit = unitOf([x, y], r);
      if (!apart(taken, unit, numbers.bridge)) continue;
      taken.push(unit);
      row.removal.push(roundHole(x, y, r, sides, numbers));
      row.kept++;
    }
  }
  return row;
}

/**
 * Echo: one to three broken lines of slits, parallel to the edge. Each line is laid out round
 * its whole contour, then cut back to where a slit has paper under it with a bridge to every
 * true edge and to its mirror image; what is left of a slit is kept when it is long enough and
 * a bridge clear of the slits before it.
 */
function echo(job: Job, where: Where, depth: number, amount: number): Row {
  const { numbers } = job;
  const { width, step, shortest, sample, slack, bend } = numbers.echo;
  const dash = curve(numbers.echo.dash, amount, numbers);
  const gap = curve(numbers.echo.gap, amount, numbers);
  const half = width / 2;
  const count = Math.min(numbers.echo.lines, 1 + Math.floor(amount * numbers.echo.lines));
  const guard = [
    ...grownOf(job.edges, 'all', half + numbers.bridge, numbers),
    ...foldStrips(job, half + numbers.bridge / 2),
  ];
  const taken: Unit[] = [];
  const slits: Region = [];
  const row: Row = { removal: [], placed: 0, kept: 0 };
  for (let k = 0; k < count; k++) {
    const laid: Region = [];
    for (const line of stretches(job.edges, where, rounded(depth + k * step, numbers), numbers)) {
      const middles = placesAlong(line, dash + gap, numbers);
      // The slit and the paper between keep their proportion as the row is fitted.
      const long = ((line.length / Math.max(1, middles.length)) * dash) / (dash + gap);
      for (const s of middles) laid.push(cutOut(line, s - long / 2, s + long / 2, numbers));
    }
    if (laid.length === 0) continue;
    const clipper = new Clipper64();
    clipper.addOpenSubject(laid);
    clipper.addClip(guard);
    const closed: Region = [];
    const open: Region = [];
    clipper.execute(ClipType.Difference, FillRule.NonZero, closed, open);
    const left = open
      .filter((piece) => piece.length > 1)
      .map((piece) => measured(settled(piece, false), false))
      .toSorted((a, b) => before(a.ring[0]!, b.ring[0]!) || a.ring.length - b.ring.length);
    for (const piece of left) {
      const [mx, my] = pointAt(piece, piece.length / 2);
      if (!job.here(mx, my)) continue;
      row.placed++;
      if (piece.length < shortest) continue;
      const at: number[] = [];
      const n = Math.ceil(piece.length / sample);
      for (let i = 0; i <= n; i++) at.push(...pointAt(piece, (piece.length * i) / n));
      // A slit that comes back beside itself would all but cut out the paper it bends round.
      const spaced = piece.length / n;
      const own = squared(width + numbers.bridge + slack);
      let bent = false;
      for (let i = 0; i <= n && !bent; i++)
        for (let j = i + 1; j <= n && !bent; j++)
          bent =
            (j - i) * spaced > bend * (width + numbers.bridge) &&
            squared(at[2 * i]! - at[2 * j]!) + squared(at[2 * i + 1]! - at[2 * j + 1]!) < own;
      if (bent) continue;
      const unit = unitOf(at, half);
      if (!apart(taken, unit, numbers.bridge + slack)) continue;
      taken.push(unit);
      slits.push(piece.ring);
      row.kept++;
    }
  }
  if (slits.length > 0)
    row.removal = inflatePaths(
      slits,
      half * GRID,
      JoinType.Round,
      EndType.Round,
      numbers.miter,
      numbers.arc * GRID,
    );
  return row;
}

/**
 * Scallops at one radius: half-round bites centered on the rim. A row from fold to fold has a bite
 * on each fold, so the rim's corner there is bitten off and never left as a sliver between two
 * bites; where that bite is refused, the nearest ones stand a whole pitch away. A bite is cut only where the rim
 * is one plain run of edge within its reach, with paper behind it: clear of every window, no
 * other stretch of rim within a bridge of it, not on the tip of a point, and a bridge clear of
 * every bite in every wedge, its own mirror images among them, but its two neighbors in the row.
 */
function bites(job: Job, r: number, amount: number): Row {
  const { plan, numbers } = job;
  const { sides, skin, chord, facing } = numbers.scallops;
  const pitch = 2 * r + curve(numbers.scallops.land, amount, numbers);
  const reach = r + numbers.bridge;
  const outside = grownOf(job.edges, 'rim', skin, numbers, reach + skin);
  const windows = grownOf(job.edges, 'windows', reach, numbers);
  const images = Array.from({ length: plan.layers }, (_, k) => image(plan, k, numbers));
  const clear = squared(2 * r + numbers.bridge);
  // Every bite taken, in every wedge of the open sheet: x, y, its stretch, its place in it, and
  // 1 for the bite itself or 0 for one of its mirror images.
  const taken: number[] = [];
  const row: Row = { removal: [], placed: 0, kept: 0 };
  const rim = stretches(job.edges, 'rim', skin, numbers);
  for (let l = 0; l < rim.length; l++) {
    const line = rim[l]!;
    const middles = placesAlong(line, pitch, numbers, true);
    for (let i = 0; i < middles.length; i++) {
      const [px, py] = pointAt(line, middles[i]!);
      let x = rounded(px, numbers);
      let y = rounded(py, numbers);
      const onFold = !line.closed && (i === 0 || i === middles.length - 1);
      if (onFold) {
        // The stretch ends on a fold line: the bite's middle is put on that line exactly.
        if (Math.abs(py) <= Math.abs(fromFoldB(job, px, py))) {
          y = 0;
        } else {
          const along = px * job.cos + py * job.sin;
          x = rounded(along * job.cos, numbers);
          y = rounded(along * job.sin, numbers);
        }
      }
      if (!job.here(x, y)) continue;
      row.placed++;
      if (containsPoint(windows, [x, y])) continue;
      if (!oneBay(outside, x, y, r) || !oneBay(outside, x, y, reach, chord, facing)) continue;
      // The bite in every other wedge. A bite on a fold is its own mirror image there, within
      // the skin; any other image has to stand clear of the bite as a stranger would.
      const others: number[] = [];
      let free = true;
      for (let k = 1; k < images.length && free; k++) {
        const [a, b, c, d] = images[k]!;
        const ix = a * x + c * y;
        const iy = b * x + d * y;
        const apart2 = squared(ix - x) + squared(iy - y);
        if (onFold && apart2 < skin * skin) continue;
        free = apart2 >= clear;
        others.push(ix, iy);
      }
      for (let t = 0; t < taken.length && free; t += 5) {
        const step = Math.abs(taken[t + 3]! - i);
        const beside =
          taken[t + 4]! - 1 === 0 &&
          taken[t + 2]! - l === 0 &&
          (step === 1 || (line.closed && step === middles.length - 1));
        free = beside || squared(taken[t]! - x) + squared(taken[t + 1]! - y) >= clear;
      }
      if (!free) continue;
      taken.push(x, y, l, i, 1);
      for (let t = 0; t < others.length; t += 2) taken.push(others[t]!, others[t + 1]!, l, i, 0);
      row.removal.push(roundHole(x, y, r, sides, numbers));
      row.kept++;
    }
  }
  return row;
}

/** The edge treatments made of units laid along the rim: every one but Scallops. */
type Trim = 'pinking' | 'fringe' | 'picots';

/** A unit's outline as it stands on the rim: u along it, v into the paper, in paper units. */
type Outline = (readonly [number, number])[];

/** A V notch: its sides pass through the two ends of its share of the rim and on past it. */
function notch(half: number, depth: number, over: number): Outline {
  const wide = (half * (depth + over)) / depth;
  return [
    [-wide, -over],
    [wide, -over],
    [0, depth],
  ];
}

/** A slit square to the rim. */
function slit(depth: number, over: number, numbers: DecorNumbers): Outline {
  const half = numbers.fringe.width / 2;
  return [
    [-half, -over],
    [half, -over],
    [half, depth],
    [-half, depth],
  ];
}

/**
 * The rim between two knobs, trimmed back by the depth. A knob is a circle that touches the rim
 * at an end of the unit's share of it, half in this unit and half in the next.
 */
function between(half: number, depth: number, over: number, numbers: DecorNumbers): Outline {
  const { sides, knob } = numbers.picots;
  const r = depth * knob;
  // Where the knob's circle meets the trimmed edge, measured along the rim from its middle.
  const foot = Math.sqrt(Math.max(0, squared(r) - squared(depth - r)));
  const arc: Outline = [];
  for (let j = 0; j <= sides / 2; j++) {
    const [c, s] = turn(j, sides, numbers);
    if (r - r * c >= depth) break;
    arc.push([r * s, r - r * c]);
  }
  arc.push([foot, depth]);
  return [
    [-half, -over],
    [half, -over],
    ...arc.map(([u, v]): [number, number] => [half - u, v]),
    ...arc.toReversed().map(([u, v]): [number, number] => [u - half, v]),
  ];
}

/**
 * A direction mirrored in the fold line a point stands on: the nearer of the two. Fold A is the
 * x axis.
 */
function mirrored(job: Job, x: number, y: number, tx: number, ty: number): Vec2 {
  if (Math.abs(y) <= Math.abs(fromFoldB(job, x, y))) return [tx, -ty];
  const along = 2 * (tx * job.cos + ty * job.sin);
  return [along * job.cos - tx, along * job.sin - ty];
}

/** The discs a unit is taken for when it is asked how near another unit stands: they cover it. */
function covered(
  outline: Outline,
  place: (u: number, v: number) => Vec2,
): { at: number[]; r: number; reach: number } {
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  let reach = 0;
  for (const [u, v] of outline) {
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
    reach = Math.max(reach, hypot(u, v));
  }
  const wide = u1 - u0;
  const deep = v1 - v0;
  const along = wide >= deep;
  const count = Math.ceil((along ? wide : deep) / (along ? deep : wide));
  const at: number[] = [];
  for (let i = 0; i < count; i++) {
    const f = (i + 0.5) / count;
    at.push(...(along ? place(u0 + wide * f, (v0 + v1) / 2) : place((u0 + u1) / 2, v0 + deep * f)));
  }
  const r = along ? hypot(deep / 2, wide / (2 * count)) : hypot(wide / 2, deep / (2 * count));
  return { at, r, reach };
}

/** How far a point is from the nearest edge of a region, in paper units. */
function farFrom(region: Region, x: number, y: number): number {
  const gx = x * GRID;
  const gy = y * GRID;
  let best = Infinity;
  for (const ring of region) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!;
      const b = ring[i]!;
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const l2 = vx * vx + vy * vy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((gx - a.x) * vx + (gy - a.y) * vy) / l2)) : 0;
      best = Math.min(best, squared(gx - a.x - vx * t) + squared(gy - a.y - vy * t));
    }
  }
  return Math.sqrt(best) / GRID;
}

/**
 * An edge treatment made of units along the rim: Pinking, Fringe or Picots at one depth. Each unit is an outline laid on the rim where the rim is one plain run of edge within
 * the unit's reach and a bridge, with paper behind it: clear of every window, no other stretch
 * of rim near, not on the tip of a point. A unit stands a bridge clear of every other unit in
 * every wedge. Units that tile are let touch the next one along, and across a fold their own
 * mirror image; slits are let touch nothing.
 */
function trimmed(job: Job, style: Trim, depth: number, amount: number): Row {
  const { plan, numbers } = job;
  const { skin, chord, facing } = numbers.scallops;
  const { over, probe } = numbers.edge;
  const tiles = style !== 'fringe';
  const corner =
    style === 'pinking'
      ? numbers.pinking.corner
      : style === 'picots'
        ? numbers.picots.corner
        : undefined;
  const pitch =
    style === 'pinking'
      ? curve(numbers.pinking.pitch, amount, numbers)
      : style === 'fringe'
        ? curve(numbers.fringe.pitch, amount, numbers)
        : rounded(2 * depth * numbers.picots.knob, numbers) +
          curve(numbers.picots.space, amount, numbers);
  // No unit reaches farther from its place on the rim than this: a fitted unit is under two
  // pitches wide.
  const farthest = pitch + depth + over;
  const outside = grownOf(job.edges, 'rim', skin, numbers, farthest + numbers.bridge + skin);
  const windows = around(plan, job.edges.windows, farthest + numbers.bridge, numbers);
  const images = Array.from({ length: plan.layers }, (_, k) => image(plan, k, numbers));
  // Every unit taken, in every wedge of the open sheet, with its stretch, its place in it and
  // whether it is the unit itself or one of its mirror images.
  const taken: { unit: Unit; l: number; i: number; self: boolean }[] = [];
  const row: Row = { removal: [], placed: 0, kept: 0 };
  const rim = stretches(job.edges, 'rim', skin, numbers);
  for (let l = 0; l < rim.length; l++) {
    const line = rim[l]!;
    const middles = placesAlong(line, pitch, numbers);
    const count = middles.length;
    // The ends of each unit's share of the stretch, on the rounding grid: two units that tile
    // meet on one point.
    const ends = Array.from({ length: count + 1 }, (_, j): Vec2 => {
      const [ex, ey] = pointAt(line, (j * line.length) / count);
      return [rounded(ex, numbers), rounded(ey, numbers)];
    });
    // The direction the unit before this one was laid in, when it was cut and tiles with this.
    let earlier: Vec2 | undefined;
    for (let i = 0; i < count; i++) {
      const last = earlier;
      earlier = undefined;
      const [px, py] = pointAt(line, middles[i]!);
      const mx = rounded(px, numbers);
      const my = rounded(py, numbers);
      if (!job.here(mx, my)) continue;
      row.placed++;
      // The rim's direction here: from one end of the unit's share of it to the other.
      const [ax, ay] = ends[i]!;
      const [bx, by] = ends[i + 1]!;
      const long = hypot(bx - ax, by - ay);
      if (long < numbers.shortest) continue;
      const tx = (bx - ax) / long;
      const ty = (by - ay) / long;
      // Paper is on one side of the contour and the outside on the other, or the unit is left out.
      const left = containsPoint(outside, [mx - ty * probe, my + tx * probe]);
      const right = containsPoint(outside, [mx + ty * probe, my - tx * probe]);
      if (left === right) continue;
      const nx = left ? ty : -ty;
      const ny = left ? -tx : tx;
      // A tiling unit is laid on the chord of its share, so its ends are the share's ends; a
      // slit stands on the rim itself.
      const x = tiles ? (ax + bx) / 2 : mx;
      const y = tiles ? (ay + by) / 2 : my;
      const half = long / 2;
      // Where the rim swells out past the chord the unit reaches out as far, and takes it all.
      let swell = 0;
      if (tiles)
        for (const p of cutOut(
          line,
          (i * line.length) / count,
          ((i + 1) * line.length) / count,
          numbers,
        ))
          swell = Math.max(swell, -((p.x / GRID - x) * nx + (p.y / GRID - y) * ny));
      const out = swell + over;
      // A tooth or a knob stands where two units meet. Where the rim turns a corner there, toward
      // the paper, the two would cut it off between them: the later unit is left out. At a fold
      // the unit it meets is its own mirror image, which runs the other way along the rim.
      const atFold = tiles && !line.closed && (i === 0 || i === count - 1);
      if (corner !== undefined) {
        const paper = left ? -1 : 1;
        const sharp = (ux: number, uy: number, qx: number, qy: number): boolean =>
          (ux * qy - uy * qx) * paper > corner;
        if (last && sharp(last[0], last[1], tx, ty)) continue;
        if (atFold && i === 0) {
          const [ox, oy] = mirrored(job, ax, ay, tx, ty);
          if (sharp(-ox, -oy, tx, ty)) continue;
        }
        if (atFold && i === count - 1) {
          const [ox, oy] = mirrored(job, bx, by, tx, ty);
          if (sharp(tx, ty, -ox, -oy)) continue;
        }
      }
      const outline =
        style === 'pinking'
          ? notch(half, depth, out)
          : style === 'fringe'
            ? slit(depth, out, numbers)
            : between(half, depth, out, numbers);
      const place = (u: number, v: number): Vec2 => [x + u * tx + v * nx, y + u * ty + v * ny];
      const { at, r, reach } = covered(outline, place);
      // Farther than the outlines were gathered for: a share of rim that swells too far out.
      if (reach > farthest) continue;
      if (containsPoint(windows, [x, y])) continue;
      if (farFrom(windows, x, y) < reach + numbers.bridge) continue;
      if (!oneBay(outside, x, y, reach)) continue;
      if (!oneBay(outside, x, y, reach + numbers.bridge, chord, facing)) continue;
      const unit = unitOf(at, r);
      // The unit in every other wedge. At an end of a stretch that runs from fold to fold, a
      // tiling unit meets its own mirror image on the fold as it meets its neighbor.
      const others: Unit[] = [];
      let free = true;
      for (let k = 1; k < images.length && free; k++) {
        const [a, b, c, d] = images[k]!;
        const moved: number[] = [];
        for (let t = 0; t < at.length; t += 2)
          moved.push(a * at[t]! + c * at[t + 1]!, b * at[t]! + d * at[t + 1]!);
        const other = unitOf(moved, r);
        const beside = atFold && hypot(a * x + c * y - x, b * x + d * y - y) <= long;
        free = beside || apart([unit], other, numbers.bridge);
        others.push(other);
      }
      for (let t = 0; t < taken.length && free; t++) {
        const was = taken[t]!;
        const step = Math.abs(was.i - i);
        const beside =
          tiles &&
          was.self &&
          was.l - l === 0 &&
          (step === 1 || (line.closed && step === count - 1));
        free = beside || apart([was.unit], unit, numbers.bridge);
      }
      if (!free) continue;
      taken.push({ unit, l, i, self: true });
      for (const other of others) taken.push({ unit: other, l, i, self: false });
      const ring = outline.map(([u, v]) => {
        const [wx, wy] = place(u, v);
        return onGrid(wx * GRID, wy * GRID, numbers);
      });
      row.removal.push(ringArea(ring) < 0 ? ring.toReversed() : ring);
      row.kept++;
      if (tiles) earlier = [tx, ty];
    }
  }
  return row;
}

// ------------------------------------------------------------------ borders of small outlines

/** The borders whose units are small outlines laid along a contour: every one but Beads and Echo. */
type Strung = 'eyelets' | 'stitches' | 'teardrops' | 'leaves' | 'ladder' | 'stamps';

/** True for a border of small outlines. */
const isStrung = (style: DecorStyle): style is Strung =>
  DECOR_STYLE[style].shelf === 'borders' && style !== 'beads' && style !== 'echo';

/** The square of how far a point is from a stretch of straight line, all in grid units. */
function toSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
  return squared(px - ax - vx * t) + squared(py - ay - vy * t);
}

/** A ring's box on the grid: least x, least y, greatest x, greatest y. */
function boxOf(ring: Ring): readonly [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of ring) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return [x0, y0, x1, y1];
}

/** True when every corner of one ring is at least a distance, squared, from every side of another. */
function cornersClear(corners: Ring, sides: Ring, need2: number): boolean {
  for (const p of corners)
    for (let i = 0, j = sides.length - 1; i < sides.length; j = i++)
      if (toSegment(p.x, p.y, sides[j]!.x, sides[j]!.y, sides[i]!.x, sides[i]!.y) < need2)
        return false;
  return true;
}

/**
 * True when two rings that do not cross keep a distance, squared, between them and neither lies
 * inside the other. The nearest two points of two such rings have a corner of one among them.
 */
function ringsApart(a: Ring, b: Ring, need2: number): boolean {
  if (!cornersClear(a, b, need2) || !cornersClear(b, a, need2)) return false;
  return (
    !containsPoint([a], [b[0]!.x / GRID, b[0]!.y / GRID]) &&
    !containsPoint([b], [a[0]!.x / GRID, a[0]!.y / GRID])
  );
}

/** A round hole about the unit's place. */
function eyelet(r: number, sides: number, numbers: DecorNumbers): Outline {
  return Array.from({ length: sides }, (_, i): [number, number] => {
    const [c, s] = turn(i, sides, numbers);
    return [r * c, r * s];
  });
}

/** A bar: `along` the line by `across` it. */
function bar(along: number, across: number): Outline {
  return [
    [-along / 2, -across / 2],
    [along / 2, -across / 2],
    [along / 2, across / 2],
    [-along / 2, across / 2],
  ];
}

/** A drop: a point toward the edge, swelling to a round end away from it. */
function drop(long: number, numbers: DecorNumbers): Outline {
  const { sides, wide } = numbers.teardrops;
  return Array.from({ length: sides }, (_, i): [number, number] => {
    const [c, s] = turn(i, sides, numbers);
    // The half angle's sine swells the sides from a plain corner at the point, not a needle.
    return [long * wide * s * Math.sqrt(Math.max(0, (1 - c) / 2)), (long / 2) * c];
  });
}

/**
 * A leaf: two equal arcs between its foot and its tip, leaning off the line toward the edge
 * (`side` 1) or away from it (-1), its middle on the unit's place.
 */
function leafOf(long: number, side: number, numbers: DecorNumbers): Outline {
  const { sides, bulge, lean } = numbers.leaves;
  const swell = long * bulge;
  // The circle through the foot, the tip and the swell's top.
  const radius = (squared(long / 2) + squared(swell)) / (2 * swell);
  const flat: Outline = [];
  for (let k = 0; k < 2 * sides; k++) {
    const upper = k < sides;
    const x = (long * (upper ? k : 2 * sides - k)) / sides;
    const y = Math.sqrt(Math.max(0, squared(radius) - squared(x - long / 2))) - (radius - swell);
    flat.push([x, upper ? -y : y]);
  }
  const [c, s] = turn(lean[0], lean[1], numbers);
  const leaning = flat.map(([x, y]): [number, number] => [x * c - y * s, x * s + y * c]);
  let u0 = Infinity;
  let u1 = -Infinity;
  for (const [u] of leaning) {
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
  }
  return leaning.map(([u, v]): [number, number] => [u - (u0 + u1) / 2, side * v]);
}

/** A stamp's outline at a size, its top toward the edge, from its unit square on a fine grid. */
function stamped(stamp: StampId, size: number, numbers: DecorNumbers): Outline {
  const parts = numbers.stamps.fine;
  return stampOutline(stamp).map(([x, y]): [number, number] => [
    (nearest(x * parts, numbers) / parts) * size,
    (nearest(y * parts, numbers) / parts) * size,
  ]);
}

/** How far an outline reaches along the line to either side of its place, and in any direction. */
function spanOf(outline: Outline): { half: number; reach: number } {
  let half = 0;
  let reach = 0;
  for (const [u, v] of outline) {
    half = Math.max(half, Math.abs(u));
    reach = Math.max(reach, hypot(u, v));
  }
  return { half, reach };
}

/**
 * A border of small outlines: one of them at each place along the contours at `depth`. A unit is
 * cut only where it lies wholly on the paper and keeps a bridge to every true edge, to every unit
 * before it and, by standing half a bridge clear of both fold lines, to every mirror image.
 * `spread` sets the units that many pitches apart: 1 but for a row thinned to fit its share.
 */
function strung(
  job: Job,
  where: Where,
  depth: number,
  pitch: number,
  spread: number,
  unit: (i: number, count: number, closed: boolean) => Outline,
  sided: boolean,
  every = 1,
): Row {
  const { plan, numbers } = job;
  const { spare, probe } = numbers.row;
  const need = (numbers.bridge + spare) * GRID;
  const need2 = need * need;
  const clear = (numbers.bridge / 2 + spare) * GRID;
  // The true edges as they stand around the wedge, as plain stretches of straight line. No unit
  // reaches farther from its place than its pitch.
  const sides: number[] = [];
  for (const ring of around(plan, job.voids, depth + pitch + numbers.bridge + probe, numbers))
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      sides.push(ring[j]!.x, ring[j]!.y, ring[i]!.x, ring[i]!.y);
  const near: number[] = [];
  const taken: { ring: Ring; box: readonly [number, number, number, number] }[] = [];
  const row: Row = { removal: [], placed: 0, kept: 0 };
  for (const line of stretches(job.edges, where, depth, numbers)) {
    const middles = placesAlong(line, pitch * spread, numbers, false, every);
    for (let i = 0; i < middles.length; i++) {
      const [px, py] = pointAt(line, middles[i]!);
      const x = rounded(px, numbers);
      const y = rounded(py, numbers);
      if (!job.here(x, y)) continue;
      row.placed++;
      const outline = unit(i, middles.length, line.closed);
      const { half, reach } = spanOf(outline);
      // The line's direction here: from half the unit's length before its place to as far after.
      const [qx, qy] = pointAt(line, middles[i]! - half);
      const [rx, ry] = pointAt(line, middles[i]! + half);
      const ax = rounded(qx, numbers);
      const ay = rounded(qy, numbers);
      const long = hypot(rounded(rx, numbers) - ax, rounded(ry, numbers) - ay);
      if (long < numbers.shortest) continue;
      const tx = (rounded(rx, numbers) - ax) / long;
      const ty = (rounded(ry, numbers) - ay) / long;
      // The true edges near enough to matter to this unit.
      const gx = x * GRID;
      const gy = y * GRID;
      const within = (Math.max(depth, reach + numbers.bridge + spare) + 2 * probe) * GRID;
      near.length = 0;
      for (let t = 0; t < sides.length; t += 4) {
        const sx0 = sides[t]!;
        const sy0 = sides[t + 1]!;
        const sx1 = sides[t + 2]!;
        const sy1 = sides[t + 3]!;
        if (
          Math.min(sx0, sx1) - gx > within ||
          gx - Math.max(sx0, sx1) > within ||
          Math.min(sy0, sy1) - gy > within ||
          gy - Math.max(sy0, sy1) > within
        )
          continue;
        near.push(sx0, sy0, sx1, sy1);
      }
      const farFromEdges = (fx: number, fy: number): number => {
        let best = Infinity;
        for (let t = 0; t < near.length; t += 4)
          best = Math.min(
            best,
            toSegment(fx, fy, near[t]!, near[t + 1]!, near[t + 2]!, near[t + 3]!),
          );
        return best;
      };
      // The edge's side of the line: v runs toward it.
      let nx = -ty;
      let ny = tx;
      if (sided) {
        const off = probe * GRID;
        if (farFromEdges(gx - nx * off, gy - ny * off) < farFromEdges(gx + nx * off, gy + ny * off))
          [nx, ny] = [ty, -tx];
      }
      const ring: Ring = [];
      for (const [u, v] of outline) {
        const p = onGrid((x + u * tx + v * nx) * GRID, (y + u * ty + v * ny) * GRID, numbers);
        const last = ring[ring.length - 1];
        if (!last || !same(last, p)) ring.push(p);
      }
      if (ring.length > 1 && same(ring[0]!, ring[ring.length - 1]!)) ring.pop();
      if (ring.length < 3) continue;
      if (ringArea(ring) < 0) ring.reverse();
      // Clear of both folds, so of every mirror image.
      if (!ring.every((p) => p.y >= clear && fromFoldB(job, p.x, p.y) >= clear)) continue;
      // On the paper, a bridge from every true edge. Where the place itself is far enough from
      // them all there is nothing more to ask.
      if (!containsPoint(job.paper, [ring[0]!.x / GRID, ring[0]!.y / GRID])) continue;
      const box = boxOf(ring);
      if (farFromEdges(gx, gy) < squared(reach * GRID + need)) {
        let free = true;
        for (let t = 0; t < near.length && free; t += 4) {
          // A stretch of edge whose box is a bridge from the unit's box is that far from it.
          if (
            Math.min(near[t]!, near[t + 2]!) - box[2] >= need ||
            box[0] - Math.max(near[t]!, near[t + 2]!) >= need ||
            Math.min(near[t + 1]!, near[t + 3]!) - box[3] >= need ||
            box[1] - Math.max(near[t + 1]!, near[t + 3]!) >= need
          )
            continue;
          const side: Ring = [
            { x: near[t]!, y: near[t + 1]! },
            { x: near[t + 2]!, y: near[t + 3]! },
          ];
          free =
            cornersClear(ring, side, need2) &&
            cornersClear(side, ring, need2) &&
            !containsPoint([ring], [side[0]!.x / GRID, side[0]!.y / GRID]);
        }
        if (!free) continue;
      }
      let apartFromAll = true;
      for (const other of taken) {
        if (
          box[0] - other.box[2] >= need ||
          other.box[0] - box[2] >= need ||
          box[1] - other.box[3] >= need ||
          other.box[1] - box[3] >= need
        )
          continue;
        if (!ringsApart(ring, other.ring, need2)) {
          apartFromAll = false;
          break;
        }
      }
      if (!apartFromAll) continue;
      taken.push({ ring, box });
      row.removal.push(ring);
      row.kept++;
    }
  }
  return row;
}

/** A row's stamp at its size for an amount, and how far along the contour the next one stands. */
function stampUnit(
  stamp: StampId,
  amount: number,
  numbers: DecorNumbers,
): { one: Outline; pitch: number } {
  const one = stamped(stamp, curve(numbers.stamps.size, amount, numbers), numbers);
  const pitch = rounded(2 * spanOf(one).half, numbers) + curve(numbers.stamps.gap, amount, numbers);
  return { one, pitch };
}

/** The radius of the largest disc about an outline's own middle that it holds; 0 when none. */
function coreOf(outline: Outline): number {
  const ring = outline.map(([u, v]) => ({ x: u * GRID, y: v * GRID }));
  return containsPoint([ring], [0, 0]) ? farFrom([ring], 0, 0) : 0;
}

/**
 * Where the units of a row of Beads or of a stamp would stand, before any is asked whether it
 * fits, and the disc round its place that a unit covers however it is turned. Far cheaper than the
 * row itself, for a caller that can tell from it that too few would fit.
 */
export function rowPlaces(
  edges: TrueEdges,
  spec: DecorSpec & { readonly style: 'beads' | 'stamps' },
  numbers: DecorNumbers = DECOR,
): { at: Vec2[]; core: number } {
  const beaded = spec.style === 'beads';
  const bead = beadSize(spec.amount, numbers);
  const unit = beaded ? null : stampUnit(spec.stamp ?? STAMP_IDS[0], spec.amount, numbers);
  // A bead has corners: between them it reaches a little less far than its radius.
  const core = unit ? coreOf(unit.one) : bead.r * Math.cos(Math.PI / numbers.beads.sides);
  const pitch = unit ? unit.pitch : bead.pitch;
  const depth = rounded(spec.depth, numbers);
  const at: Vec2[] = [];
  for (const line of stretches(edges, spec.where as Where, depth, numbers))
    for (const s of placesAlong(line, pitch, numbers)) at.push(placeAt(line, s, numbers));
  return { at, core };
}

/** One of the borders of small outlines, at its sizes for an amount. */
function border(
  job: Job,
  style: Strung,
  where: Where,
  depth: number,
  amount: number,
  stamp: StampId,
  spread: number,
): Row {
  const { numbers } = job;
  switch (style) {
    case 'eyelets': {
      const { sides, every } = numbers.eyelets;
      const small = eyelet(curve(numbers.eyelets.small, amount, numbers), sides, numbers);
      const large = eyelet(curve(numbers.eyelets.large, amount, numbers), sides, numbers);
      const pitch =
        curve(numbers.eyelets.small, amount, numbers) +
        curve(numbers.eyelets.large, amount, numbers) +
        curve(numbers.eyelets.gap, amount, numbers);
      // The large one leads each set round a closed row; from fold to fold it stands in the
      // middle of its set, so the sets run on through the row's mirror image.
      const lead = (closed: boolean): number => (closed ? 0 : (every - 1) / 2);
      return strung(
        job,
        where,
        depth,
        pitch,
        spread,
        (i, count, closed) => (count % every === 0 && i % every === lead(closed) ? large : small),
        false,
        every,
      );
    }
    case 'stitches': {
      const dash = curve(numbers.stitches.dash, amount, numbers);
      const one = bar(dash, numbers.stitches.width);
      const pitch = dash + curve(numbers.stitches.gap, amount, numbers);
      return strung(job, where, depth, pitch, spread, () => one, false);
    }
    case 'teardrops': {
      const one = drop(curve(numbers.teardrops.long, amount, numbers), numbers);
      const pitch = 2 * spanOf(one).half + curve(numbers.teardrops.gap, amount, numbers);
      return strung(job, where, depth, pitch, spread, () => one, true);
    }
    case 'leaves': {
      const long = curve(numbers.leaves.long, amount, numbers);
      const out = leafOf(long, 1, numbers);
      const back = leafOf(long, -1, numbers);
      const pitch = long + curve(numbers.leaves.gap, amount, numbers);
      return strung(job, where, depth, pitch, spread, (i) => (i % 2 === 0 ? out : back), true);
    }
    case 'ladder': {
      const one = bar(numbers.ladder.width, curve(numbers.ladder.long, amount, numbers));
      const pitch = numbers.ladder.width + curve(numbers.ladder.rung, amount, numbers);
      return strung(job, where, depth, pitch, spread, () => one, false);
    }
    case 'stamps': {
      const { one, pitch } = stampUnit(stamp, amount, numbers);
      return strung(job, where, depth, pitch, spread, () => one, true);
    }
  }
}

/**
 * The lattices a fill's dots can stand on, in a fixed order. A share link stores a lattice as its
 * index here, so this list is a file format: append only, never reorder or remove.
 */
export const DECOR_LATTICES = ['honeycomb', 'dots'] as const;
export type FillLattice = (typeof DECOR_LATTICES)[number];

/** True for a style that stands on a lattice: only such a style's source names one. */
export const takesLattice = (style: DecorStyle): boolean => style === 'graded';

/**
 * How far a point of the wedge stands from the nearest true edge, in paper units, told apart up
 * to `reach` and no farther: the true edges within that of the wedge, as plain line segments.
 */
function openness(job: Job, reach: number): (x: number, y: number) => number {
  const near = around(job.plan, job.voids, reach, job.numbers);
  return (x, y) => {
    const gx = x * GRID;
    const gy = y * GRID;
    let best = Infinity;
    for (const ring of near) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j]!;
        const b = ring[i]!;
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const l2 = vx * vx + vy * vy;
        const t = l2 > 0 ? Math.min(1, Math.max(0, ((gx - a.x) * vx + (gy - a.y) * vy) / l2)) : 0;
        const dx = gx - a.x - vx * t;
        const dy = gy - a.y - vy * t;
        best = Math.min(best, dx * dx + dy * dy);
      }
    }
    return Math.min(reach, Math.sqrt(best) / GRID);
  };
}

/**
 * Graded fill: dots on a lattice over the open paper, small beside the true edges and full size
 * where the paper is most open. The lattice belongs to the sheet and has both fold lines as
 * mirror lines (the header says how it is laid), so it runs on across every fold of the open
 * flake. A dot whose place is on a fold line is cut there whole, half in this wedge; every other
 * dot stands clear of the folds.
 */
function graded(job: Job, amount: number, lattice: FillLattice): Row {
  const { numbers } = job;
  const { sides, least, margin, full, span, inside } = numbers.graded;
  const spacing = curve(numbers.graded.spacing, amount, numbers);
  const radius = curve(numbers.graded.radius, amount, numbers);
  const [rowShare, alongShare] = numbers.graded.lattices[lattice];
  const rowGap = spacing * rowShare;
  const distance = openness(job, full);
  const spots: { x: number; y: number; open: number; a: boolean; b: boolean }[] = [];
  let widest = 0;
  const spot = (px: number, py: number, a: boolean, b: boolean): void => {
    const x = rounded(px, numbers);
    const y = rounded(py, numbers);
    if (!job.here(x, y)) return;
    // A place on a fold line is asked about a step inside the wedge, where the answer is plain.
    const step = margin * inside;
    const within: Vec2 =
      a && b
        ? [x + step, y + (step * job.fold.halfSin) / job.fold.halfCos]
        : a
          ? [x, y + step]
          : b
            ? [x + job.sin * step, y - job.cos * step]
            : [x, y];
    if (!containsPoint(job.paper, within)) return;
    const open = distance(x, y);
    if (open < margin) return;
    widest = Math.max(widest, open);
    spots.push({ x, y, open, a, b });
  };
  // The center is on both folds.
  spot(0, 0, true, true);
  // A row's length from fold B to fold A, in half steps along it, is this for every row gap.
  const halves = (2 * rowShare * job.fold.tan) / alongShare;
  const rows = Math.floor(numbers.graded.rows / rowGap);
  for (let k = 1; k <= rows; k++) {
    const count = nearest(k * halves, numbers);
    if (count < 1) continue;
    const reach = k * rowGap;
    // The row's end on fold B, and its end on fold A.
    const bx = reach * job.cos;
    const by = reach * job.sin;
    const ax = reach / job.cos;
    for (let j = k % 2; j <= count; j += 2) {
      if (j === 0) spot(bx, by, false, true);
      else if (j === count) spot(ax, 0, true, false);
      else spot(bx + ((ax - bx) * j) / count, by - (by * j) / count, false, false);
    }
  }
  const top = Math.max(margin + span, widest);
  const taken: Unit[] = [];
  const row: Row = { removal: [], placed: spots.length, kept: 0 };
  for (const at of spots) {
    const t = Math.min(1, (at.open - margin) / (top - margin));
    const r = rounded(radius * (least + (1 - least) * t), numbers);
    if (at.open < r + numbers.bridge) continue;
    const clearA = at.a || at.y >= r + numbers.bridge / 2;
    const clearB = at.b || fromFoldB(job, at.x, at.y) >= r + numbers.bridge / 2;
    // A dot on one fold line stands clear of the other; the one at the center is on both.
    if (!clearA || !clearB) continue;
    const unit = unitOf([at.x, at.y], r);
    if (!apart(taken, unit, numbers.bridge)) continue;
    taken.push(unit);
    row.removal.push(roundHole(at.x, at.y, r, sides, numbers));
    row.kept++;
  }
  return row;
}

/**
 * Rings of beads: round holes on circles about the center, one to three of them by the amount.
 * Each circle is wanted at a distance of its own and tried there first, then a step nearer the
 * center, a step farther out, and so on as far as the slide; the first try where enough of its
 * places can hold a bead is cut. Across the wedge a circle has half a gap at each fold, so the
 * beads run on evenly round the open flake.
 */
function beadRings(job: Job, amount: number): Row {
  const { plan, numbers } = job;
  const { sides, at, slide, step, whole } = numbers.rings;
  const radius = curve(numbers.rings.radius, amount, numbers);
  const pitch = 2 * radius + curve(numbers.rings.gap, amount, numbers);
  const count = Math.min(at.length, 1 + Math.floor(amount * at.length));
  const need = radius + numbers.bridge;
  const distance = openness(job, 2 * need);
  const tries = Math.floor(steps(slide, numbers) / steps(step, numbers));
  const taken: Unit[] = [];
  const row: Row = { removal: [], placed: 0, kept: 0 };
  /** The beads a circle of this size can hold, and how many places it has where it was asked. */
  const circle = (size: number): { units: Unit[]; asked: number } => {
    // The wedge's share of the circle: one part in `layers` of the whole way round.
    const arc = (size * 2 * Math.PI) / plan.layers;
    const fit = Math.floor(steps(arc, numbers) / steps(pitch, numbers));
    const units: Unit[] = [];
    let asked = 0;
    for (let i = 0; i < fit; i++) {
      const [c, s] = turn(2 * i + 1, 2 * fit * plan.layers, numbers);
      const x = rounded(size * c, numbers);
      const y = rounded(size * s, numbers);
      if (!job.here(x, y)) continue;
      asked++;
      if (!containsPoint(job.paper, [x, y]) || distance(x, y) < need) continue;
      if (!clearOfFolds(job, x, y, radius)) continue;
      const unit = unitOf([x, y], radius);
      if (apart(taken, unit, numbers.bridge)) units.push(unit);
    }
    return { units, asked };
  };
  for (let k = 0; k < count; k++) {
    for (let t = 0; t <= 2 * tries; t++) {
      // Where it is wanted, then a step in, a step out, two steps in, and so on.
      const off = t % 2 === 1 ? -(t + 1) / 2 : t / 2;
      const size = rounded(at[k]! + off * step, numbers);
      const { units, asked } = circle(size);
      if (asked === 0 || units.length < whole * asked) continue;
      row.placed += asked;
      row.kept += units.length;
      for (const unit of units) {
        taken.push(unit);
        row.removal.push(roundHole(unit.at[0]!, unit.at[1]!, radius, sides, numbers));
      }
      break;
    }
  }
  return row;
}

/**
 * Rays: dots along both fold lines, and up the middle of the wedge where the wedges are few and
 * wide (`DECOR.rays.middle`), a spacing apart from the center out, graded as a Graded fill's are. A dot on a fold line is cut whole, half of it in
 * this wedge. At one distance the two fold lines have a dot each or neither, so every ray of the
 * open flake begins as far out as its neighbors; the middle line's dot is cut where it then
 * stands clear of both.
 */
function rays(job: Job, amount: number): Row {
  const { numbers } = job;
  const { least, margin, full, span, inside } = numbers.graded;
  const { sides } = numbers.rays;
  const spacing = curve(numbers.rays.spacing, amount, numbers);
  const radius = curve(numbers.rays.radius, amount, numbers);
  const distance = openness(job, full);
  interface Spot {
    x: number;
    y: number;
    open: number;
  }
  let widest = 0;
  let placed = 0;
  /** A place and how open it is; none where it was not asked for, is off the paper or by an edge. */
  const spot = (px: number, py: number, inX: number, inY: number): Spot | undefined => {
    const x = rounded(px, numbers);
    const y = rounded(py, numbers);
    if (!job.here(x, y)) return undefined;
    placed++;
    // A place on a fold line is asked about a step inside the wedge, where the answer is plain.
    const step = margin * inside;
    if (!containsPoint(job.paper, [x + inX * step, y + inY * step])) return undefined;
    const open = distance(x, y);
    if (open < margin) return undefined;
    widest = Math.max(widest, open);
    return { x, y, open };
  };
  const count = Math.floor(numbers.graded.rows / spacing);
  const sets: (readonly [Spot | undefined, Spot | undefined, Spot | undefined])[] = [];
  for (let k = 1; k <= count; k++) {
    const reach = k * spacing;
    sets.push([
      spot(reach, 0, 0, 1),
      spot(reach * job.cos, reach * job.sin, job.sin, -job.cos),
      job.plan.layers <= numbers.rays.middle
        ? spot(reach * job.fold.halfCos, reach * job.fold.halfSin, 0, 0)
        : undefined,
    ]);
  }
  const top = Math.max(margin + span, widest);
  const sized = (at: Spot | undefined): number | undefined => {
    if (!at) return undefined;
    const t = Math.min(1, (at.open - margin) / (top - margin));
    const r = rounded(radius * (least + (1 - least) * t), numbers);
    return at.open >= r + numbers.bridge ? r : undefined;
  };
  const taken: Unit[] = [];
  const row: Row = { removal: [], placed, kept: 0 };
  const cut = (at: Spot, r: number): void => {
    taken.push(unitOf([at.x, at.y], r));
    row.removal.push(roundHole(at.x, at.y, r, sides, numbers));
    row.kept++;
  };
  for (const [onA, onB, mid] of sets) {
    const ra = sized(onA);
    const rb = sized(onB);
    const half = numbers.bridge / 2;
    // A dot on one fold line stands clear of the other, and of the dot there.
    const a = onA && ra !== undefined && fromFoldB(job, onA.x, onA.y) >= ra + half;
    const b = onB && rb !== undefined && onB.y >= rb + half;
    const both =
      a &&
      b &&
      hypot(onA.x - onB.x, onA.y - onB.y) >= ra + rb + numbers.bridge &&
      apart(taken, unitOf([onA.x, onA.y], ra), numbers.bridge) &&
      apart(taken, unitOf([onB.x, onB.y], rb), numbers.bridge);
    // Where a fold line has no place at all (it is cut away there), the other is on its own.
    const lone = (at: Spot | undefined, r: number | undefined, ok: boolean | undefined): boolean =>
      !!at && r !== undefined && !!ok && apart(taken, unitOf([at.x, at.y], r), numbers.bridge);
    if (both) {
      cut(onA, ra);
      cut(onB, rb);
    } else if (!onB && lone(onA, ra, a)) cut(onA!, ra!);
    else if (!onA && lone(onB, rb, b)) cut(onB!, rb!);
    const rm = sized(mid);
    if (mid && rm !== undefined && clearOfFolds(job, mid.x, mid.y, rm)) {
      const unit = unitOf([mid.x, mid.y], rm);
      if (apart(taken, unit, numbers.bridge)) cut(mid, rm);
    }
  }
  return row;
}

// ------------------------------------------------------------------ a decoration

/** What a decoration is asked to be. This, rounded, is what a saved flake keeps of it. */
export interface DecorSpec {
  readonly style: DecorStyle;
  readonly where: Place;
  /** 0 to 1: how many and how large, together. */
  readonly amount: number;
  /** How far in from the edge, within the style's range. A fill has none: 0. */
  readonly depth: number;
  /** A fill's lattice: a honeycomb when none is named. */
  readonly lattice?: FillLattice;
  /** The unit of a row of a stamp: the first stamp of the list when none is named. */
  readonly stamp?: StampId;
  /** Keep the decoration to these patches; none means the whole sheet. */
  readonly patches?: readonly Patch[];
}

/** What a decoration came to. */
export interface Decoration {
  /** The holes to cut. Empty when it was refused. */
  readonly removal: Region;
  /** How many places the style offered, and how many passed the guards. */
  readonly placed: number;
  readonly kept: number;
  /** The amount and depth it was cut at: lower than asked when the guards had to ease it. */
  readonly amount: number;
  readonly depth: number;
  /** The paper with it cut, when it had to be tried on a copy to know it may be made. */
  readonly tried?: CutOutcome;
  /**
   * Why nothing was cut: `nothing` when the sheet has nothing the style applies to or no unit
   * fits, `harm` when it would loosen the flake or take too much of it at any amount, `invalid`
   * when what was asked is not something the style offers.
   */
  readonly refused?: 'nothing' | 'harm' | 'invalid';
}

function inPatches(patches: readonly Patch[], x: number, y: number): boolean {
  for (const patch of patches) {
    const dx = x - patch.x;
    const dy = y - patch.y;
    if (
      patch.shape === 'circle'
        ? dx * dx + dy * dy <= patch.size * patch.size
        : Math.abs(dx) <= patch.size && Math.abs(dy) <= patch.size
    )
      return true;
  }
  return false;
}

function jobOf(
  plan: FoldPlan,
  paper: Region,
  spec: DecorSpec,
  numbers: DecorNumbers,
  edges: TrueEdges,
): Job {
  const patches = spec.patches ?? [];
  const fold = foldOf(plan, numbers);
  return {
    plan,
    paper,
    edges,
    numbers,
    voids: voidsOf(edges, 'all'),
    cos: fold.cos,
    sin: fold.sin,
    fold,
    here: patches.length === 0 ? () => true : (x, y) => inPatches(patches, x, y),
  };
}

/**
 * The units of a style that fit at a depth and an amount; `spread` as in `strung`. Kept for the
 * paper: what was laid out to see whether it fits is not laid out again to be cut.
 */
function rowOf(job: Job, spec: DecorSpec, depth: number, amount: number, spread: number): Row {
  const kept = keptFor(job.edges, job.numbers).rows;
  let rows = kept.get(job.paper);
  if (!rows) {
    rows = new Map();
    kept.set(job.paper, rows);
  }
  const { style, where, lattice, stamp, patches } = spec;
  const key = JSON.stringify([style, where, lattice, stamp, patches, depth, amount, spread]);
  return keep(rows, key, () => layRow(job, spec, depth, amount, spread));
}

function layRow(job: Job, spec: DecorSpec, depth: number, amount: number, spread: number): Row {
  const { style } = spec;
  const where = spec.where as Where;
  switch (style) {
    case 'beads':
      return beads(job, where, depth, amount);
    case 'echo':
      return echo(job, where, depth, amount);
    case 'scallops':
      return bites(job, depth, amount);
    case 'graded':
      return graded(job, amount, spec.lattice ?? 'honeycomb');
    case 'rings':
      return beadRings(job, amount);
    case 'rays':
      return rays(job, amount);
    case 'pinking':
    case 'fringe':
    case 'picots':
      return trimmed(job, style, depth, amount);
    default:
      return border(job, style, where, depth, amount, spec.stamp ?? STAMP_IDS[0], spread);
  }
}

/**
 * The units of a decoration as they are first laid on a paper: what `decorate` starts from,
 * before it asks whether they take too much together or loosen the flake. For a caller that wants
 * to know where units would fit, and asks `decorate` for the decoration itself.
 */
export function laidOut(
  plan: FoldPlan,
  paper: Region,
  spec: DecorSpec,
  edges: TrueEdges,
  numbers: DecorNumbers = DECOR,
): Pick<Decoration, 'removal' | 'placed' | 'kept'> {
  const job = jobOf(plan, paper, spec, numbers, edges);
  return rowOf(job, spec, rounded(spec.depth, numbers), spec.amount, 1);
}

/** The shares of its depth an edge treatment is tried at on this paper. */
function sharesFor(paper: Region, numbers: DecorNumbers): readonly number[] {
  const { tries, fewer } = numbers.scallops;
  const corners = paper.reduce((sum, ring) => sum + ring.length, 0);
  return fewer.find((row) => corners > row.over)?.tries ?? tries;
}

/**
 * Work a decoration out on a paper. Nothing is cut here: the holes come back as a region for
 * `applyCut`, and they never leave the flake looser than it was. Hand `edges` in when the same
 * paper is decorated more than once (a preview that follows a slider): the contours and grown
 * outlines worked out for one request are kept beside them for the next, and the holes are the
 * same either way.
 */
export function decorate(
  plan: FoldPlan,
  paper: Region,
  spec: DecorSpec,
  numbers: DecorNumbers = DECOR,
  edges: TrueEdges = trueEdges(plan, paper, numbers),
): Decoration {
  const none = (refused: NonNullable<Decoration['refused']>): Decoration => ({
    removal: [],
    placed: 0,
    kept: 0,
    amount: spec.amount,
    depth: spec.depth,
    refused,
  });
  const style = DECOR_STYLES.includes(spec.style) ? DECOR_STYLE[spec.style] : undefined;
  // The format's ranges, not the offered ones: a saved flake may hold what is offered no more.
  const held = FORMAT_LIMITS.decor[spec.style];
  if (!style || !held.places.includes(spec.where)) return none('invalid');
  if (!(spec.amount >= 0 && spec.amount <= 1)) return none('invalid');
  // Less than a step outside is let through: the ends of an offered range are not on the grid.
  const asked = spec.depth * DECOR.grid;
  if (!(asked > held.depth[0] - 1 && asked < held.depth[1] + 1)) return none('invalid');
  const lattice = spec.lattice ?? 'honeycomb';
  if (!Object.hasOwn(numbers.graded.lattices, lattice)) return none('invalid');
  const stamp = spec.stamp ?? STAMP_IDS[0];
  if (!STAMP_IDS.includes(stamp)) return none('invalid');
  const job = jobOf(plan, paper, spec, numbers, edges);
  const sheet = regionArea(sheetRegion(plan));
  const edge = style.shelf === 'edges';
  const most = (edge ? numbers.edgeCap : numbers.cap) * sheet;
  // A bite stands half off the paper and a dot on a fold line half outside the wedge: only what
  // a decoration takes of the paper counts. The clean-up after a cut takes a little more: next
  // to nothing round a hole inside the paper, which has a bridge all round it, and whole slivers
  // of rim between bites. So an edge treatment is always measured again on the cut copy, and
  // anything else when its holes alone come near the cap.
  const taken = (removal: Region): number =>
    regionArea(intersect(removal, paper, FillRule.NonZero));
  const whole = regionArea(paper);
  // Only a border of small outlines is thinned past its least amount.
  const thin = isStrung(spec.style) ? numbers.row.thin : [];
  let harmed = false;
  for (const share of edge ? sharesFor(paper, numbers) : [1]) {
    const depth = rounded(spec.depth * share, numbers);
    for (let amount = spec.amount, wider = 0; ;) {
      const row = rowOf(job, spec, depth, amount, wider > 0 ? thin[wider - 1]! : 1);
      if (row.kept === 0) break;
      const took = taken(row.removal);
      let over = took > most;
      let tried: CutOutcome | undefined;
      if (!over && (edge || took > most - numbers.capNear * sheet)) {
        const cut = applyCut(plan, paper, row.removal);
        if (edge && (!holds(job, cut) || (spec.style !== 'scallops' && !fine(job, cut)))) {
          harmed = true;
          break;
        }
        over = whole - regionArea(cut.paper) > most;
        tried = cut;
      }
      if (over) {
        harmed = true;
        if (amount > 0) amount = Math.max(0, amount - numbers.ease);
        else if (wider < thin.length) wider++;
        else break;
        continue;
      }
      return { ...row, amount, depth, ...(tried ? { tried } : {}) };
    }
  }
  return none(harmed ? 'harm' : 'nothing');
}
