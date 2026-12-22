// Surprise: one random cut that always changes the paper and never lets go of a fold. A pure
// chooser: it takes a random source (`Math.random` in the app, a seeded one in tests), builds
// up to `SURPRISE.tries` candidates and returns the first that passes the guards, or says why
// there is none.
//
// Every candidate is aimed. The calm map (`calm.ts`) says how much room each part of the paper
// has; a target is drawn from the calmest part, and one kind of cut is built there, sized so that
// it reaches over at most `SURPRISE.fill` of the room and so leaves a bridge to the cuts round it:
// a stamp on the target, a stamp on the nearest fold edge or rim, a notch in the nearest fold
// edge, a trim across a rim corner near by, or a pattern patch on the target.
//
// The guards (`GUARD`) keep a sheet a flake however often Surprise is tapped. They are shares of
// the starting sheet, not of what is left: what one cut takes, what falls loose with it, the paper
// left, the sheet's reach and rim, the join, and the bridge beside the cut. A round or pointed
// sheet is judged against itself. When the paper left is why nothing passes, the answer is
// `'ready'`: the sheet has had its cuts.

import {
  ALL_EDGES,
  EDGE,
  SHEET_EDGES,
  bridgeBeside,
  calmMap,
  clearance,
  cutCentre,
  nearestOn,
  outlineReach,
  paperOutline,
  pickTarget,
  rimLength as rimKept,
  shortestFoldRun,
  type CalmMap,
  type Outline,
} from './calm.ts';
import { EPS } from './constants.ts';
import type { CutSource, FlakeDocument } from './document.ts';
import { removalOf } from './document.ts';
import { applyCut, containsPoint, joined, regionArea, sheetRegion, toRings } from './paper.ts';
import type { Region } from './paper.ts';
import { MOTIFS, type PatternSpec } from './patterns.ts';
import { shapeSource, sheetMarks, sheetRim, startingShape, type StartingShape } from './shapes.ts';
import {
  placeStamp,
  stampOutline,
  STAMP_IDS,
  type StampId,
  type StampPlacement,
} from './stamps.ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';

/** The kinds of cut Surprise makes. */
export const SURPRISE_KINDS = ['interior', 'edge', 'notch', 'trim', 'pattern'] as const;
export type SurpriseKind = (typeof SURPRISE_KINDS)[number];

export const SURPRISE = {
  /** How many candidates are tried before giving up. */
  tries: 12,
  /** The share of the starting sheet's area one cut may take: the least and the most. */
  share: [0.004, 0.06],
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
  },
  /** Candidate kinds and their weights (they sum to 1). */
  weights: { interior: 0.25, edge: 0.2, notch: 0.25, trim: 0.1, pattern: 0.2 },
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
  /** A cut reaches over at most this share of the room where it is built. */
  fill: 0.7,
  /** A target this close to the bisector is moved onto it, so the cut mirrors onto itself. */
  bisectorSnap: 0.03,
  /** A stamp's size is drawn from this range, then held to the room. */
  stampSize: [0.08, 0.2],
  /** A stamp the room holds below this size is not made: it would not read as a cut. */
  stampFloor: 0.04,
  /** Stamps are turned in steps of this many degrees. */
  stampStepDeg: 15,
  /** Notch depth, and its width as a multiple of the depth. */
  notchDepth: [0.04, 0.14],
  notchWidth: [0.9, 1.7],
  /** A notch the room holds shallower than this is not made. */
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
  /** Pattern density, and the corners of the patch's guide circle. */
  density: [0.4, 0.9],
  patchCorners: 40,
  /** The patch's radius, held to the room; a place with less room than the least gets none. */
  patchSize: [0.1, 0.2],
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

