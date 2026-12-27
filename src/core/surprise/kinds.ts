// The kinds of cut Surprise makes, each one entry of `KINDS`: how it is built at a target, when
// the room there holds it, whether it lies wholly on the paper, and its weight in each stage of
// the arc. With them: the aim every builder works from (the target, the room there, the edges
// and the corner near it) and the draw of a kind by weight.

import { ALL_EDGES, EDGE, SHEET_EDGES, clearance, nearestOn, type CalmMap } from '../calm.ts';
import { EPS } from '../constants.ts';
import { hypot } from '../geom/vec.ts';
import type { Decoration, TrueEdges } from '../decor.ts';
import { containsPoint } from '../paper.ts';
import type { Region } from '../paper.ts';
import type { PatternSpec } from '../patterns.ts';
import { sheetMarks, sheetRim, type StartingShape } from '../shapes.ts';
import { placeStamp, type StampId, type StampPlacement } from '../stamps.ts';
import type { FoldPlan, Vec2 } from '../symmetry.ts';
import {
  borderCandidate,
  borderFits,
  edgingCandidate,
  edgingFits,
  fillCandidate,
  fillFits,
  haloCandidate,
  haloFits,
  type Laid,
} from './adorn.ts';
import { densestWith, rowStep, unitArea, unitReach } from './palette.ts';
import { likeLast, type Style } from './sheet.ts';
import {
  SURPRISE,
  SURPRISE_KINDS,
  between,
  type Random,
  type ShareRange,
  type Stage,
  type StageName,
  type Surprise,
  type SurpriseKind,
} from './table.ts';

export const sub = (p: Vec2, q: Vec2): Vec2 => [p[0] - q[0], p[1] - q[1]];
const polar = (r: number, angle: number): Vec2 => [r * Math.cos(angle), r * Math.sin(angle)];

/** What every candidate is built from: the paper, its calm map and the target on it. */
export interface Aim {
  plan: FoldPlan;
  paper: Region;
  /** The paper's true edges, which decorations follow: worked out once a choice, when asked for. */
  edges: () => TrueEdges;
  /** The decorations this choice has already asked for: each is the same at every target. */
  asked: Set<string>;
  /** Those laid out so far, by request, and the depth and amount rows round windows were drawn. */
  laid: Map<string, Laid | null>;
  drawn: Map<SurpriseKind, { depth: number; amount: number }>;
  map: CalmMap;
  shape: StartingShape;
  style: Style;
  stage: Stage;
  /** The share of the sheet a cut is sized to take, and the sheet's area. */
  share: ShareRange;
  sheetArea: number;
  /** The least share of the sheet a cut may take at all. */
  least: number;
  /** True when the choice is out of time and has a cut to offer: nothing more need be built. */
  enough: () => boolean;
  /** The places a row could carry on, the same for every target of one choice. */
  rows: readonly RowSpot[];
  /** The target's room as a share of the most room on the map: 1 at the calmest point. */
  calm: number;
  /** Where the cut is aimed, after the bisector snap. */
  target: Vec2;
  /** True when the target was snapped onto the bisector. */
  snapped: boolean;
  /** The distance from the target to the nearest outline: what a cut centered there may fill. */
  room: number;
  /** The nearest point of the sheet's own edges, and of the fold edges alone, if any is left. */
  edge: Anchor | null;
  fold: Anchor | null;
  /** The rim corner within a trim's reach of the target, if it is still paper. */
  corner: (Anchor & { atA: boolean }) | null;
}

/** A stamp that would carry a row on, and how calm its place is (as `Aim.calm`). */
export interface RowSpot {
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

/** What a cut removes, and the paper with it cut if that had to be tried to know it. */
export type Confirmed = Pick<Decoration, 'removal' | 'tried'>;

/** A candidate, and the share of the room allowed it that it uses (0 to 1). */
export interface Candidate {
  cut: Surprise;
  use: number;
  /** How calm its place is, when it was not built at the target. */
  calm?: number;
  /** What the cut removes, when that was worked out to build it. */
  removal?: Region;
  /** Works the removal out as the cut will be made, for a kind that guesses it cheaply first. */
  confirm?: () => Confirmed;
  /** What to try when a guard refuses it: a lighter one of its kind, or null when none is left. */
  next?: () => Candidate | null;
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
      guide: [placeStamp(placement)],
      closed: true,
      kind,
      target,
    },
    use,
  };
}

