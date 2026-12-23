// Surprise: one random cut that always changes the paper and never lets go of a fold. A pure
// chooser: it takes a random source (`Math.random` in the app, a seeded one in tests), builds
// up to `SURPRISE.candidates` candidates, drops those a guard refuses, scores the rest and returns
// one of the best, or says why there is none.
//
// Every candidate is aimed. The calm map (`calm.ts`) says how much room each part of the paper
// has; a few targets are drawn from the calmest part, and at each a kind of cut is built, sized so
// that it reaches over at most its stage's `fill` of the room and so leaves a bridge to the cuts
// round it: a stamp on the target, a stamp on the nearest fold edge or rim, a notch in the nearest
// fold edge, a trim across a rim corner near by, a pattern patch on the target, or one of the sheet's
// stamps cut again one step beside itself (a row).
//
// A sheet keeps to a palette: two stamps and one pattern motif, read from the document (the first
// ones cut on the sheet, whoever cut them; the rest drawn from a seed taken from its first cut), so
// a flake repeats a few shapes at different sizes. The kind of the sheet's last cut is not offered
// next, and a kind is offered less the more of it the sheet has.
//
// The guards (`GUARD`) keep a sheet a flake however often Surprise is tapped. They are shares of
// the starting sheet, not of what is left: what one cut takes, what falls loose with it, the paper
// left, the sheet's reach and rim, the join, and the bridge beside the cut. A round or pointed
// sheet is judged against itself.
//
// A sheet has an arc (`SURPRISE.arc`). Its progress runs from 0 to 1 with the cuts on it and the
// paper taken, through three stages that blend into each other: Shape (notches, trims, edge
// stamps, large stamps; a cut takes a few percent), Detail (smaller stamps, patches, rows) and
// Adorn (small stamps, small patches and rows, each taking very little). An adorning cut is
// cosmetic by rule: it leaves the reach and the rim as they are and drops nothing but itself.
// When nothing more fits, the answer is `'ready'`: the only answer besides a cut.
//
// Candidates that pass are scored (`SURPRISE.score`): how well the cut uses the calmest room, how
// new its kind and its stamp are to the sheet, and how evenly the cut edges would then lie
// between the centre and the rim. Three things go before the score. While a sheet is being shaped
// and its rim is uncut, a cut in the rim goes before any other, so the silhouette leads. Once a
// sheet has a few cuts, a third of the way from centre to rim that has no cut edge yet is cut
// first, and a third that already holds most of the sheet's cuts is left alone, even for the
// rim's sake. The rim is cut once at most.

import {
  ALL_EDGES,
  EDGE,
  bandOf,
  SHEET_EDGES,
  bridgeBeside,
  bridgeWithin,
  calmMap,
  clearance,
  cutCentre,
  cutSpread,
  narrowestFoldNeck,
  nearestOn,
  outlineReach,
  paperOutline,
  mostRoom,
  pickTarget,
  rimLength as rimKept,
  shortestFoldRun,
  type CalmMap,
  type Outline,
} from './calm.ts';
import { EPS } from './constants.ts';
import { DECOR_PLACES, DECOR_STYLES } from './decor.ts';
import type { CutSource, FlakeDocument } from './document.ts';
import { QUANT, removalOf, replayDocument } from './document.ts';
import { fnv1a } from './naming.ts';
import {
  applyCut,
  containsPoint,
  joined,
  outlineRegion,
  regionArea,
  sheetRegion,
  toRings,
} from './paper.ts';
import type { Region } from './paper.ts';
import { MOTIFS, patternMetrics, patternRegion, type Motif, type PatternSpec } from './patterns.ts';
import { shapeSource, sheetMarks, sheetRim, startingShape, type StartingShape } from './shapes.ts';
import {
  placeStamp,
  stampOutline,
  STAMP_IDS,
  type StampId,
  type StampPlacement,
} from './stamps.ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

/** The kinds of cut Surprise makes. */
export const SURPRISE_KINDS = ['interior', 'edge', 'notch', 'trim', 'pattern', 'row'] as const;
export type SurpriseKind = (typeof SURPRISE_KINDS)[number];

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
   * weights, share range, patch sizes and fill run smoothly into the next stage's. The weights
   * are those of the kinds of cut (each column sums to 1); `share` is what one cut takes of the
   * sheet; `patch` is a pattern patch's radius; `fill` is the most of the room where a cut is
   * built that it reaches over, so a later cut may be made to leave more paper round it.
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
      weights: { interior: 0.25, edge: 0.25, notch: 0.3, trim: 0.1, pattern: 0.1, row: 0 },
    },
    detail: {
      until: 0.75,
      share: [0.01, 0.025],
      patch: [0.07, 0.14],
      fill: 0.7,
      weights: { interior: 0.3, edge: 0.1, notch: 0.1, trim: 0, pattern: 0.2, row: 0.3 },
    },
    adorn: {
      until: 1,
      share: [0.004, 0.01],
      patch: [0.05, 0.1],
      fill: 0.4,
      weights: { interior: 0.15, edge: 0.05, notch: 0, trim: 0, pattern: 0.25, row: 0.55 },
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

const between = (random: Random, [lo, hi]: readonly [number, number] | readonly number[]): number =>
  lo! + (hi! - lo!) * random();

/** The corner at the end of the A edge or the B edge, with the points it joins. */
function corner(plan: FoldPlan, atA: boolean): { at: Vec2; edge: Vec2; rim: Vec2 } {
  const w = plan.wedge;
  const o = w[0]!;
  const a = w[1]!;
  const b = w[w.length - 1]!;
  return atA ? { at: a, edge: o, rim: b } : { at: b, edge: o, rim: a };
}

const lerp = (p: Vec2, q: Vec2, t: number): Vec2 => [
  p[0] + (q[0] - p[0]) * t,
  p[1] + (q[1] - p[1]) * t,
];

const sub = (p: Vec2, q: Vec2): Vec2 => [p[0] - q[0], p[1] - q[1]];
const polar = (r: number, angle: number): Vec2 => [r * Math.cos(angle), r * Math.sin(angle)];

/** The stamps and the motif a sheet keeps to. */
export interface Palette {
  readonly stamps: readonly StampId[];
  readonly motif: Motif;
}

/** What the sheet already has, read from its document: what the next cut should differ from. */
interface Style {
  palette: Palette;
  /** The kind of the sheet's last cut, if it is one Surprise makes. */
  lastKind: SurpriseKind | null;
  /** How many cuts of each kind the sheet has. */
  counts: Record<SurpriseKind, number>;
  /** The stamp cut last, and the size each stamp was last cut at. */
  lastStamp: StampId | null;
  sizes: ReadonlyMap<StampId, number>;
  /** The stamps cut clear of the sheet's edges, oldest first: what a row may carry on from. */
  stamps: readonly StampPlacement[];
  /** How many cuts the sheet has in its rim: trims, and stamps hung on the rim. */
  rimCuts: number;
}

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

/** The stage at progress `p`: each number runs from one stage's into the next over the blend. */
export function surpriseStage(p: number): Stage {
  const { shape, detail, adorn, blend } = SURPRISE.arc;
  const toward = (until: number): number => Math.min(1, Math.max(0, (p - (until - blend)) / blend));
  const toDetail = toward(shape.until);
  const toAdorn = toward(detail.until);
  const mix = (a: number, b: number, c: number): number =>
    (a * (1 - toDetail) + b * toDetail) * (1 - toAdorn) + c * toAdorn;
  const pair = (key: 'share' | 'patch'): [number, number] => [
    mix(shape[key][0], detail[key][0], adorn[key][0]),
    mix(shape[key][1], detail[key][1], adorn[key][1]),
  ];
  const weights = {} as Record<SurpriseKind, number>;
  for (const kind of SURPRISE_KINDS)
    weights[kind] = mix(shape.weights[kind], detail.weights[kind], adorn.weights[kind]);
  return {
    p,
    weights,
    share: pair('share'),
    patch: pair('patch'),
    fill: mix(shape.fill, detail.fill, adorn.fill),
    adorning: toAdorn >= 1,
  };
}

/** What every candidate is built from: the paper, its calm map and the target on it. */
interface Aim {
  plan: FoldPlan;
  map: CalmMap;
  shape: StartingShape;
  style: Style;
  stage: Stage;
  /** The share of the sheet a cut is sized to take, and the sheet's area. */
  share: ShareRange;
  sheetArea: number;
  /** The places a row could carry on, the same for every target of one choice. */
  rows: readonly RowSpot[];
  /** The target's room as a share of the most room on the map: 1 at the calmest point. */
  calm: number;
  /** Where the cut is aimed, after the bisector snap. */
  target: Vec2;
  /** True when the target was snapped onto the bisector. */
  snapped: boolean;
  /** The distance from the target to the nearest outline: what a cut centred there may fill. */
  room: number;
  /** The nearest point of the sheet's own edges, and of the fold edges alone, if any is left. */
  edge: Anchor | null;
  fold: Anchor | null;
  /** The rim corner within a trim's reach of the target, if it is still paper. */
  corner: (Anchor & { atA: boolean }) | null;
}

/** A stamp that would carry a row on, and how calm its place is (as `Aim.calm`). */
interface RowSpot {
  placement: StampPlacement;
  calm: number;
}

/** A place on the paper's edge a cut is hung from. */
interface Anchor {
  at: Vec2;
  /** The `EDGE` kind of the edge it is on. */
  kind: number;
  /** The room there: the distance to the nearest edge other than the one it is on. */
  room: number;
}

/**
 * How far a cut may reach over the room where it is built: the allowed share of it, and never
 * so far that less than the narrowest bridge is left to the edges round it.
 */
const reachIn = (stage: Stage, room: number): number =>
  Math.min(stage.fill * room, room - SURPRISE.guards.bridge);

const reaches = new Map<StampId, number>();
const areas = new Map<StampId, number>();

/** The farthest point of a stamp's unit outline from its centre. */
function unitReach(id: StampId): number {
  let far = reaches.get(id);
  if (far !== undefined) return far;
  far = 0;
  for (const p of stampOutline(id)) far = Math.max(far, hypot(p[0], p[1]));
  reaches.set(id, far);
  return far;
}

/** The area of a stamp's unit outline. */
function unitArea(id: StampId): number {
  let area = areas.get(id);
  if (area !== undefined) return area;
  const ring = stampOutline(id);
  area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    area += (ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1]) / 2;
  area = Math.abs(area);
  areas.set(id, area);
  return area;
}