/** What every candidate is built from: the paper, its calm map and the target on it. */
interface Aim {
  plan: FoldPlan;
  map: CalmMap;
  shape: StartingShape;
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

/** A place on the paper's edge a cut is hung from. */
interface Anchor {
  at: Vec2;
  /** The `EDGE` kind of the edge it is on. */
  kind: number;
  /** The room there: the distance to the nearest edge other than the one it is on. */
  room: number;
}

/** The farthest point of a stamp's unit outline from its centre. */
function unitReach(id: StampId): number {
  let far = 0;
  for (const p of stampOutline(id)) far = Math.max(far, Math.hypot(p[0], p[1]));
  return far;
}

/** A stamp of a drawn size, no larger than fills `room` to the allowed share; null if none fits. */
function sizedStamp(room: number, random: Random): { stamp: StampId; size: number } | null {
  const reach = SURPRISE.fill * room;
  const fit = STAMP_IDS.filter((id) => reach / unitReach(id) >= SURPRISE.stampFloor);
  if (fit.length === 0) return null;
  const stamp = fit[Math.floor(random() * fit.length)]!;
  return { stamp, size: Math.min(between(random, SURPRISE.stampSize), reach / unitReach(stamp)) };
}

const stampSteps = 360 / SURPRISE.stampStepDeg;
const stampStep = (Math.PI * 2) / stampSteps;

function stampSurprise(kind: SurpriseKind, placement: StampPlacement, target: Vec2): Surprise {
  return {
    source: { tool: 'stamp', placement, keep: 0 },
    guide: placeStamp(placement),
    closed: true,
    kind,
    target,
  };
}

/** A stamp centred on the target, pointing along the ray from the centre to it. */
function interiorCandidate(aim: Aim, random: Random): Surprise | null {
  const sized = sizedStamp(aim.room, random);
  if (!sized) return null;
  // The unit shapes point up, so a quarter turn back lays that along the ray. On the bisector
  // the turn is exact, so the stamp mirrors onto itself; elsewhere it is rounded to a step.
  const along = Math.atan2(aim.target[1], aim.target[0]) - Math.PI / 2;
  const rotation = aim.snapped ? along : Math.round(along / stampStep) * stampStep;
  return stampSurprise(
    'interior',
    { ...sized, x: aim.target[0], y: aim.target[1], stretch: 1, rotation },
    aim.target,
  );
}

/** A stamp centred on the point of the sheet's own edge (a fold edge or the rim) nearest the target. */
function edgeCandidate(aim: Aim, random: Random): Surprise | null {
  // Half of it hangs off the paper, so its room is what lies beyond the edge it sits on.
  const anchor = aim.edge;
  const sized = anchor && sizedStamp(anchor.room, random);
  if (!sized) return null;
  const rotation = Math.floor(random() * stampSteps) * stampStep;
  return stampSurprise(
    'edge',
    { ...sized, x: anchor.at[0], y: anchor.at[1], stretch: 1, rotation },
    aim.target,
  );
}

/** The reflection that carries the A edge onto the B edge. */
function mirrorToB(plan: FoldPlan, p: Vec2): Vec2 {
  const c = Math.cos(plan.omega);
  const s = Math.sin(plan.omega);
  return [p[0] * c + p[1] * s, p[0] * s - p[1] * c];
}

/** A V or an arc cut into the fold edge nearest the target, opposite the target along the edge. */
function notchCandidate(aim: Aim, random: Random): Surprise | null {
  const anchor = aim.fold;
  if (!anchor) return null;
  const clear = SURPRISE.fill * anchor.room;
  const depth = Math.min(between(random, SURPRISE.notchDepth), clear);
  if (depth < SURPRISE.notchFloor) return null;
  const width = Math.min(depth * between(random, SURPRISE.notchWidth), clear * 2);
  const x0 = Math.hypot(anchor.at[0], anchor.at[1]) - width / 2;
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
    source: { tool: 'scissors', closed: false, points: guide, keep: 0 },
    guide,
    closed: false,
    kind: 'notch',
    target: aim.target,
  };
}