/** A stamp centered on the target, pointing along the ray from the center to it. */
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

/** A stamp centered on the point of the sheet's own edge (a fold edge or the rim) nearest the target. */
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
      guide: [guide],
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
      guide: [path],
      closed: false,
      kind: 'trim',
      target: aim.target,
    },
    use: Math.min(1, Math.min(alongFold, alongRim) / clear),
  };
}

/**
 * A bay: a stroke in from the rim to the fold the middle of a side lies on, straight or bowed.
 * Unfolded, it opens a wide notch between two arms. It is sized by the sheet, not by the target:
 * it is made only while the sheet is whole.
 */
function bayCandidate(aim: Aim, random: Random): Candidate {
  const { plan, shape } = aim;
  const { depth, width, bow } = SURPRISE.bay;
  const { bEnd } = sheetMarks(plan, shape);
  const inward = 1 - between(random, depth);
  const p: Vec2 = [bEnd[0] * inward, bEnd[1] * inward];
  const angle = plan.omega * (1 - between(random, width));
  const rim = sheetRim(plan, shape)(angle);
  const q = polar(rim, angle);
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const l = hypot(dx, dy);
  // The unit normal of the side, toward the corner cut off, and how far off that corner is.
  const side = ((bEnd[0] - p[0]) * -dy + (bEnd[1] - p[1]) * dx) / l;
  const toward = Math.sign(side) / l;
  const bulge = Math.abs(side) * between(random, bow);
  const e = SURPRISE.overshoot;
  // Both ends run past the paper's edge, square to the fold and out along the ray at the rim.
  const path: Vec2[] = [[p[0] - Math.sin(plan.omega) * e, p[1] + Math.cos(plan.omega) * e]];
  for (let i = 0; i <= SURPRISE.arcPoints; i++) {
    const t = i / SURPRISE.arcPoints;
    const k = Math.sin(t * Math.PI) * bulge * toward;
    path.push([p[0] + dx * t - dy * k, p[1] + dy * t + dx * k]);
  }
  path.push(polar(rim + e, angle));
  return {
    cut: {
      source: { tool: 'scissors', closed: false, points: path, keep: 0 },
      guide: [path],
      closed: false,
      kind: 'bay',
      target: aim.target,
    },
    use: 1,
  };
}

/** The farthest an open center may reach: a ring of paper stays between it and the nearest cut. */
const centerRoom = (aim: Aim): number =>
  Math.min(
    SURPRISE.center.radius[1],
    clearance(aim.map.outline, [0, 0], EDGE.cut) - SURPRISE.center.ring,
  );

/**
 * An open center: a stroke across the wedge's tip from fold to fold, straight or bowed, nearer the
 * center on one fold than on the other. Unfolded, it opens a star, a flower or a near circle. It
 * is sized by the cuts round the center, not by the target.
 */