/** A candidate, and the share of the room allowed it that it uses (0 to 1). */
interface Candidate {
  cut: Surprise;
  use: number;
  /** How calm its place is, when it was not built at the target. */
  calm?: number;
}

/** True when a stamp of `size` is neither clearly larger nor clearly smaller than its last use. */
function likeLast(style: Style, stamp: StampId, size: number): boolean {
  const last = style.sizes.get(stamp);
  const { resize } = SURPRISE.palette;
  return last !== undefined && size < last * resize && size > last / resize;
}

/**
 * A stamp from the sheet's palette, sized to take the stage's share of the sheet (`onPaper` is
 * the part of it that lies on the paper: half for one hung on an edge) and no larger than fills
 * `room` to the allowed share; null if none fits. The stamp not used last goes first, at a size
 * clearly different from its last use: larger when the room and the stage hold that, else
 * smaller. `use` is the share of the allowed size taken.
 */
function sizedStamp(
  aim: Aim,
  room: number,
  onPaper: number,
  random: Random,
): { stamp: StampId; size: number; use: number } | null {
  const { style } = aim;
  const reach = reachIn(aim.stage, room);
  const { resize } = SURPRISE.palette;
  const floor = SURPRISE.stampFloor;
  const order = style.palette.stamps.toSorted(
    (p, q) => Number(p === style.lastStamp) - Number(q === style.lastStamp),
  );
  let spare: { stamp: StampId; size: number; use: number } | null = null;
  for (const stamp of order) {
    const most = Math.min(reach / unitReach(stamp), SURPRISE.stampMost);
    if (most < floor) continue;
    // The sizes at which the stamp takes the least and the most of the stage's share.
    const sizeFor = (share: number): number =>
      Math.sqrt((share * aim.sheetArea) / (unitArea(stamp) * onPaper));
    const top = Math.min(most, Math.max(floor, sizeFor(aim.share[1])));
    const low = Math.min(top, Math.max(floor, sizeFor(aim.share[0])));
    let size = between(random, [low, top]);
    if (likeLast(style, stamp, size)) {
      const last = style.sizes.get(stamp)!;
      if (last * resize <= top) size = between(random, [last * resize, top]);
      else if (last / resize >= floor) size = between(random, [floor, last / resize]);
      else {
        spare ??= { stamp, size, use: size / top };
        continue;
      }
    }
    return { stamp, size, use: size / top };
  }
  return spare;
}

const stampSteps = 360 / SURPRISE.stampStepDeg;
const stampStep = (Math.PI * 2) / stampSteps;

function stampSurprise(
  kind: SurpriseKind,
  placement: StampPlacement,
  target: Vec2,
  use: number,
): Candidate {
  return {
    cut: {
      source: { tool: 'stamp', placement, keep: 0 },
      guide: placeStamp(placement),
      closed: true,
      kind,
      target,
    },
    use,
  };
}

/** A stamp centred on the target, pointing along the ray from the centre to it. */
function interiorCandidate(aim: Aim, random: Random): Candidate | null {
  const sized = sizedStamp(aim, aim.room, 1, random);
  if (!sized) return null;
  const { stamp, size, use } = sized;
  // The unit shapes point up, so a quarter turn back lays that along the ray. On the bisector
  // the turn is exact, so the stamp mirrors onto itself; elsewhere it is rounded to a step.
  const along = Math.atan2(aim.target[1], aim.target[0]) - Math.PI / 2;
  const rotation = aim.snapped ? along : Math.round(along / stampStep) * stampStep;
  return stampSurprise(
    'interior',
    { stamp, size, x: aim.target[0], y: aim.target[1], stretch: 1, rotation },
    aim.target,
    use,
  );
}

/** True when the sheet's rim has had the cuts Surprise gives it. */
const rimDone = (style: Style): boolean => style.rimCuts >= SURPRISE.rimCuts;

/**
 * The edge an edge stamp hangs on: a fold edge or the rim; a fold edge only when adorning, or
 * when the rim has had its cuts.
 */
const hangOn = (aim: Aim): Anchor | null =>
  aim.stage.adorning || rimDone(aim.style) ? aim.fold : aim.edge;

/** A stamp centred on the point of the sheet's own edge (a fold edge or the rim) nearest the target. */
function edgeCandidate(aim: Aim, random: Random): Candidate | null {
  // Half of it hangs off the paper, so its room is what lies beyond the edge it sits on.
  const anchor = hangOn(aim);
  const sized = anchor && sizedStamp(aim, anchor.room, SURPRISE.hung, random);
  if (!sized) return null;
  const { stamp, size, use } = sized;
  const rotation = Math.floor(random() * stampSteps) * stampStep;
  return stampSurprise(
    'edge',
    { stamp, size, x: anchor.at[0], y: anchor.at[1], stretch: 1, rotation },
    aim.target,
    use,
  );
}

/** The reflection that carries the A edge onto the B edge. */
function mirrorToB(plan: FoldPlan, p: Vec2): Vec2 {
  const c = Math.cos(plan.omega);
  const s = Math.sin(plan.omega);
  return [p[0] * c + p[1] * s, p[0] * s - p[1] * c];
}

