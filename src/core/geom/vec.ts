// 2D vector helpers. Pure functions over readonly tuples.
import { EPS } from '../constants.ts';
import type { Vec2 } from './types.ts';

export const vec = (x: number, y: number): Vec2 => [x, y];
export const add = (p: Vec2, q: Vec2): Vec2 => [p[0] + q[0], p[1] + q[1]];
export const sub = (p: Vec2, q: Vec2): Vec2 => [p[0] - q[0], p[1] - q[1]];
export const scale = (p: Vec2, k: number): Vec2 => [p[0] * k, p[1] * k];
export const dot = (p: Vec2, q: Vec2): number => p[0] * q[0] + p[1] * q[1];
/** The z component of the 3D cross product: positive when q is counter-clockwise from p. */
export const cross = (p: Vec2, q: Vec2): number => p[0] * q[1] - p[1] * q[0];
/**
 * The length of (x, y). Not `Math.hypot`: its last digit differs between browser engines, and a
 * square root of a sum of squares is the same everywhere, so a paper is the same on every device.
 */
export const hypot = (x: number, y: number): number => Math.sqrt(x * x + y * y);
export const len = (p: Vec2): number => hypot(p[0], p[1]);
export const dist = (p: Vec2, q: Vec2): number => hypot(p[0] - q[0], p[1] - q[1]);
/** Rotate by +90°. */
export const perp = (p: Vec2): Vec2 => [-p[1], p[0]];
export const lerp = (p: Vec2, q: Vec2, t: number): Vec2 => [
  p[0] + (q[0] - p[0]) * t,
  p[1] + (q[1] - p[1]) * t,
];
export const mid = (p: Vec2, q: Vec2): Vec2 => lerp(p, q, 0.5);

export function normalize(p: Vec2): Vec2 {
  const l = len(p);
  if (l < EPS) throw new Error(`normalize: zero-length vector (${p[0]}, ${p[1]})`);
  return [p[0] / l, p[1] / l];
}

/** True when the points are within `tol` of each other (never compare floats with ===). */
export const near = (p: Vec2, q: Vec2, tol = EPS): boolean => dist(p, q) <= tol;