/** A straight or arced stroke across the rim corner near the target. */
function trimCandidate(aim: Aim, random: Random): Surprise | null {
  if (!aim.corner) return null;
  const { at, atA } = aim.corner;
  // The stroke stays clear of the cuts round the corner.
  const clear = SURPRISE.fill * aim.corner.room;
  const { aEnd, bEnd } = sheetMarks(aim.plan, aim.shape);
  const far = Math.hypot(at[0], at[1]);
  const rimLength = Math.hypot(aEnd[0] - bEnd[0], aEnd[1] - bEnd[1]);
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
  const l = Math.hypot(dx, dy);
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
    const tl = Math.hypot(toward[0], toward[1]) || 1;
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
    source: { tool: 'scissors', closed: false, points: path, keep: 0 },
    guide: path,
    closed: false,
    kind: 'trim',
    target: aim.target,
  };
}

/** A round patch of one motif centred on the target, its radius within the room there. */
function patternCandidate(aim: Aim, random: Random): Surprise | null {
  if (aim.room < SURPRISE.patchSize[0]) return null;
  const at = aim.target;
  const size = Math.min(between(random, SURPRISE.patchSize), aim.room);
  const spec: PatternSpec = {
    motif: MOTIFS[Math.floor(random() * MOTIFS.length)]!,
    density: between(random, SURPRISE.density),
    angle: 0,
    patches: [{ shape: 'circle', x: at[0], y: at[1], size }],
  };
  const guide: Vec2[] = Array.from({ length: SURPRISE.patchCorners }, (_, k): Vec2 => {
    const t = (k / SURPRISE.patchCorners) * Math.PI * 2;
    return [at[0] + size * Math.cos(t), at[1] + size * Math.sin(t)];
  });
  return {
    source: { tool: 'pattern', spec, keep: 0 },
    guide,
    closed: true,
    kind: 'pattern',
    target: at,
  };
}

const BUILD: Record<SurpriseKind, (aim: Aim, random: Random) => Surprise | null> = {
  interior: interiorCandidate,
  edge: edgeCandidate,
  notch: notchCandidate,
  trim: trimCandidate,
  pattern: patternCandidate,
};

/** The least room a stamp needs: the roundest one, at the floor size. */
const stampRoom = (): number =>
  (SURPRISE.stampFloor * Math.min(...STAMP_IDS.map(unitReach))) / SURPRISE.fill;

/** The kinds that can be built at this target at all, each with its weight. */
function kindsAt(aim: Aim): [SurpriseKind, number][] {
  const fits: Record<SurpriseKind, boolean> = {
    interior: aim.room >= stampRoom(),
    edge: aim.edge !== null && aim.edge.room >= stampRoom(),
    notch: aim.fold !== null && aim.fold.room * SURPRISE.fill >= SURPRISE.notchFloor,
    trim: aim.corner !== null && aim.corner.room * SURPRISE.fill >= SURPRISE.trimFloor,
    pattern: aim.room >= SURPRISE.patchSize[0],
  };
  return SURPRISE_KINDS.filter((kind) => fits[kind]).map((kind) => [kind, SURPRISE.weights[kind]]);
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
  const toA = Math.hypot(target[0] - aEnd[0], target[1] - aEnd[1]);
  const toB = Math.hypot(target[0] - bEnd[0], target[1] - bEnd[1]);
  const atA = toA <= toB;
  const at = atA ? aEnd : bEnd;
  if (Math.min(toA, toB) > SURPRISE.trimReach[1]) return null;
  if (clearance(map.outline, at, SHEET_EDGES) > SURPRISE.calm.onSheet) return null;
  return { at, atA, kind: EDGE.rim, room: clearance(map.outline, at, EDGE.cut) };
}

/** What the chooser may know beyond the paper: the document the paper was cut from. */
export interface SurpriseContext {
  readonly doc: FlakeDocument;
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
  const made = context ? context.doc.cuts.slice(shape === 'plain' ? 0 : 1) : [];
  const recent = made.slice(-SURPRISE.recentCuts).map(cutCentre);
  return { map: calmMap(plan, paper, shape, recent, SURPRISE.calm), shape };
}