/** A V or an arc cut into the fold edge nearest the target, opposite the target along the edge. */
function notchCandidate(aim: Aim, random: Random): Candidate | null {
  const anchor = aim.fold;
  if (!anchor) return null;
  const clear = reachIn(aim.stage, anchor.room);
  const depth = Math.min(between(random, SURPRISE.notchDepth), clear);
  if (depth < SURPRISE.notchFloor) return null;
  const width = Math.min(depth * between(random, SURPRISE.notchWidth), clear * 2);
  const x0 = hypot(anchor.at[0], anchor.at[1]) - width / 2;
  const x1 = x0 + width;
  const out = SURPRISE.overshoot;
  const path: Vec2[] = [[x0, -out]];
  if (random() < SURPRISE.arcShare) {
    for (let i = 0; i <= SURPRISE.arcPoints; i++) {
      const t = (i / SURPRISE.arcPoints) * Math.PI;
      path.push([x0 + (width / 2) * (1 - Math.cos(t)), depth * Math.sin(t)]);
    }
  } else {
    path.push([x0, 0], [(x0 + x1) / 2, depth], [x1, 0]);
  }
  path.push([x1, -out]);
  const guide = anchor.kind === EDGE.foldA ? path : path.map((p) => mirrorToB(aim.plan, p));
  return {
    cut: {
      source: { tool: 'scissors', closed: false, points: guide, keep: 0 },
      guide,
      closed: false,
      kind: 'notch',
      target: aim.target,
    },
    use: depth / clear,
  };
}

/** A straight or arced stroke across the rim corner near the target. */
function trimCandidate(aim: Aim, random: Random): Candidate | null {
  if (!aim.corner) return null;
  const { at, atA } = aim.corner;
  // The stroke stays clear of the cuts round the corner.
  const clear = reachIn(aim.stage, aim.corner.room);
  const { aEnd, bEnd } = sheetMarks(aim.plan, aim.shape);
  const far = hypot(at[0], at[1]);
  const rimLength = hypot(aEnd[0] - bEnd[0], aEnd[1] - bEnd[1]);
  const reach = (side: number): number =>
    Math.min(between(random, SURPRISE.trimReach), side * SURPRISE.trimSide, clear);
  const alongFold = reach(far);
  const alongRim = reach(rimLength);
  if (Math.min(alongFold, alongRim) < SURPRISE.trimFloor) return null;
  const p: Vec2 = [at[0] * (1 - alongFold / far), at[1] * (1 - alongFold / far)];
  // The rim is followed by angle, so the end lies on a round sheet's arc as on a straight side.
  // The turn stays inside the wedge: on a narrow sheet the run would pass the other fold.
  const turn = Math.min(alongRim / far, aim.plan.omega * SURPRISE.trimSide);
  const angle = atA ? turn : aim.plan.omega - turn;
  const q = polar(sheetRim(aim.plan, aim.shape)(angle), angle);
  // Carry both ends a little past the paper's edge so the line cuts clean through.
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const l = hypot(dx, dy);
  if (l < EPS) return null;
  const e = SURPRISE.overshoot;
  const ux = (dx / l) * e;
  const uy = (dy / l) * e;
  const path: Vec2[] = [[p[0] - ux, p[1] - uy]];
  if (random() < SURPRISE.trimArcShare) {
    // Bulge toward the corner so the piece taken has a curved edge.
    const bulge = l * SURPRISE.trimBulge;
    const mid: Vec2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const toward: Vec2 = sub(at, mid);
    const tl = hypot(toward[0], toward[1]) || 1;
    for (let i = 1; i < SURPRISE.arcPoints; i++) {
      const t = i / SURPRISE.arcPoints;
      const k = Math.sin(t * Math.PI) * bulge;
      path.push([p[0] + dx * t + (toward[0] / tl) * k, p[1] + dy * t + (toward[1] / tl) * k]);
    }
  } else {
    path.push(p, q);
  }
  path.push([q[0] + ux, q[1] + uy]);
  return {
    cut: {
      source: { tool: 'scissors', closed: false, points: path, keep: 0 },
      guide: path,
      closed: false,
      kind: 'trim',
      target: aim.target,
    },
    use: Math.min(1, Math.min(alongFold, alongRim) / clear),
  };
}

const densest = new Map<Motif, number | null>();

/**
 * The densest setting at which a motif's holes still leave the narrowest bridge between them, or
 * null when even its sparsest lattice does not. Measured once a motif: the gap between the holes
 * of a sparse probe patch, which grows in step with the spacing.
 */
function densestWith(motif: Motif): number | null {
  const known = densest.get(motif);
  if (known !== undefined) return known;
  const { bridge } = SURPRISE.guards;
  const sparse = patternMetrics(motif, 0).spacing;
  const dense = patternMetrics(motif, 1).spacing;
  const size = sparse * SURPRISE.probe;
  const far = size * 2;
  const ground = outlineRegion([
    [
      [-far, -far],
      [far, -far],
      [far, far],
      [-far, far],
    ],
  ]);
  const holes = patternRegion(ground, {
    motif,
    density: 0,
    angle: 0,
    patches: [{ shape: 'circle', x: 0, y: 0, size }],
  });
  const gap = bridgeWithin(toRings(holes), sparse);
  let most: number | null = null;
  if (gap >= bridge && Number.isFinite(gap)) {
    // The spacing at which the gap is the bridge, as a density, rounded down to a stored step.
    const needed = (sparse * bridge) / gap;
    const density = Math.min(1, (sparse - needed) / (sparse - dense));
    most = Math.floor(density * QUANT.ratio) / QUANT.ratio;
  }
  densest.set(motif, most);
  return most;
}

/** The motifs Surprise can cut: those whose holes can leave the bridge between them. */
const usableMotifs = (): Motif[] => MOTIFS.filter((motif) => densestWith(motif) !== null);

/** The largest patch the room at the target holds with a bridge to spare round its holes. */
const patchRoom = (aim: Aim): number => aim.room - SURPRISE.guards.bridge;

/** True when the sheet's motif can be cut and the target has room for the stage's least patch. */
const patchFits = (aim: Aim): boolean =>
  densestWith(aim.style.palette.motif) !== null && patchRoom(aim) >= aim.stage.patch[0];

/** A round patch of the sheet's motif centred on the target, its radius within the room there. */
function patternCandidate(aim: Aim, random: Random): Candidate | null {
  const most = densestWith(aim.style.palette.motif);
  if (most === null || !patchFits(aim)) return null;
  const at = aim.target;
  const size = Math.min(between(random, aim.stage.patch), patchRoom(aim));
  const spec: PatternSpec = {
    motif: aim.style.palette.motif,
    density: Math.min(between(random, SURPRISE.density), most),
    angle: 0,
    patches: [{ shape: 'circle', x: at[0], y: at[1], size }],
  };
  const guide: Vec2[] = Array.from({ length: SURPRISE.patchCorners }, (_, k): Vec2 => {
    const t = (k / SURPRISE.patchCorners) * Math.PI * 2;
    return [at[0] + size * Math.cos(t), at[1] + size * Math.sin(t)];
  });
  return {
    cut: {
      source: { tool: 'pattern', spec, keep: 0 },
      guide,
      closed: true,
      kind: 'pattern',
      target: at,
    },
    use: size / patchRoom(aim),
  };
}

/** From one stamp of a row to the next: their reach twice over, and the paper left between. */
const rowStep = (stamp: StampId, size: number): number =>
  size * unitReach(stamp) * 2 + SURPRISE.guards.bridge * SURPRISE.row.gap;

/**
 * The places where one of the sheet's latest stamps could be cut again beside itself: a step on
 * round the centre either way (unfolded, a ring of them) and a step in or out along its ray.
 * A place counts when it is on the paper with a bridge to spare all round, and the stamp takes
 * a share of the sheet inside `range`.
 */