function centerCandidate(aim: Aim, random: Random): Candidate | null {
  const { omega } = aim.plan;
  const { radius, waist, bow } = SURPRISE.center;
  const most = centerRoom(aim);
  if (most < radius[0]) return null;
  const reach = between(random, [radius[0], most]);
  const near = between(random, waist);
  const farOnA = random() < 0.5;
  const p = polar(farOnA ? 1 : near, 0);
  const q = polar(farOnA ? near : 1, omega);
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const out = between(random, bow);
  const side: Vec2[] = [];
  for (let i = 0; i <= SURPRISE.arcPoints; i++) {
    const t = i / SURPRISE.arcPoints;
    const k = Math.sin(t * Math.PI) * out;
    side.push([p[0] + dx * t + dy * k, p[1] + dy * t - dx * k]);
  }
  // Drawn at any size, then scaled so that its farthest point is where the opening reaches.
  const scale = reach / Math.max(...side.map(([x, y]) => hypot(x, y)));
  const line = side.map(([x, y]): Vec2 => [x * scale, y * scale]);
  const first = line[0]!;
  const last = line[line.length - 1]!;
  const e = SURPRISE.overshoot;
  // Both ends run past the paper's edge, square to their folds.
  const path: Vec2[] = [
    [first[0], first[1] - e],
    ...line,
    [last[0] - Math.sin(omega) * e, last[1] + Math.cos(omega) * e],
  ];
  return {
    cut: {
      source: { tool: 'scissors', closed: false, points: path, keep: 0 },
      guide: [path],
      closed: false,
      kind: 'center',
      target: aim.target,
    },
    use: reach / most,
  };
}

/** The largest patch the room at the target holds with a bridge to spare round its holes. */
const patchRoom = (aim: Aim): number => aim.room - SURPRISE.guards.bridge;

/** True when the sheet's motif can be cut and the target has room for the stage's least patch. */
const patchFits = (aim: Aim): boolean =>
  densestWith(aim.style.palette.motif) !== null && patchRoom(aim) >= aim.stage.patch[0];

/** A round patch of the sheet's motif centered on the target, its radius within the room there. */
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
      guide: [guide],
      closed: true,
      kind: 'pattern',
      target: at,
    },
    use: size / patchRoom(aim),
  };
}

/**
 * The places where one of the sheet's latest stamps could be cut again beside itself: a step on
 * round the center either way (unfolded, a ring of them) and a step in or out along its ray.
 * A place counts when it is on the paper with a bridge to spare all round, and the stamp takes
 * a share of the sheet inside `range`.
 */