/** A target drawn from the map, snapped onto the bisector when it lies close beside it. */
function takeAim(
  plan: FoldPlan,
  paper: Region,
  map: CalmMap,
  shape: StartingShape,
  random: Random,
): Aim | null {
  const picked = pickTarget(map, random, SURPRISE.calm);
  if (!picked) return null;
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
    plan,
    map,
    shape,
    target,
    snapped,
    room: clearance(map.outline, target, ALL_EDGES),
    edge: anchorOn(map, target, SHEET_EDGES),
    fold: anchorOn(map, target, EDGE.foldA | EDGE.foldB),
    corner: cornerNear(plan, map, shape, target),
  };
}

/** One candidate: a target from the map, then one of the kinds that fit there, by weight. */
function candidate(
  plan: FoldPlan,
  paper: Region,
  map: CalmMap,
  shape: StartingShape,
  random: Random,
): Surprise | null {
  const aim = takeAim(plan, paper, map, shape, random);
  if (!aim) return null;
  const kinds = kindsAt(aim);
  if (kinds.length === 0) return null;
  let pick = random() * kinds.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [kind, weight] of kinds) {
    pick -= weight;
    if (pick <= 0) return BUILD[kind](aim, random);
  }
  return BUILD[kinds[kinds.length - 1]![0]](aim, random);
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
  if (source) paper = applyCut(plan, paper, removalOf(source, paper), { keep: source.keep }).paper;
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
}

/** What one cut does to a paper, as the guards see it. */
export interface CutMeasure {
  /** The narrowest bridge the cut leaves beside it (Infinity when none is near). */
  bridge: number;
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
  /** Half the sheet stays. */
  floor: (m: Pick<CutMeasure, 'after'>) => m.after.left >= SURPRISE.guards.floor,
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
    m.after.crossing >= Math.min(SURPRISE.guards.bridge, m.before.crossing) - EPS,
  /** One continuous piece: never looser than before. */
  joined: (m: Pick<CutMeasure, 'rankBefore' | 'rankAfter'>) => m.rankAfter <= m.rankBefore,
} as const;

export type SurpriseGuard = keyof typeof GUARD;

/** The guards the paper left decides: when one of them refused, the sheet is ready. */
const PAPER_LEFT: readonly SurpriseGuard[] = ['floor', 'finishing'];