function rowSpots(
  paper: Region,
  map: CalmMap,
  style: Style,
  range: ShareRange,
  sheetArea: number,
  most: number,
): RowSpot[] {
  const spots: RowSpot[] = [];
  for (const from of style.stamps.slice(-SURPRISE.row.back)) {
    const share = (unitArea(from.stamp) * from.size * from.size * from.stretch) / sheetArea;
    if (share < range[0] || share > range[1]) continue;
    const reach = from.size * unitReach(from.stamp) * Math.max(1, from.stretch);
    const step = rowStep(from.stamp, from.size);
    const radius = hypot(from.x, from.y);
    const angle = Math.atan2(from.y, from.x);
    // A chord of `step` at this radius; too near the centre there is no such turn.
    const turn = step < radius * 2 ? 2 * Math.asin(step / (radius * 2)) : null;
    const places: [number, number, number][] = [
      [radius + step, angle, 0],
      [radius - step, angle, 0],
    ];
    if (turn !== null) places.push([radius, angle + turn, turn], [radius, angle - turn, -turn]);
    for (const [r, a, turned] of places) {
      if (r <= 0) continue;
      const at = polar(r, a);
      if (!containsPoint(paper, at)) continue;
      const room = clearance(map.outline, at, ALL_EDGES);
      if (room < reach + SURPRISE.guards.bridge) continue;
      spots.push({
        placement: { ...from, x: at[0], y: at[1], rotation: from.rotation + turned },
        calm: most > EPS ? Math.min(1, room / most) : 0,
      });
    }
  }
  return spots;
}

/** One of the sheet's stamps cut again beside itself, at the same size. */
function rowCandidate(aim: Aim, random: Random): Candidate | null {
  const spot = aim.rows[Math.floor(random() * aim.rows.length)];
  if (!spot) return null;
  const { placement, calm } = spot;
  return { ...stampSurprise('row', placement, [placement.x, placement.y], 1), calm };
}

const BUILD: Record<SurpriseKind, (aim: Aim, random: Random) => Candidate | null> = {
  interior: interiorCandidate,
  edge: edgeCandidate,
  notch: notchCandidate,
  trim: trimCandidate,
  pattern: patternCandidate,
  row: rowCandidate,
};

/** True when the room holds one of the sheet's stamps at the floor size or larger. */
const stampFits = (style: Style, stage: Stage, room: number): boolean =>
  style.palette.stamps.some((id) => reachIn(stage, room) / unitReach(id) >= SURPRISE.stampFloor);

/** A kind's weight on this sheet: its weight at this stage, less the more of it the sheet has. */
const weightOf = (style: Style, stage: Stage, kind: SurpriseKind): number =>
  stage.weights[kind] / (1 + style.counts[kind]);

/**
 * The kinds that can be built at this target at all, each with its weight. The kind of the
 * sheet's last cut is not among them, nor is a kind the stage gives no weight.
 */
function kindsAt(aim: Aim): [SurpriseKind, number][] {
  const hung = hangOn(aim);
  const fits: Record<SurpriseKind, boolean> = {
    interior: stampFits(aim.style, aim.stage, aim.room),
    edge: hung !== null && stampFits(aim.style, aim.stage, hung.room),
    notch: aim.fold !== null && reachIn(aim.stage, aim.fold.room) >= SURPRISE.notchFloor,
    trim:
      aim.corner !== null &&
      !rimDone(aim.style) &&
      reachIn(aim.stage, aim.corner.room) >= SURPRISE.trimFloor,
    pattern: patchFits(aim),
    row: aim.rows.length > 0,
  };
  return SURPRISE_KINDS.filter(
    (kind) => fits[kind] && kind !== aim.style.lastKind && aim.stage.weights[kind] > 0,
  ).map((kind) => [kind, weightOf(aim.style, aim.stage, kind)]);
}

/** The point of the edges in `mask` nearest the target, with the room beyond its own edge. */
function anchorOn(map: CalmMap, target: Vec2, mask: number): Anchor | null {
  const near = nearestOn(map.outline, target, mask);
  if (!near) return null;
  return { ...near, room: clearance(map.outline, near.at, ALL_EDGES & ~near.kind) };
}

/** The rim corner a trim would cross for this target: the nearer one, if within reach and paper. */
function cornerNear(
  plan: FoldPlan,
  map: CalmMap,
  shape: StartingShape,
  target: Vec2,
): Aim['corner'] {
  const { aEnd, bEnd } = sheetMarks(plan, shape);
  const toA = hypot(target[0] - aEnd[0], target[1] - aEnd[1]);
  const toB = hypot(target[0] - bEnd[0], target[1] - bEnd[1]);
  const atA = toA <= toB;
  const at = atA ? aEnd : bEnd;
  if (Math.min(toA, toB) > SURPRISE.trimReach[1]) return null;
  if (clearance(map.outline, at, SHEET_EDGES) > SURPRISE.calm.onSheet) return null;
  return { at, atA, kind: EDGE.rim, room: clearance(map.outline, at, EDGE.cut) };
}

/** What the chooser may know beyond the paper: the document the paper was cut from. */
export interface SurpriseContext {
  readonly doc: FlakeDocument;
  /**
   * The paper after 0, 1, … of the document's cuts, as a history keeps them. They say what a cut
   * did to the rim; without them the document is replayed when that has to be known.
   */
  readonly papers?: readonly Region[];
  /**
   * A clock in milliseconds (`performance.now` in the app). With one, a choice that has a
   * candidate stops building more at `SURPRISE.budgetMs` and takes the best it has; without one
   * it builds them all, and the same random source always gives the same cut.
   */
  readonly now?: () => number;
}

/**
 * The calm map Surprise aims by. With a document it knows what the sheet started as (a round or
 * pointed sheet's rim is not a cut edge) and where the last cuts of any tool were made; without
 * one the sheet is taken as plain and nothing as recent.
 */
export function surpriseMap(
  plan: FoldPlan,
  paper: Region,
  context?: SurpriseContext,
): { map: CalmMap; shape: StartingShape } {
  const shape = context ? startingShape(context.doc) : 'plain';
  const made = context ? madeOn(context.doc, shape) : [];
  // A decoration has no middle to be recent about: the last cuts that have one count.
  const recent = made
    .map(cutCentre)
    .filter((c) => c !== null)
    .slice(-SURPRISE.recentCuts);
  return { map: calmMap(plan, paper, shape, recent, SURPRISE.calm), shape };
}

/** A small seeded random source (mulberry32): the same numbers for the same seed. */
function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A seed from a stored cut: a hash of the whole steps its numbers stand for. A decoration is
 * hashed by its style and place, as their numbers in the lists, and its amount and depth.
 */
function seedOf(source: CutSource): number {
  const numbers: number[] =
    source.tool === 'stamp'
      ? [source.placement.x, source.placement.y, source.placement.size, source.placement.rotation]
      : source.tool === 'scissors'
        ? source.points.flat()
        : source.tool === 'pattern'
          ? source.spec.patches.flatMap((p) => [p.x, p.y, p.size])
          : [
              DECOR_STYLES.indexOf(source.spec.style),
              DECOR_PLACES.indexOf(source.spec.where),
              source.spec.amount,
              source.spec.depth,
              ...(source.spec.patches ?? []).flatMap((p) => [p.x, p.y, p.size]),
            ];
  const steps = Int32Array.from(numbers, (v) => Math.round(v * QUANT.length));
  return fnv1a(new Uint8Array(steps.buffer), SURPRISE.palette.seed);
}

/** How far a point lies outside fold edge A. */
const pastA = (p: Vec2): number => -p[1];

/** True when a stamp is one step of a row on from one of `earlier`, the same stamp at its size. */
function carriesOn(placement: StampPlacement, earlier: readonly StampPlacement[]): boolean {
  const { same } = SURPRISE.row;
  const step = rowStep(placement.stamp, placement.size);
  return earlier.some(
    (from) =>
      from.stamp === placement.stamp &&
      Math.abs(from.size - placement.size) < same &&
      Math.abs(hypot(from.x - placement.x, from.y - placement.y) - step) < same,
  );
}

/** How far a point lies from the sheet's rim, along its ray from the centre. */
function offRim(plan: FoldPlan, shape: StartingShape, at: Vec2): number {
  const angle = Math.min(plan.omega, Math.max(0, Math.atan2(at[1], at[0])));
  return Math.abs(hypot(at[0], at[1]) - sheetRim(plan, shape)(angle));
}

