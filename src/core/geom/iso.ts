// Iso2 algebra: paper-to-plane rigid transforms, possibly mirrored.
import { EPS } from '../constants.ts';
import type { Iso2, Line, Vec2 } from './types.ts';

export const identity = (): Iso2 => ({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });

export const apply = (m: Iso2, p: Vec2): Vec2 => [
  m.a * p[0] + m.b * p[1] + m.tx,
  m.c * p[0] + m.d * p[1] + m.ty,
];

/** Apply the linear part only (for directions). */
export const applyDir = (m: Iso2, v: Vec2): Vec2 => [
  m.a * v[0] + m.b * v[1],
  m.c * v[0] + m.d * v[1],
];

export const det = (m: Iso2): number => m.a * m.d - m.b * m.c;

/** `compose(f, g)` is f ∘ g: apply g first, then f. */
export function compose(f: Iso2, g: Iso2): Iso2 {
  return {
    a: f.a * g.a + f.b * g.c,
    b: f.a * g.b + f.b * g.d,
    c: f.c * g.a + f.d * g.c,
    d: f.c * g.b + f.d * g.d,
    tx: f.a * g.tx + f.b * g.ty + f.tx,
    ty: f.c * g.tx + f.d * g.ty + f.ty,
  };
}

export function invert(m: Iso2): Iso2 {
  const k = det(m);
  if (Math.abs(k) < EPS) throw new Error('invert: singular transform');
  const a = m.d / k;
  const b = -m.b / k;
  const c = -m.c / k;
  const d = m.a / k;
  return { a, b, c, d, tx: -(a * m.tx + b * m.ty), ty: -(c * m.tx + d * m.ty) };
}

/** Reflection across a line (det = −1). */
export function reflectAcross(line: Line): Iso2 {
  const [dx, dy] = line.d;
  const a = dx * dx - dy * dy;
  const b = 2 * dx * dy;
  const [px, py] = line.p;
  // x' = R x + (p − R p)
  return { a, b, c: b, d: -a, tx: px - (a * px + b * py), ty: py - (b * px - a * py) };
}

/** Rotation by `rad` counter-clockwise about `center`. */
export function rotateAbout(center: Vec2, rad: number): Iso2 {
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  const [px, py] = center;
  return {
    a: cs,
    b: -sn,
    c: sn,
    d: cs,
    tx: px - (cs * px - sn * py),
    ty: py - (sn * px + cs * py),
  };
}

export const translate = (v: Vec2): Iso2 => ({ a: 1, b: 0, c: 0, d: 1, tx: v[0], ty: v[1] });

/** True when the transform keeps the paper's front facing the viewer (not mirrored). */
export const isUpFacing = (m: Iso2): boolean => det(m) > 0;

/** True when the linear part is orthogonal with |det| = 1 within `tol`. */
export function isIsometry(m: Iso2, tol = EPS): boolean {
  const c1 = m.a * m.a + m.c * m.c;
  const c2 = m.b * m.b + m.d * m.d;
  const o = m.a * m.b + m.c * m.d;
  return (
    Math.abs(c1 - 1) <= tol &&
    Math.abs(c2 - 1) <= tol &&
    Math.abs(o) <= tol &&
    Math.abs(Math.abs(det(m)) - 1) <= tol
  );
}

/** Largest absolute difference between the six entries. */
export const isoDistance = (m: Iso2, n: Iso2): number =>
  Math.max(
    Math.abs(m.a - n.a),
    Math.abs(m.b - n.b),
    Math.abs(m.c - n.c),
    Math.abs(m.d - n.d),
    Math.abs(m.tx - n.tx),
    Math.abs(m.ty - n.ty),
  );

export const isoEquals = (m: Iso2, n: Iso2, tol = EPS): boolean => isoDistance(m, n) <= tol;

/** The image of a line under the transform. */
export function applyLine(m: Iso2, line: Line): Line {
  return { p: apply(m, line.p), d: applyDir(m, line.d) };
}