/** How a paper stands against its sheet. `outline` is the paper's, if it is already made. */
function standingOf(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  sheet: Sheet,
  outline: Outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet),
): Standing {
  return {
    left: regionArea(paper) / sheet.area,
    reach: outlineReach(outline) / sheet.reach,
    rim: rimKept(outline) / sheet.rim,
    crossing: shortestFoldRun(outline, SURPRISE.guards.touch),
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
}

/**
 * The first guard that refuses this cut, or null when it may be made. The cheap guards come
 * first: the bridge needs no cut at all, and a stamp wholly on the paper takes its own area at
 * least, so one that is too large is refused before it is tried.
 */
function refusal(ground: Ground, source: CutSource, onPaper: boolean): SurpriseGuard | null {
  const { plan, paper, shape, sheet, before, rankBefore, range } = ground;
  const removal = removalOf(source, paper);
  const { bridge: narrow, touch } = SURPRISE.guards;
  const bridge = bridgeBeside(ground.outline, toRings(removal), touch, narrow);
  if (!GUARD.bridge({ bridge })) return 'bridge';
  // In order: a cut too large for any sheet, then one too large for the paper left on this one.
  const sized = (share: number, left: number): SurpriseGuard | null => {
    const after = { ...before, left };
    if (!GUARD.most({ share, range })) return 'most';
    if (!GUARD.floor({ after })) return 'floor';
    if (!GUARD.finishing({ share, after, range })) return 'finishing';
    return null;
  };
  if (onPaper) {
    const drawn = regionArea(removal) / sheet.area;
    const early = sized(drawn, before.left - drawn);
    if (early) return early;
  }
  const outcome = applyCut(plan, paper, removal, { keep: source.keep });
  if (!GUARD.changed(outcome)) return 'changed';
  const left = regionArea(outcome.paper) / sheet.area;
  const share = before.left - left;
  const large = sized(share, left);
  if (large) return large;
  if (!GUARD.least({ share, after: { ...before, left }, range })) return 'least';
  // What fell beyond the drawn shape. An open stroke is drawn to free one piece: its largest.
  let fell = 0;
  let largest = 0;
  for (const piece of outcome.fallen) {
    const area = regionArea(piece);
    fell += area;
    largest = Math.max(largest, area);
  }
  const open = source.tool === 'scissors' && !source.closed;
  if (!GUARD.loose({ loose: (fell - (open ? largest : 0)) / sheet.area })) return 'loose';
  const after = standingOf(plan, outcome.paper, shape, sheet);
  if (!GUARD.reach({ before, after })) return 'reach';
  if (!GUARD.rim({ before, after })) return 'rim';
  if (!GUARD.crossing({ before, after })) return 'crossing';
  if (!GUARD.joined({ rankBefore, rankAfter: RANK[joined(plan, outcome.paper)] })) return 'joined';
  return null;
}

/** The paper every candidate of one choice is judged on. */
function groundOf(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  outline: Outline,
  range: ShareRange,
): Ground {
  const sheet = startingSheet(plan, shape);
  const before = standingOf(plan, paper, shape, sheet, outline);
  const rankBefore = RANK[joined(plan, paper)];
  return { plan, paper, shape, sheet, outline, before, rankBefore, range };
}

/**
 * The guard that refuses `source` on this paper, or null when Surprise may make it. `range` is
 * the share of the sheet one cut may take; by default the table's.
 */
export function surpriseRefusal(
  plan: FoldPlan,
  paper: Region,
  source: CutSource,
  context?: SurpriseContext,
  range: ShareRange = SURPRISE.share,
): SurpriseGuard | null {
  const shape = context ? startingShape(context.doc) : 'plain';
  const outline = paperOutline(plan, paper, shape, SURPRISE.calm.onSheet);
  return refusal(groundOf(plan, paper, shape, outline, range), source, false);
}

/**
 * Why Surprise made no cut: `'ready'` when the paper left is the reason (the sheet is at its
 * floor, no finishing touch fits, or the floor and the finishing band refused most of the tries),
 * `'none'` when the tries found nothing.
 */
export type NoSurprise = 'ready' | 'none';

/**
 * One random cut for this paper, or why there is none. Each try aims at a calm part of the paper
 * (`surpriseMap`) and builds one kind of cut there, sized to the room; the first that every guard
 * (`GUARD`) lets through is the answer. `context` is the document the paper came from, and
 * `range` the share of the sheet one cut may take.
 */
export function chooseSurprise(
  plan: FoldPlan,
  paper: Region,
  random: Random,
  context?: SurpriseContext,
  range: ShareRange = SURPRISE.share,
): Surprise | NoSurprise {
  const { map, shape } = surpriseMap(plan, paper, context);
  const ground = groundOf(plan, paper, shape, map.outline, range);
  const { floor, finishing } = SURPRISE.guards;
  // The smallest cut allowed would already pass the floor: no candidate is worth building.
  if (ground.before.left - finishingRange(range)[0] < floor) return 'ready';
  let byPaperLeft = 0;
  let byOthers = 0;
  for (let i = 0; i < SURPRISE.tries; i++) {
    const found = candidate(plan, paper, map, shape, random);
    if (!found) continue;
    const refused = refusal(ground, found.source, found.kind === 'interior');
    if (!refused) return found;
    if (PAPER_LEFT.includes(refused)) byPaperLeft++;
    else byOthers++;
  }
  // Inside the finishing band a sheet that takes no finishing touch has had its cuts; above it,
  // the paper left is the reason when it refused more candidates than everything else did.
  return ground.before.left < finishing.from || byPaperLeft > byOthers ? 'ready' : 'none';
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