/** True when a cut of this kind is in the sheet's rim: a trim, or a stamp hung on the rim. */
function cutsRim(
  plan: FoldPlan,
  shape: StartingShape,
  source: CutSource,
  kind: SurpriseKind | null,
): boolean {
  if (kind === 'trim') return true;
  if (kind !== 'edge' || source.tool !== 'stamp') return false;
  return offRim(plan, shape, [source.placement.x, source.placement.y]) < SURPRISE.palette.onEdge;
}

/**
 * True when a cut took a piece of the sheet's rim that reads as one: at least as long as the
 * smallest notch Surprise makes is deep. A stroke that misses the rim takes none, one that only
 * touches it a hair, and its clean-up shifts the rim by less than that.
 */
function tookRim(plan: FoldPlan, shape: StartingShape, before: Region, after: Region): boolean {
  if (after === before) return false;
  const kept = (paper: Region): number =>
    rimKept(paperOutline(plan, paper, shape, SURPRISE.calm.onSheet));
  return kept(before) - kept(after) >= SURPRISE.notchFloor;
}

/**
 * The kind of cut a stored source is, as Surprise names them; null for one it does not make: a
 * closed outline, or an open stroke that is no notch and leaves the rim whole (a snip across the
 * center). `earlier` holds the stamps cut clear of the edges before it; `inRim` says whether the
 * cut took any of the sheet's rim, and is asked only for a stroke that may be a trim.
 */
function kindOf(
  plan: FoldPlan,
  shape: StartingShape,
  source: CutSource,
  earlier: readonly StampPlacement[],
  inRim: () => boolean,
): SurpriseKind | null {
  const pastB = (p: Vec2): number => p[1] * Math.cos(plan.omega) - p[0] * Math.sin(plan.omega);
  // A decoration is none of the kinds Surprise cuts.
  if (source.tool === 'decor') return null;
  if (source.tool === 'pattern') return 'pattern';
  if (source.tool === 'stamp') {
    const at: Vec2 = [source.placement.x, source.placement.y];
    const off = Math.min(Math.abs(pastA(at)), Math.abs(pastB(at)), offRim(plan, shape, at));
    if (off < SURPRISE.palette.onEdge) return 'edge';
    return carriesOn(source.placement, earlier) ? 'row' : 'interior';
  }
  if (source.closed || source.points.length === 0) return null;
  // A notch starts and ends outside the same fold edge. Any other open stroke is a trim if it cut
  // the rim: its shape alone does not say, since a stroke from fold to fold frees either side.
  const first = source.points[0]!;
  const last = source.points[source.points.length - 1]!;
  const out = SURPRISE.overshoot / 2;
  const notch = [pastA, pastB].some((past) => past(first) > out && past(last) > out);
  if (notch) return 'notch';
  return inRim() ? 'trim' : null;
}

/**
 * The sheet's palette: the first stamps and the first motif cut on it, whoever cut them. What the
 * sheet does not have yet is drawn from a seed taken from its first cut, so the same document
 * always has the same palette; a sheet with no cut draws from `random`.
 */
export function surprisePalette(cuts: readonly CutSource[], random: Random): Palette {
  const stamps: StampId[] = [];
  let motif: Motif | null = null;
  for (const cut of cuts) {
    if (cut.tool === 'pattern') motif ??= cut.spec.motif;
    else if (cut.tool === 'stamp' && !stamps.includes(cut.placement.stamp))
      stamps.push(cut.placement.stamp);
  }
  const draw = cuts.length > 0 ? seeded(seedOf(cuts[0]!)) : random;
  const rest = STAMP_IDS.filter((id) => !stamps.includes(id));
  while (stamps.length < SURPRISE.palette.stamps && rest.length > 0)
    stamps.push(...rest.splice(Math.floor(draw() * rest.length), 1));
  // Drawn from the motifs Surprise can cut; one the person chose is kept whichever it is.
  const motifs = usableMotifs();
  motif ??= motifs[Math.floor(draw() * motifs.length)] ?? MOTIFS[0];
  return { stamps: stamps.slice(0, SURPRISE.palette.stamps), motif };
}

/** The cuts made on a sheet after its starting shape. */
const madeOn = (doc: FlakeDocument, shape: StartingShape): CutSource[] =>
  doc.cuts.slice(shape === 'plain' ? 0 : 1);

/** What the sheet already has: its palette, the kinds cut so far and the stamps' last sizes. */
function styleOf(
  plan: FoldPlan,
  shape: StartingShape,
  context: SurpriseContext | undefined,
  random: Random,
): Style {
  const cuts = context ? madeOn(context.doc, shape) : [];
  const counts: Record<SurpriseKind, number> = {
    interior: 0,
    edge: 0,
    notch: 0,
    trim: 0,
    pattern: 0,
    row: 0,
  };
  const sizes = new Map<StampId, number>();
  const stamps: StampPlacement[] = [];
  let lastKind: SurpriseKind | null = null;
  let lastStamp: StampId | null = null;
  let rimCuts = 0;
  // The paper before and after each cut: the history's own, or replayed when there is none.
  let papers = context?.papers;
  const tookRimAt = (index: number): boolean => {
    if (!context) return false;
    papers ??= replayDocument(context.doc).papers;
    const at = context.doc.cuts.length - cuts.length + index;
    return tookRim(plan, shape, papers[at]!, papers[at + 1]!);
  };
  for (const [index, cut] of cuts.entries()) {
    lastKind = kindOf(plan, shape, cut, stamps, () => tookRimAt(index));
    if (lastKind) counts[lastKind]++;
    if (cutsRim(plan, shape, cut, lastKind)) rimCuts++;
    if (cut.tool !== 'stamp') continue;
    lastStamp = cut.placement.stamp;
    sizes.set(lastStamp, cut.placement.size);
    if (lastKind !== 'edge') stamps.push(cut.placement);
  }
  return {
    palette: surprisePalette(cuts, random),
    lastKind,
    counts,
    lastStamp,
    sizes,
    stamps,
    rimCuts,
  };
}

/** A target drawn from the map, snapped onto the bisector when it lies close beside it. */
function takeAim(
  common: Pick<Aim, 'plan' | 'map' | 'shape' | 'style' | 'stage' | 'share' | 'sheetArea' | 'rows'>,
  paper: Region,
  most: number,
  picked: { index: number; at: Vec2 },
): Aim {
  const { plan, map, shape } = common;
  let target = picked.at;
  let snapped = false;
  const nx = -Math.sin(plan.omega / 2);
  const ny = Math.cos(plan.omega / 2);
  const off = target[0] * nx + target[1] * ny;
  if (Math.abs(off) <= SURPRISE.bisectorSnap) {
    const on: Vec2 = [target[0] - off * nx, target[1] - off * ny];
    if (containsPoint(paper, on)) {
      target = on;
      snapped = true;
    }
  }
  return {
    ...common,
    calm: most > EPS ? map.room[picked.index]! / most : 0,
    target,
    snapped,
    room: clearance(map.outline, target, ALL_EDGES),
    edge: anchorOn(map, target, SHEET_EDGES),
    fold: anchorOn(map, target, EDGE.foldA | EDGE.foldB),
    corner: cornerNear(plan, map, shape, target),
  };
}

/** One of the kinds, drawn by weight. */
function drawKind(kinds: readonly [SurpriseKind, number][], random: Random): SurpriseKind {
  let pick = random() * kinds.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [kind, weight] of kinds) {
    pick -= weight;
    if (pick <= 0) return kind;
  }
  return kinds[kinds.length - 1]![0];
}

/**
 * How new a candidate is to the sheet, 0 to 1: its kind's weight against the heaviest kind's,
 * scaled down for the stamp used last and for a stamp near the size it was last cut at.
 */