export function rowSpots(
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
    // A chord of `step` at this radius; too near the center there is no such turn.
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

/** True when the room holds one of the sheet's stamps at the floor size or larger. */
const stampFits = (style: Style, stage: Stage, room: number): boolean =>
  style.palette.stamps.some((id) => reachIn(stage, room) / unitReach(id) >= SURPRISE.stampFloor);

/** A kind's weight on this sheet: its weight at this stage, less the more of it the sheet has. */
export const weightOf = (style: Style, stage: Stage, kind: SurpriseKind): number =>
  stage.weights[kind] / (1 + style.counts[kind]);

/**
 * One kind of cut, whole: everything the chooser needs to know of it. A new kind is one more
 * entry here and its name in `SURPRISE_KINDS`.
 */
export interface Kind {
  /**
   * Its weight in each stage of the arc, blended between them (`surpriseStage`). Over the kinds,
   * each stage's weights sum to 1.
   */
  readonly weights: Readonly<Record<StageName, number>>;
  /**
   * True when its cut lies wholly on the paper, so it takes its own area at least and one too
   * large is refused before it is tried.
   */
  readonly onPaper: boolean;
  /** True when it can be built at this target at all. */
  readonly fits: (aim: Aim) => boolean;
  /** One candidate at the target, sized to the room; null when the room does not hold it. */
  readonly build: (aim: Aim, random: Random) => Candidate | null;
}

/** True when the edge an edge stamp would hang on holds one of the sheet's stamps. */
function edgeFits(aim: Aim): boolean {
  const hung = hangOn(aim);
  return hung !== null && stampFits(aim.style, aim.stage, hung.room);
}

export const KINDS: Readonly<Record<SurpriseKind, Kind>> = {
  interior: {
    weights: { shape: 0.25, detail: 0.3, adorn: 0 },
    onPaper: true,
    fits: (aim) => stampFits(aim.style, aim.stage, aim.room),
    build: interiorCandidate,
  },
  edge: {
    weights: { shape: 0.25, detail: 0.1, adorn: 0 },
    onPaper: false,
    fits: edgeFits,
    build: edgeCandidate,
  },
  notch: {
    weights: { shape: 0.3, detail: 0.1, adorn: 0 },
    onPaper: false,
    fits: (aim) => aim.fold !== null && reachIn(aim.stage, aim.fold.room) >= SURPRISE.notchFloor,
    build: notchCandidate,
  },
  trim: {
    weights: { shape: 0.1, detail: 0, adorn: 0 },
    onPaper: false,
    fits: (aim) =>
      aim.corner !== null &&
      !rimDone(aim.style) &&
      reachIn(aim.stage, aim.corner.room) >= SURPRISE.trimFloor,
    build: trimCandidate,
  },
  // Never drawn by weight: whether a sheet opens with one is a draw of its own (`SURPRISE.bay`).
  bay: {
    weights: { shape: 0, detail: 0, adorn: 0 },
    onPaper: false,
    fits: () => true,
    build: bayCandidate,
  },
  // Nor is this: a draw of its own on a sheet's second cut (`SURPRISE.center`).
  center: {
    weights: { shape: 0, detail: 0, adorn: 0 },
    onPaper: false,
    fits: (aim) => centerRoom(aim) >= SURPRISE.center.radius[0],
    build: centerCandidate,
  },
  pattern: {
    weights: { shape: 0.1, detail: 0.2, adorn: 0 },
    onPaper: false,
    fits: patchFits,
    build: patternCandidate,
  },
  row: {
    weights: { shape: 0, detail: 0.3, adorn: 0 },
    onPaper: true,
    fits: (aim) => aim.rows.length > 0,
    build: rowCandidate,
  },
  edging: {
    weights: { shape: 0, detail: 0, adorn: 0.3 },
    onPaper: false,
    fits: edgingFits,
    build: edgingCandidate,
  },
  border: {
    weights: { shape: 0, detail: 0, adorn: 0.25 },
    onPaper: false,
    fits: borderFits,
    build: borderCandidate,
  },
  fill: {
    weights: { shape: 0, detail: 0, adorn: 0.15 },
    onPaper: false,
    fits: fillFits,
    build: fillCandidate,
  },
  beading: {
    weights: { shape: 0, detail: 0, adorn: 0.15 },
    onPaper: false,
    fits: haloFits,
    build: haloCandidate('beading'),
  },
  echo: {
    weights: { shape: 0, detail: 0, adorn: 0.15 },
    onPaper: false,
    fits: haloFits,
    build: haloCandidate('echo'),
  },
};

/** True for a kind only the last stage has: the decorations. */
const adorns = (kind: SurpriseKind): boolean =>
  KINDS[kind].weights.shape + KINDS[kind].weights.detail === 0;

/**
 * The kinds that can be built at this target at all, each with its weight. The kind of the
 * sheet's last cut is not among them, nor is a kind the stage gives no weight.
 */
export function kindsAt(aim: Aim): [SurpriseKind, number][] {
  // A sheet whose rim is still whole is shaped a little longer before anything adorns it.
  const early = !aim.stage.adorning && aim.style.rimCuts === 0;
  return SURPRISE_KINDS.filter(
    (kind) =>
      kind !== aim.style.lastKind &&
      aim.stage.weights[kind] > 0 &&
      !(early && adorns(kind)) &&
      KINDS[kind].fits(aim),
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

/** A target drawn from the map, snapped onto the bisector when it lies close beside it. */
export function takeAim(
  common: Omit<Aim, 'calm' | 'target' | 'snapped' | 'room' | 'edge' | 'fold' | 'corner'>,
  most: number,
  picked: { index: number; at: Vec2 },
): Aim {
  const { plan, paper, map, shape } = common;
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
export function drawKind(kinds: readonly [SurpriseKind, number][], random: Random): SurpriseKind {
  let pick = random() * kinds.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [kind, weight] of kinds) {
    pick -= weight;
    if (pick <= 0) return kind;
  }
  return kinds[kinds.length - 1]![0];
}
