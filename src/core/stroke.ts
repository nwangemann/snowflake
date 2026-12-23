// From a finger's path to a cut: fit it (Exact or Smooth), forgive ends that
// stop just short of the paper's edge, and build the shape to remove.

import { FIT, fitExact, fitSmooth, type FitKind } from './fit.ts';
import {
  containsPoint,
  distanceToOutline,
  kerfRegion,
  outlineRegion,
  rayToOutline,
  type Region,
} from './paper.ts';
import type { Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

export type StrokeMode = 'exact' | 'smooth';

/** In pixels. An end inside the paper and this close to its edge is carried over the edge. */
export const END_REACH = 16;
/** In pixels. How far past the edge a carried end goes. */
export const END_OVERSHOOT = 5;
/** In pixels. The stretch of path an end's direction is measured over. */
const END_TANGENT_SPAN = 12;

export interface StrokeCut {
  kind: FitKind;
  closed: boolean;
  /** The cleaned path in paper units, ends already carried over the edge: what to draw as the cut line. */
  path: Vec2[];
  removal: Region;
}

function outwardTangent(path: readonly Vec2[], atStart: boolean, span: number): Vec2 {
  const end = atStart ? path[0]! : path[path.length - 1]!;
  let other = end;
  for (let k = 1; k < path.length; k++) {
    other = atStart ? path[k]! : path[path.length - 1 - k]!;
    if (hypot(end[0] - other[0], end[1] - other[1]) >= span) break;
  }
  const dx = end[0] - other[0];
  const dy = end[1] - other[1];
  const l = hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

/** Carry an open path's ends over the paper's edge when they stop just short of it. */
export function carryEnds(paper: Region, path: readonly Vec2[], unit: number): Vec2[] {
  const out = path.slice();
  for (const atStart of [true, false]) {
    const end = atStart ? out[0]! : out[out.length - 1]!;
    if (!containsPoint(paper, end)) continue;
    const reach = END_REACH * unit;
    if (distanceToOutline(paper, end) > reach) continue;
    const dir = outwardTangent(out, atStart, END_TANGENT_SPAN * unit);
    // Straight on if the edge is ahead; otherwise the end stays where it is.
    const ahead = rayToOutline(paper, end, dir, reach * 2);
    if (ahead === null) continue;
    const far = ahead + END_OVERSHOOT * unit;
    const carried: Vec2 = [end[0] + dir[0] * far, end[1] + dir[1] * far];
    if (atStart) out.unshift(carried);
    else out.push(carried);
  }
  return out;
}

/**
 * `raw` is the pointer path in paper units; `unit` is paper units per screen
 * pixel at the current zoom; `angleStep` is half the wedge angle.
 * Returns null for a stroke too short to mean anything.
 */
export function strokeToCut(
  paper: Region,
  raw: readonly Vec2[],
  mode: StrokeMode,
  unit: number,
  angleStep: number,
): StrokeCut | null {
  const fit = mode === 'smooth' ? fitSmooth(raw, unit, angleStep, FIT) : fitExact(raw, unit, FIT);
  if (!fit) return null;
  if (fit.closed) {
    return { kind: fit.kind, closed: true, path: fit.points, removal: outlineRegion([fit.points]) };
  }
  const path = carryEnds(paper, fit.points, unit);
  return { kind: fit.kind, closed: false, path, removal: kerfRegion(path) };
}