function noveltyOf(style: Style, stage: Stage, cut: Surprise): number {
  let heaviest = 0;
  for (const kind of SURPRISE_KINDS)
    if (kind !== style.lastKind) heaviest = Math.max(heaviest, weightOf(style, stage, kind));
  let novelty = heaviest > EPS ? weightOf(style, stage, cut.kind) / heaviest : 0;
  // A row repeats its stamp and size on purpose.
  if (cut.source.tool === 'stamp' && cut.kind !== 'row') {
    const { stamp, size } = cut.source.placement;
    if (stamp === style.lastStamp) novelty *= SURPRISE.palette.repeat;
    if (likeLast(style, stamp, size)) novelty *= SURPRISE.palette.repeat;
  }
  return novelty;
}

/**
 * How evenly a paper's cut edges lie between the centre and the rim, 0 to 1: the entropy of
 * their lengths over the bands, 1 when every band has the same length of cut edge.
 */
function evenness(lengths: readonly number[]): number {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total < EPS) return 1;
  let entropy = 0;
  for (const length of lengths) {
    if (length > EPS) entropy -= (length / total) * Math.log(length / total);
  }
  return entropy / Math.log(SURPRISE.bands);
}

const RANK = { whole: 0, pairs: 1, loose: 2 } as const;

/** The least and the most of the starting sheet one cut may take. */
export type ShareRange = readonly [least: number, most: number];

/** What the guards compare a paper with: the sheet it started as. */
interface Sheet {
  area: number;
  /** The farthest point from the centre. */
  reach: number;
  /** The length of its rim. */
  rim: number;
}

const sheets = new Map<string, Sheet>();

/** The starting sheet of this plan and shape, measured once and shared. */
function startingSheet(plan: FoldPlan, shape: StartingShape): Sheet {
  const key = `${plan.n}:${shape}`;
  const known = sheets.get(key);
  if (known) return known;
  let paper = sheetRegion(plan);
  const source = shapeSource(plan.n, shape);
  if (source)
    paper = applyCut(plan, paper, removalOf(source, paper, plan), { keep: source.keep }).paper;
  const outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet);
  const sheet = { area: regionArea(paper), reach: outlineReach(outline), rim: rimKept(outline) };
  sheets.set(key, sheet);
  return sheet;
}

/** A paper as the guards see it, every measure a share of its starting sheet. */
export interface Standing {
  /** The paper's area over the sheet's. */
  left: number;
  /** Its farthest point over the sheet's. */
  reach: number;
  /** The length of the sheet's rim that is still paper, over the whole rim. */
  rim: number;
  /** The shortest stretch of paper crossing a fold line (Infinity when none does). */
  crossing: number;
  /** The narrowest neck between a cut edge and a fold line (Infinity when there is none). */
  neck: number;
}

/** What one cut does to a paper, as the guards see it. */
export interface CutMeasure {
  /** The narrowest bridge the cut leaves beside it (Infinity when none is near). */
  bridge: number;
  /** The narrowest bridge between the cut's own holes (Infinity for a cut of one outline). */
  apart: number;
  /** True when the sheet is in the last stage of its arc, where a cut only adorns. */
  adorning: boolean;
  /** False when the cut left the paper as it was. */
  changed: boolean;
  /** The share of the sheet it took. */
  share: number;
  /** The share that fell only because it was cut loose. */
  loose: number;
  /** The paper before and after it. */
  before: Standing;
  after: Standing;
  /** How the paper was joined, and is after it: 0 whole, 1 in pairs, 2 loose. */
  rankBefore: number;
  rankAfter: number;
  /** The share one cut may take at this point of the sheet. */
  range: ShareRange;
}

/** The share a cut may take when it leaves less paper than the finishing band's start. */
function finishingRange(range: ShareRange): ShareRange {
  const { share } = SURPRISE.guards.finishing;
  return [Math.min(range[0], share[0]), Math.min(range[1], share[1])];
}

/**
 * The guards, one small check each: true when the cut may be made. The reach and the rim are held
 * to their limit or, on a paper already past it, to where they are: a sheet the person has cut
 * down is not made worse, and is not refused every cut either.
 */
export const GUARD = {
  /** The bridge of paper beside the cut is not hair-thin. */
  bridge: (m: Pick<CutMeasure, 'bridge'>) => m.bridge >= SURPRISE.guards.bridge,
  /** The cut changes the paper. */
  changed: (m: Pick<CutMeasure, 'changed'>) => m.changed,
  /** The cut is ambitious enough to see. */
  least: (m: Pick<CutMeasure, 'share' | 'after' | 'range'>) =>
    m.share >=
    (m.after.left < SURPRISE.guards.finishing.from ? finishingRange(m.range) : m.range)[0],
  /** The cut is never a chunk. */
  most: (m: Pick<CutMeasure, 'share' | 'range'>) => m.share <= m.range[1],
  /** The holes of one cut leave a bridge between them too. */
  apart: (m: Pick<CutMeasure, 'apart'>) => m.apart >= SURPRISE.guards.bridge,
  /** Half the sheet stays; only adorning cuts go on below the finishing band's start. */
  floor: (m: Pick<CutMeasure, 'after' | 'adorning'>) =>
    m.after.left >= (m.adorning ? SURPRISE.guards.floor : SURPRISE.guards.finishing.from),
  /** Below the finishing band's start only finishing touches are made. */
  finishing: (m: Pick<CutMeasure, 'share' | 'after' | 'range'>) =>
    m.after.left >= SURPRISE.guards.finishing.from || m.share <= finishingRange(m.range)[1],
  /** Nothing is lopped off: little falls beyond what was drawn. */
  loose: (m: Pick<CutMeasure, 'loose'>) => m.loose <= SURPRISE.guards.loose,
  /** The flake keeps its size. */
  reach: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.reach >= Math.min(SURPRISE.guards.reach, m.before.reach) - EPS,
  /** The silhouette stays recognisable. */
  rim: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.rim >= Math.min(SURPRISE.guards.rim, m.before.rim) - EPS,
  /** No hair of paper is left crossing a fold line, where it would join the cut's two halves. */
  crossing: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.crossing >=
    Math.min(SURPRISE.guards.bridge, m.before.crossing) - SURPRISE.guards.settle,
  /** No tongue of paper is left along a fold, held by a neck between a cut and its mirror image. */
  neck: (m: Pick<CutMeasure, 'before' | 'after'>) =>
    m.after.neck >= Math.min(SURPRISE.guards.bridge, m.before.neck) - SURPRISE.guards.settle,
  /**
   * An adorning cut is cosmetic: the reach and the rim stay as they are (to within what a cut's
   * clean-up moves them by, `drift`) and no piece falls.
   */
  cosmetic: (m: Pick<CutMeasure, 'adorning' | 'loose' | 'before' | 'after'>) =>
    !m.adorning ||
    (m.loose <= SURPRISE.guards.speck &&
      m.after.reach >= m.before.reach - SURPRISE.guards.drift &&
      m.after.rim >= m.before.rim - SURPRISE.guards.drift),
  /** One continuous piece: never looser than before. */
  joined: (m: Pick<CutMeasure, 'rankBefore' | 'rankAfter'>) => m.rankAfter <= m.rankBefore,
} as const;

export type SurpriseGuard = keyof typeof GUARD;

/** How a paper stands against its sheet. `outline` is the paper's, if it is already made. */
function standingOf(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  sheet: Sheet,
  outline: Outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet),
): Standing {
  const { touch, bridge, neckRise } = SURPRISE.guards;
  return {
    left: regionArea(paper) / sheet.area,
    reach: outlineReach(outline) / sheet.reach,
    rim: rimKept(outline) / sheet.rim,
    crossing: shortestFoldRun(outline, SURPRISE.guards.touch),
    neck: narrowestFoldNeck(plan, paper, outline, touch, bridge, neckRise),
  };
}

/** The paper a cut is judged on, measured once for every candidate. */
interface Ground {
  plan: FoldPlan;
  paper: Region;
  shape: StartingShape;
  sheet: Sheet;
  outline: Outline;
  before: Standing;
  rankBefore: number;
  range: ShareRange;
  adorning: boolean;
}

