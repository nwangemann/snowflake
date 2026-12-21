// Surprise: one random cut that always changes the paper and never lets go of a fold. A pure
// chooser: it takes a random source (`Math.random` in the app, a seeded one in tests), builds
// up to `SURPRISE.tries` candidates by weight and returns the first that passes the checks.

import type { CutSource } from './document.ts';
import { removalOf } from './document.ts';
import {
  applyCut,
  containsPoint,
  distanceToOutline,
  joined,
  regionArea,
  toRings,
} from './paper.ts';
import type { Region } from './paper.ts';
import { MOTIFS, type PatternSpec } from './patterns.ts';
import { placeStamp, STAMP_IDS, type StampPlacement } from './stamps.ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';

export const SURPRISE = {
  /** How many candidates are tried before giving up. */
  tries: 12,
  /** The share of the current paper's area a cut may take away. */
  minShare: 0.015,
  maxShare: 0.12,
  /** Candidate kinds and their weights (they sum to 1). */
  weights: { stamp: 0.4, notch: 0.25, trim: 0.15, pattern: 0.2 },
  stampSize: [0.08, 0.2],
  /** Stamps are turned in steps of this many degrees. */
  stampStepDeg: 15,
  /** Notch depth, and its width as a multiple of the depth. */
  notchDepth: [0.04, 0.14],
  notchWidth: [0.9, 1.7],
  /** The notch's first end starts this far past the edge, so the line cuts clean through. */
  overshoot: 0.015,
  /** A V notch or an arc notch: the share of notches that are arcs, and the arc's points. */
  arcShare: 0.4,
  arcPoints: 9,
  /** A rim trim runs this far along each side of the corner, and an arc bulges by this share. */
  trimReach: [0.1, 0.32],
  trimArcShare: 0.4,
  trimBulge: 0.18,
  /** Pattern density, the interior margin, how many places are tried, the patch's corners. */
  density: [0.4, 0.9],
  patternMargin: 0.12,
  /** The patch's radius: big enough that the holes take the minimum share of the paper. */
  patchSize: [0.1, 0.2],
  patternPlaces: 30,
  patchCorners: 40,
} as const;

/** One chosen cut: what to commit, and the line the interface draws on before it happens. */
export interface Surprise {
  source: CutSource;
  /** Paper-unit points of the line to stroke on (a ring when `closed`). */
  guide: Vec2[];
  closed: boolean;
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

/** A point on the outline of the paper, chosen by length. */
function outlinePoint(paper: Region, random: Random): Vec2 | null {
  const rings = toRings(paper);
  let total = 0;
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const d = sub(ring[(i + 1) % ring.length]!, ring[i]!);
      total += Math.hypot(d[0], d[1]);
    }
  if (total === 0) return null;
  let pick = random() * total;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (pick <= l) return lerp(p, q, l === 0 ? 0 : pick / l);
      pick -= l;
    }
  }
  return null;
}

const sub = (p: Vec2, q: Vec2): Vec2 => [p[0] - q[0], p[1] - q[1]];

function stampCandidate(paper: Region, random: Random): Surprise | null {
  const at = outlinePoint(paper, random);
  if (!at) return null;
  const step = (Math.PI * 2) / (360 / SURPRISE.stampStepDeg);
  const placement: StampPlacement = {
    stamp: STAMP_IDS[Math.floor(random() * STAMP_IDS.length)]!,
    x: at[0],
    y: at[1],
    size: between(random, SURPRISE.stampSize),
    stretch: 1,
    rotation: Math.floor(random() * (360 / SURPRISE.stampStepDeg)) * step,
  };
  return {
    source: { tool: 'stamp', placement, keep: 0 },
    guide: placeStamp(placement),
    closed: true,
  };
}

/** The reflection that carries the A edge onto the B edge. */
function mirrorToB(plan: FoldPlan, p: Vec2): Vec2 {
  const c = Math.cos(plan.omega);
  const s = Math.sin(plan.omega);
  return [p[0] * c + p[1] * s, p[0] * s - p[1] * c];
}

function notchCandidate(plan: FoldPlan, random: Random): Surprise | null {
  const depth = between(random, SURPRISE.notchDepth);
  const width = depth * between(random, SURPRISE.notchWidth);
  const edge = plan.wedge[1]![0];
  const room = edge - width - 0.1;
  if (room <= 0) return null;
  const x0 = 0.1 + random() * room;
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
  const guide = random() < 0.5 ? path : path.map((p) => mirrorToB(plan, p));
  return {
    source: { tool: 'scissors', closed: false, points: guide, keep: 0 },
    guide,
    closed: false,
  };
}

function trimCandidate(plan: FoldPlan, random: Random): Surprise | null {
  const { at, edge, rim } = corner(plan, random() < 0.5);
  const reach = (towards: Vec2): number => {
    const l = Math.hypot(towards[0] - at[0], towards[1] - at[1]);
    return Math.min(between(random, SURPRISE.trimReach), l * 0.6) / l;
  };
  const p = lerp(at, edge, reach(edge));
  const q = lerp(at, rim, reach(rim));
  // Carry both ends a little past the paper's edge so the line cuts clean through.
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const l = Math.hypot(dx, dy);
  if (l === 0) return null;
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
  };
}

function patternCandidate(plan: FoldPlan, paper: Region, random: Random): Surprise | null {
  const far = plan.wedge[1]![0];
  for (let i = 0; i < SURPRISE.patternPlaces; i++) {
    const r = random() * far;
    const a = random() * plan.omega;
    const at: Vec2 = [r * Math.cos(a), r * Math.sin(a)];
    if (!containsPoint(paper, at) || distanceToOutline(paper, at) < SURPRISE.patternMargin)
      continue;
    const size = between(random, SURPRISE.patchSize);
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
    return { source: { tool: 'pattern', spec, keep: 0 }, guide, closed: true };
  }
  return null;
}

function candidate(plan: FoldPlan, paper: Region, random: Random): Surprise | null {
  const { stamp, notch, trim } = SURPRISE.weights;
  const pick = random();
  if (pick < stamp) return stampCandidate(paper, random);
  if (pick < stamp + notch) return notchCandidate(plan, random);
  if (pick < stamp + notch + trim) return trimCandidate(plan, random);
  return patternCandidate(plan, paper, random);
}

const RANK = { whole: 0, pairs: 1, loose: 2 } as const;

/**
 * One random cut for this paper, or null if none of the tries qualified. A candidate qualifies
 * when it changes the paper, leaves it no looser than it was and takes between `minShare` and
 * `maxShare` of its area.
 */
export function chooseSurprise(plan: FoldPlan, paper: Region, random: Random): Surprise | null {
  const area = regionArea(paper);
  const before = RANK[joined(plan, paper)];
  for (let i = 0; i < SURPRISE.tries; i++) {
    const found = candidate(plan, paper, random);
    if (!found) continue;
    const outcome = applyCut(plan, paper, removalOf(found.source, paper), {
      keep: found.source.keep,
    });
    if (!outcome.changed || RANK[joined(plan, outcome.paper)] > before) continue;
    const share = (area - regionArea(outcome.paper)) / area;
    if (share >= SURPRISE.minShare && share <= SURPRISE.maxShare) return found;
  }
  return null;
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
