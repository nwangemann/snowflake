// Lines and segments.
import { EPS } from '../constants.ts';
import type { Line, Vec2 } from './types.ts';
import { add, cross, dot, hypot, normalize, scale, sub } from './vec.ts';

/** The directed line from `a` toward `b`. */
export function lineThrough(a: Vec2, b: Vec2): Line {
  return { p: a, d: normalize(sub(b, a)) };
}

/** A line through `p` at `deg` degrees counter-clockwise from +x. */
export function lineAt(p: Vec2, deg: number): Line {
  const r = (deg * Math.PI) / 180;
  return { p, d: [Math.cos(r), Math.sin(r)] };
}

/** Signed distance from the line to `pt`: positive on the left of the direction. */
export const side = (line: Line, pt: Vec2): number => cross(line.d, sub(pt, line.p));

/** The foot of the perpendicular from `pt` onto the line. */
export const project = (line: Line, pt: Vec2): Vec2 =>
  add(line.p, scale(line.d, dot(sub(pt, line.p), line.d)));

/** The mirror image of `pt` across the line. */
export function reflectPoint(line: Line, pt: Vec2): Vec2 {
  const f = project(line, pt);
  return [2 * f[0] - pt[0], 2 * f[1] - pt[1]];
}

/** The same line with its direction reversed (left and right swap). */
export const flipLine = (line: Line): Line => ({ p: line.p, d: [-line.d[0], -line.d[1]] });

/** The intersection of two lines, or null when they are parallel. */
export function intersectLines(l1: Line, l2: Line): Vec2 | null {
  const den = cross(l1.d, l2.d);
  if (Math.abs(den) < EPS) return null;
  const t = cross(sub(l2.p, l1.p), l2.d) / den;
  return add(l1.p, scale(l1.d, t));
}

/** True when the two lines are the same set of points (direction may differ). */
export const sameLine = (l1: Line, l2: Line, tol = EPS): boolean =>
  Math.abs(cross(l1.d, l2.d)) < tol && Math.abs(side(l1, l2.p)) < tol;

export type Segment = readonly [Vec2, Vec2];

/**
 * The shared part of two collinear segments, or null when they are not collinear
 * or share less than EPS of length.
 */
export function segmentOverlap(s1: Segment, s2: Segment): Segment | null {
  const [a, b] = s1;
  const l = sub(b, a);
  const length = hypot(l[0], l[1]);
  if (length < EPS) return null;
  const d: Vec2 = [l[0] / length, l[1] / length];
  const base: Line = { p: a, d };
  if (Math.abs(side(base, s2[0])) > EPS || Math.abs(side(base, s2[1])) > EPS) return null;
  const t0 = dot(sub(s2[0], a), d);
  const t1 = dot(sub(s2[1], a), d);
  const lo = Math.max(0, Math.min(t0, t1));
  const hi = Math.min(length, Math.max(t0, t1));
  if (hi - lo < EPS) return null;
  return [add(a, scale(d, lo)), add(a, scale(d, hi))];
}