/** A cut as judged: the guard that refuses it, or its share and the outline it would leave. */
type Verdict = { refused: SurpriseGuard } | { refused: null; outline: Outline; share: number };

const refuse = (refused: SurpriseGuard): Verdict => ({ refused });

/**
 * The first guard that refuses this cut, or the paper's outline after it when it may be made.
 * The cheap guards come first: the bridge needs no cut at all, and a stamp wholly on the paper
 * takes its own area at least, so one that is too large is refused before it is tried. `quick`
 * cuts without the neck and slit clean-up: enough to compare candidates, not to commit one.
 */
function judge(ground: Ground, source: CutSource, onPaper: boolean, quick: boolean): Verdict {
  const { plan, paper, shape, sheet, before, rankBefore, range, adorning } = ground;
  const removal = removalOf(source, paper, plan);
  const { bridge: narrow, touch } = SURPRISE.guards;
  const rings = toRings(removal);
  const bridge = bridgeBeside(ground.outline, rings, touch, narrow);
  if (!GUARD.bridge({ bridge })) return refuse('bridge');
  if (!GUARD.apart({ apart: bridgeWithin(rings, narrow) })) return refuse('apart');
  // In order: a cut too large for any sheet, then one too large for the paper left on this one.
  const sized = (share: number, left: number): SurpriseGuard | null => {
    const after = { ...before, left };
    if (!GUARD.most({ share, range })) return 'most';
    if (!GUARD.floor({ after, adorning })) return 'floor';
    if (!GUARD.finishing({ share, after, range })) return 'finishing';
    return null;
  };
  if (onPaper) {
    const drawn = regionArea(removal) / sheet.area;
    const early = sized(drawn, before.left - drawn);
    if (early) return refuse(early);
  }
  const outcome = applyCut(plan, paper, removal, { keep: source.keep, quick });
  if (!GUARD.changed(outcome)) return refuse('changed');
  const left = regionArea(outcome.paper) / sheet.area;
  const share = before.left - left;
  const large = sized(share, left);
  if (large) return refuse(large);
  if (!GUARD.least({ share, after: { ...before, left }, range })) return refuse('least');
  // What fell beyond the drawn shape. An open stroke is drawn to free one piece: its largest.
  let fell = 0;
  let largest = 0;
  for (const piece of outcome.fallen) {
    const area = regionArea(piece);
    fell += area;
    largest = Math.max(largest, area);
  }
  const open = source.tool === 'scissors' && !source.closed;
  const loose = (fell - (open ? largest : 0)) / sheet.area;
  if (!GUARD.loose({ loose })) return refuse('loose');
  const outline = paperOutline(plan, outcome.paper, shape, SURPRISE.calm.onSheet);
  const after = standingOf(plan, outcome.paper, shape, sheet, outline);
  if (!GUARD.cosmetic({ adorning, loose, before, after })) return refuse('cosmetic');
  if (!GUARD.reach({ before, after })) return refuse('reach');
  if (!GUARD.rim({ before, after })) return refuse('rim');
  if (!GUARD.crossing({ before, after })) return refuse('crossing');
  if (!GUARD.neck({ before, after })) return refuse('neck');
  if (!GUARD.joined({ rankBefore, rankAfter: RANK[joined(plan, outcome.paper)] }))
    return refuse('joined');
  return { refused: null, outline, share };
}

/** The paper every candidate of one choice is judged on. */
function groundOf(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  outline: Outline,
  range: ShareRange,
  adorning: boolean,
): Ground {
  const sheet = startingSheet(plan, shape);
  const before = standingOf(plan, paper, shape, sheet, outline);
  const rankBefore = RANK[joined(plan, paper)];
  return { plan, paper, shape, sheet, outline, before, rankBefore, range, adorning };
}

/**
 * How far a sheet is on its arc, 0 to 1: the larger of its cuts over `SURPRISE.arc.cuts` (every
 * cut made on it after its starting shape, whoever made it) and the paper taken over
 * `SURPRISE.arc.taken` of the sheet.
 */
export function surpriseProgress(plan: FoldPlan, paper: Region, context?: SurpriseContext): number {
  const shape = context ? startingShape(context.doc) : 'plain';
  const cuts = context ? madeOn(context.doc, shape).length : 0;
  const taken = 1 - regionArea(paper) / startingSheet(plan, shape).area;
  return Math.min(1, Math.max(cuts / SURPRISE.arc.cuts, taken / SURPRISE.arc.taken, 0));
}

/** The share one cut is held to at a stage: no less than any stage's least, at most its own. */
const heldTo = (stage: Stage): ShareRange => [SURPRISE.share[0], stage.share[1]];

/**
 * The guard that refuses `source` on this paper, or null when Surprise may make it. `range` is
 * the share of the sheet one cut may take; by default what the sheet's stage holds a cut to.
 */
export function surpriseRefusal(
  plan: FoldPlan,
  paper: Region,
  source: CutSource,
  context?: SurpriseContext,
  range?: ShareRange,
): SurpriseGuard | null {
  const shape = context ? startingShape(context.doc) : 'plain';
  const outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet);
  const stage = surpriseStage(surpriseProgress(plan, paper, context));
  const ground = groundOf(plan, paper, shape, outline, range ?? heldTo(stage), stage.adorning);
  return judge(ground, source, false, false).refused;
}

/**
 * Why Surprise made no cut: the sheet has had its cuts. It is at its floor, or a search that ran
 * to its end found nothing that would add to it. A clock never gives this answer: it only ends a
 * search that already has a cut to offer.
 */
export type NoSurprise = 'ready';

/** A candidate every guard let through, with what its score is made of. */
interface Passed {
  cut: Surprise;
  /** Its source as text: two candidates with the same one are the same cut. */
  key: string;
  /** True when it puts a cut edge in a band of the sheet that had none. */
  fills: boolean;
  /** True when its middle lies in the sheet's crowded band. */
  crowds: boolean;
  /** True when it cuts the rim of a sheet that is still being shaped and has no cut there. */
  shapes: boolean;
  /** The share of the sheet it takes. */
  share: number;
  room: number;
  novelty: number;
  even: number;
  score: number;
}

/**
 * One random cut for this paper, or why there is none. The sheet's place on its arc
 * (`surpriseProgress`, `surpriseStage`) sets the kinds' weights and the share a cut takes. A few
 * targets are drawn from the calm part of the paper (`surpriseMap`); candidates are built at them
 * in turn, each of a kind drawn by its weight on this sheet and sized to the room; those a guard
 * (`GUARD`) refuses are dropped, the rest scored, and one of the best is cut in full and judged
 * again. A cut smaller than the stage asks for is taken only when none of the stage's size
 * passes. The search goes on, through fresh targets and then the last sweep, until a cut passes
 * in full or the sweep is done: only then is the answer `'ready'`. `context` is the document the
 * paper came from (and a clock, if the choice is to keep to its time budget: once a candidate
 * has passed, no more are built after `SURPRISE.budgetMs`; a search with none yet runs on);
 * `range`, when given, replaces the share of the sheet the arc would hold a cut to.
 */
export function chooseSurprise(
  plan: FoldPlan,
  paper: Region,
  random: Random,
  context?: SurpriseContext,
  range?: ShareRange,
): Surprise | NoSurprise {
  const started = context?.now?.();
  const late = (): boolean =>
    started !== undefined && context!.now!() - started > SURPRISE.budgetMs;
  const { map, shape } = surpriseMap(plan, paper, context);
  const stage = surpriseStage(surpriseProgress(plan, paper, context));
  const held = range ?? heldTo(stage);
  const share = range ?? stage.share;
  const ground = groundOf(plan, paper, shape, map.outline, held, stage.adorning);
  // The smallest cut allowed would already pass the floor: no candidate is worth building.
  if (ground.before.left - finishingRange(held)[0] < SURPRISE.guards.floor) return 'ready';
  const style = styleOf(plan, shape, context, random);
  let most = 0;
  for (let k = 0; k < map.room.length; k++) if (map.on[k]) most = Math.max(most, map.room[k]!);
  const sheetArea = ground.sheet.area;
  const rows = rowSpots(paper, map, style, held, sheetArea, most);
  const common = { plan, map, shape, style, stage, share, sheetArea, rows };
  const rim = sheetRim(plan, shape);
  const spreadOf = (outline: Outline): number[] =>
    cutSpread(outline, rim, plan.omega, SURPRISE.bands, SURPRISE.bandStep);
  // The bands with no cut edge yet, once the sheet has enough cuts for that to be a gap.
  const cuts = context ? madeOn(context.doc, shape) : [];
  const settled = cuts.length >= SURPRISE.bareAfter;
  const bare = settled ? spreadOf(map.outline).map((length) => length < EPS) : [];
  const band = (x: number, y: number): number => bandOf(x, y, rim, plan.omega, SURPRISE.bands);
  const inBare = (x: number, y: number): boolean => bare[band(x, y)] === true;
  // The band most of the sheet's cuts have their middles in, if one holds that many.
  const middles = Array.from({ length: SURPRISE.bands }, () => 0);
  for (const source of cuts) {
    const middle = cutCentre(source);
    if (middle) middles[band(...middle)]!++;
  }
  const crowded = settled ? middles.findIndex((n) => n >= cuts.length * SURPRISE.crowded) : -1;
  const offCrowd = (x: number, y: number): boolean => band(x, y) !== crowded;
  const crowds = (source: CutSource): boolean => {
    const middle = cutCentre(source);
    return middle !== null && !offCrowd(...middle);
  };
  // While the sheet is being shaped, its silhouette comes first: the rim is cut before the rest.
  const rimFirst = stage.p < SURPRISE.arc.shape.until && style.rimCuts === 0;
  const passed: Passed[] = [];
  // Out of time with a cut to offer: build no more. With none yet, the search runs to its end.
  const enough = (): boolean => passed.length > 0 && late();
  // The sources a full cut was refused for: built again, they are not judged again.
  const spent = new Set<string>();
  /** Builds one candidate of a kind at a target and keeps it if every guard lets it through. */
  const attempt = (aim: Aim, built: SurpriseKind, spot?: RowSpot): void => {
    const made = spot ? rowCandidate({ ...aim, rows: [spot] }, random) : BUILD[built](aim, random);
    if (!made) return;
    // The cut is named as the sheet will remember it, so the next tap knows what it follows.
    const { cut } = made;
    // An open stroke Surprise builds is a notch in a fold edge or a trim, which runs off the rim.
    cut.kind = kindOf(plan, shape, cut.source, style.stamps, () => true) ?? built;
    if (cut.kind === style.lastKind) return;
    const key = JSON.stringify(cut.source);
    if (spent.has(key)) return;
    const onPaper = built === 'interior' || built === 'row';
    const verdict = judge(ground, cut.source, onPaper, true);
    if (verdict.refused) return;
    const lengths = spreadOf(verdict.outline);
    passed.push({
      cut,
      key,
      fills: lengths.some((length, k) => bare[k] === true && length >= EPS),
      crowds: crowds(cut.source),
      shapes: rimFirst && cutsRim(plan, shape, cut.source, cut.kind),
      share: verdict.share,
      room: Math.min(1, made.use) * (made.calm ?? aim.calm),
      novelty: noveltyOf(style, stage, cut),
      even: evenness(lengths),
      score: 0,
    });
  };
  /**
   * The answer among the candidates that passed, or null when a full cut is refused for each of
   * them. They are then forgotten, and the search goes on without them.
   */
  const settle = (): Surprise | null => {
    if (passed.length === 0) return null;
    // A cut away from a crowded band goes before any in it; then the first cut in the rim of a
    // sheet still being shaped before any other; then one that reaches a bare band before any
    // that does not; then one of the stage's own size before a smaller one, however they score.
    let pool = passed;
    for (const wanted of [
      (p: Passed) => !p.crowds,
      (p: Passed) => p.shapes,
      (p: Passed) => p.fills,
      (p: Passed) => p.share >= share[0],
    ]) {
      const kept = pool.filter(wanted);
      if (kept.length > 0) pool = kept;
    }
    // Balance is compared among the candidates: the most even outcome scores 1, the least 0.
    let least = Infinity;
    let top = -Infinity;
    for (const p of pool) {
      least = Math.min(least, p.even);
      top = Math.max(top, p.even);
    }
    const weights = SURPRISE.score;
    for (const p of pool) {
      const balance = top - least > EPS ? (p.even - least) / (top - least) : 1;
      p.score = weights.room * p.room + weights.novelty * p.novelty + weights.balance * balance;
    }
    const ranked = pool.toSorted((p, q) => q.score - p.score);
    // One of the best, drawn evenly; out of time, the best. It is then cut in full, as the paper
    // will be: if the clean-up makes a guard refuse it after all, the next best is tried, and
    // after the stage's own size the smaller cuts. The same source is cut in full once.
    const first = late() ? 0 : Math.floor(random() * Math.min(SURPRISE.best, ranked.length));
    const rest = passed.filter((p) => !pool.includes(p));
    for (const { cut, key } of [...ranked.splice(first, 1), ...ranked, ...rest]) {
      if (spent.has(key)) continue;
      const onPaper = cut.kind === 'interior' || cut.kind === 'row';
      if (!judge(ground, cut.source, onPaper, false).refused) return cut;
      spent.add(key);
    }
    passed.length = 0;
    return null;
  };
  for (let round = 0; round < SURPRISE.rounds; round++) {
    const aims: { aim: Aim; kinds: [SurpriseKind, number][] }[] = [];
    for (let t = 0; t < SURPRISE.targets; t++) {
      // The first round aims at a bare band, if the sheet has one; none at a crowded band.
      const among = round === 0 && bare.includes(true) ? inBare : offCrowd;
      const picked = pickTarget(map, random, SURPRISE.calm, among);
      const aim = picked && takeAim(common, paper, most, picked);
      const kinds = aim ? kindsAt(aim) : [];
      if (aim && kinds.length > 0) aims.push({ aim, kinds });
    }
    for (let i = 0; i < SURPRISE.candidates && aims.length > 0 && !enough(); i++) {
      const { aim, kinds } = aims[i % aims.length]!;
      attempt(aim, drawKind(kinds, random));
    }
    const cut = settle();
    if (cut) return cut;
  }
  // The last sweep: where the paper has the most room, whatever was cut there last.
  let rowsTried = false;
  for (const picked of mostRoom(map, SURPRISE.sweep)) {
    if (enough()) break;
    const aim = takeAim(common, paper, most, picked);
    for (const [kind] of kindsAt(aim)) {
      if (kind !== 'row') attempt(aim, kind);
      else if (!rowsTried) for (const spot of rows) attempt(aim, kind, spot);
      if (kind === 'row') rowsTried = true;
    }
  }
  // Nothing fits, even where the paper has the most room: the sheet has had its cuts.
  return settle() ?? 'ready';
}

/** The dotted arc the arrival cue sweeps: across the corner at the end of the A edge. */
export function cueArc(plan: FoldPlan): Vec2[] {
  const { at, edge, rim } = corner(plan, true);
  const p = lerp(at, edge, SURPRISE.trimReach[1]! * 1.6);
  const q = lerp(at, rim, 0.55);
  const mid: Vec2 = lerp(p, q, 0.5);
  const toward = sub(at, mid);
  const out: Vec2[] = [];
  for (let i = 0; i <= SURPRISE.arcPoints; i++) {
    const t = i / SURPRISE.arcPoints;
    const k = Math.sin(t * Math.PI) * 0.4;
    out.push([p[0] + (q[0] - p[0]) * t + toward[0] * k, p[1] + (q[1] - p[1]) * t + toward[1] * k]);
  }
  return out;
}
