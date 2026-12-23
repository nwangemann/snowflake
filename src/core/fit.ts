// Smooth mode: replace a hand-drawn stroke with the cleanest curve that still
// says what the hand meant. Pure functions; lengths in the tuning table are in
// screen pixels, and `unit` converts them (paper units per pixel at the
// current zoom), so the result feels the same at every zoom.

import type { Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

export type FitKind =
  'line' | 'arc' | 'curve' | 'corners' | 'circle' | 'ellipse' | 'polygon' | 'freehand';

export interface Fit {
  kind: FitKind;
  /** The cleaned path. For a closed fit the first point is not repeated. */
  points: Vec2[];
  closed: boolean;
}

/** Tuning, in pixels unless the name says otherwise. Chosen on synthetic strokes; see the fit tests. */
export const FIT = {
  resample: 3,
  minLength: 8,
  closeGap: 16,
  closeGapShare: 0.14,
  closeMinLength: 50,
  cornerWindow: 18,
  cornerAngleDeg: 48,
  /** A candidate is acceptable when rms ≤ rmsBase + rmsShare·length and max ≤ maxBase + maxShare·length. */
  rmsBase: 2.2,
  rmsShare: 0.011,
  maxBase: 6,
  maxShare: 0.032,
  /** Added to a candidate's rms before comparing: simpler shapes win near-ties. */
  costArc: 0.9,
  costCurve: 1.8,
  costCorner: 0.7,
  costEllipse: 0.8,
  /** A candidate with no corners pays this for every sharp turn the stroke has. */
  costMissedCorner: 0.8,
  /** Each cost also grows by this share of the stroke's length: a long stroke wobbles more. */
  costShare: 0.006,
  /** An arc flatter than this share of its chord is a line. */
  minSagittaShare: 0.035,
  /** An ellipse rounder than this is a circle. */
  circleAspect: 1.18,
  snapAngleDeg: 5,
  /** A line is only turned to a snapped angle if its ends move less than this. */
  snapMaxShift: 9,
  /** At most this many samples are fitted, however long the stroke. */
  maxSamples: 140,
  flatten: 0.35,
  exactSigma: 1.6,
  exactSimplify: 0.35,
} as const;

// ------------------------------------------------------------ small helpers

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const dist = (a: Vec2, b: Vec2): number => hypot(a[0] - b[0], a[1] - b[1]);

export function pathLength(pts: readonly Vec2[], closed = false): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  if (closed && pts.length > 1) total += dist(pts[pts.length - 1]!, pts[0]!);
  return total;
}

/** Points at equal steps along the path, ends included. */
export function resample(pts: readonly Vec2[], step: number): Vec2[] {
  if (pts.length < 2) return pts.slice();
  const total = pathLength(pts);
  const count = Math.max(1, Math.round(total / step));
  const gap = total / count;
  const out: Vec2[] = [pts[0]!];
  let walked = 0;
  let next = gap;
  for (let i = 1; i < pts.length && out.length < count; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const d = dist(a, b);
    if (d === 0) continue;
    while (next <= walked + d + 1e-12 && out.length < count) {
      const t = (next - walked) / d;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      next += gap;
    }
    walked += d;
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
  return hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vy * t);
}

function distToPath(p: Vec2, path: readonly Vec2[], closed: boolean): number {
  let best = Infinity;
  const n = path.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++)
    best = Math.min(best, distToSegment(p, path[i]!, path[(i + 1) % n]!));
  return best;
}

/** How far the stroke strays from a candidate, both ways, as [rms, max]. */
function deviation(
  stroke: readonly Vec2[],
  path: readonly Vec2[],
  closed: boolean,
): [number, number] {
  let sum = 0;
  let max = 0;
  for (const p of stroke) {
    const d = distToPath(p, path, closed);
    sum += d * d;
    max = Math.max(max, d);
  }
  // The other way round catches a candidate that overshoots the stroke.
  const probe = resample(closed ? [...path, path[0]!] : path, pathLength(path, closed) / 24);
  for (const p of probe) max = Math.max(max, distToPath(p, stroke, closed));
  return [Math.sqrt(sum / stroke.length), max];
}

// ------------------------------------------------------------ primitives

/** A circular arc from a to b whose midpoint stands `sagitta` to the left of the chord. */
function arcPoints(a: Vec2, b: Vec2, sagitta: number, tolerance: number): Vec2[] {
  const chord = dist(a, b);
  if (Math.abs(sagitta) < 1e-9 || chord < 1e-9) return [a, b];
  const radius = (chord * chord) / (8 * Math.abs(sagitta)) + Math.abs(sagitta) / 2;
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const nx = -(b[1] - a[1]) / chord;
  const ny = (b[0] - a[0]) / chord;
  const side = Math.sign(sagitta);
  const cx = mx + nx * (sagitta - side * radius);
  const cy = my + ny * (sagitta - side * radius);
  const a0 = Math.atan2(a[1] - cy, a[0] - cx);
  let sweep = Math.atan2(b[1] - cy, b[0] - cx) - a0;
  // The bulge is on the left when the sweep is clockwise, and the other way round.
  if (side > 0) while (sweep > 0) sweep -= 2 * Math.PI;
  else while (sweep < 0) sweep += 2 * Math.PI;
  const stepAngle = 2 * Math.acos(Math.max(0, 1 - tolerance / radius));
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / Math.max(stepAngle, 0.02)));
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = a0 + (sweep * i) / steps;
    out.push([cx + radius * Math.cos(t), cy + radius * Math.sin(t)]);
  }
  out[0] = a;
  out[out.length - 1] = b;
  return out;
}

function bestArc(stroke: readonly Vec2[], tolerance: number): { points: Vec2[]; sagitta: number } {
  const a = stroke[0]!;
  const b = stroke[stroke.length - 1]!;
  const chord = dist(a, b);
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const nx = chord > 0 ? -(b[1] - a[1]) / chord : 0;
  const ny = chord > 0 ? (b[0] - a[0]) / chord : 0;
  // Distance to the whole circle: exact for points beside the arc, and cheap.
  const score = (s: number): number => {
    let sum = 0;
    if (Math.abs(s) < 1e-9) {
      for (const p of stroke) sum += ((p[0] - mx) * nx + (p[1] - my) * ny) ** 2;
      return sum;
    }
    const radius = (chord * chord) / (8 * Math.abs(s)) + Math.abs(s) / 2;
    const k = s - Math.sign(s) * radius;
    const cx = mx + nx * k;
    const cy = my + ny * k;
    for (const p of stroke) sum += (hypot(p[0] - cx, p[1] - cy) - radius) ** 2;
    return sum;
  };
  // Coarse scan, then golden-section refinement round the best sample.
  // A circle through both ends is shared by two arcs, one each side of the
  // chord, so the side is fixed first: the one the middle of the stroke is on.
  const middle = stroke[stroke.length >> 1]!;
  const side = (middle[0] - mx) * nx + (middle[1] - my) * ny >= 0 ? 1 : -1;
  let best = 0;
  let bestScore = Infinity;
  const reach = chord * 1.2;
  for (let i = 0; i <= 32; i++) {
    const s = (side * reach * i) / 32;
    const v = score(s);
    if (v < bestScore) {
      bestScore = v;
      best = s;
    }
  }
  let lo = side > 0 ? Math.max(0, best - reach / 32) : best - reach / 32;
  let hi = side > 0 ? best + reach / 32 : Math.min(0, best + reach / 32);
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 18; i++) {
    const x1 = hi - g * (hi - lo);
    const x2 = lo + g * (hi - lo);
    if (score(x1) < score(x2)) hi = x2;
    else lo = x1;
  }
  const sagitta = (lo + hi) / 2;
  return { points: arcPoints(a, b, sagitta, tolerance), sagitta };
}

/** Least-squares cubic Bézier with fixed ends, flattened. */
function bestCurve(stroke: readonly Vec2[], tolerance: number): Vec2[] {
  const n = stroke.length;
  const p0 = stroke[0]!;
  const p3 = stroke[n - 1]!;
  const ts: number[] = [0];
  for (let i = 1; i < n; i++) ts.push(ts[i - 1]! + dist(stroke[i - 1]!, stroke[i]!));
  const total = ts[n - 1]! || 1;
  let c11 = 0;
  let c12 = 0;
  let c22 = 0;
  let x1 = 0;
  let y1 = 0;
  let x2 = 0;
  let y2 = 0;
  for (let i = 0; i < n; i++) {
    const t = ts[i]! / total;
    const u = 1 - t;
    const b1 = 3 * t * u * u;
    const b2 = 3 * t * t * u;
    const rx = stroke[i]![0] - (u * u * u * p0[0] + t * t * t * p3[0]);
    const ry = stroke[i]![1] - (u * u * u * p0[1] + t * t * t * p3[1]);
    c11 += b1 * b1;
    c12 += b1 * b2;
    c22 += b2 * b2;
    x1 += b1 * rx;
    y1 += b1 * ry;
    x2 += b2 * rx;
    y2 += b2 * ry;
  }
  const det = c11 * c22 - c12 * c12;
  if (Math.abs(det) < 1e-12) return [p0, p3];
  const p1: Vec2 = [(x1 * c22 - x2 * c12) / det, (y1 * c22 - y2 * c12) / det];
  const p2: Vec2 = [(x2 * c11 - x1 * c12) / det, (y2 * c11 - y1 * c12) / det];
  const steps = Math.max(8, Math.ceil(Math.sqrt(total / (tolerance * 8)) * 6));
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * t * u * u * p1[0] + 3 * t * t * u * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * t * u * u * p1[1] + 3 * t * t * u * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

/** A turn is a corner when at least this share of it happens within a third of the window. */
const CORNER_SHARPNESS = 0.7;

function turnAt(a: Vec2, b: Vec2, c: Vec2): number {
  const v1 = sub(b, a);
  const v2 = sub(c, b);
  return (
    Math.abs(Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1])) *
    (180 / Math.PI)
  );
}

/** Indices of sharp turns in an evenly resampled stroke. */
export function corners(
  stroke: readonly Vec2[],
  window: number,
  minAngleDeg: number,
  closed: boolean,
): number[] {
  const n = stroke.length;
  if (n < 2 * window + 1) return [];
  const at = (i: number): Vec2 => stroke[((i % n) + n) % n]!;
  const turn: number[] = [];
  const near = Math.max(1, Math.round(window / 3));
  for (let i = 0; i < n; i++) {
    if (!closed && (i < window || i >= n - window)) {
      turn.push(0);
      continue;
    }
    const wide = turnAt(at(i - window), at(i), at(i + window));
    // A corner turns all at once; a curve turns in proportion to the span looked at.
    const tight = Math.max(
      turnAt(at(i - near), at(i), at(i + near)),
      turnAt(at(i - near - 1), at(i - 1), at(i + near - 1)),
      turnAt(at(i - near + 1), at(i + 1), at(i + near + 1)),
    );
    turn.push(tight >= CORNER_SHARPNESS * wide ? wide : 0);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (turn[i]! < minAngleDeg) continue;
    let peak = true;
    for (let k = -window; k <= window && peak; k++) {
      if (k === 0) continue;
      const j = closed ? (((i + k) % n) + n) % n : i + k;
      if (j < 0 || j >= n) continue;
      const there = turn[j] ?? 0;
      const here = turn[i] ?? 0;
      if (there > here || (there === here && j < i)) peak = false;
    }
    if (peak) out.push(i);
  }
  return out;
}

// ------------------------------------------------------------ candidates

interface Candidate {
  kind: FitKind;
  points: Vec2[];
  closed: boolean;
  cost: number;
}

function lineOrArc(
  piece: readonly Vec2[],
  t: typeof FIT,
  unit: number,
): { points: Vec2[]; arc: boolean } {
  const a = piece[0]!;
  const b = piece[piece.length - 1]!;
  const [lineRms] = deviation(piece, [a, b], false);
  const arc = bestArc(piece, t.flatten * unit);
  const [arcRms] = deviation(piece, arc.points, false);
  const useArc =
    Math.abs(arc.sagitta) > t.minSagittaShare * dist(a, b) && arcRms + t.costArc * unit < lineRms;
  return useArc ? { points: arc.points, arc: true } : { points: [a, b], arc: false };
}

function throughCorners(
  stroke: readonly Vec2[],
  cornerAt: readonly number[],
  closed: boolean,
  t: typeof FIT,
  unit: number,
): { points: Vec2[]; arcs: number } {
  const n = stroke.length;
  const stops = closed ? cornerAt : [0, ...cornerAt, n - 1];
  const points: Vec2[] = [];
  let arcs = 0;
  const spans = closed ? stops.length : stops.length - 1;
  for (let s = 0; s < spans; s++) {
    const from = stops[s]!;
    const to = stops[(s + 1) % stops.length]!;
    const piece: Vec2[] = [];
    for (let i = from; ; i = (i + 1) % n) {
      piece.push(stroke[i]!);
      if (i === to && piece.length > 1) break;
    }
    const part = lineOrArc(piece, t, unit);
    if (part.arc) arcs++;
    points.push(...part.points.slice(0, -1));
  }
  if (!closed) points.push(stroke[n - 1]!);
  return { points, arcs };
}

function ellipse(
  stroke: readonly Vec2[],
  t: typeof FIT,
  unit: number,
): { points: Vec2[]; aspect: number } {
  let cx = 0;
  let cy = 0;
  for (const p of stroke) {
    cx += p[0];
    cy += p[1];
  }
  cx /= stroke.length;
  cy /= stroke.length;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of stroke) {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  sxx /= stroke.length;
  sxy /= stroke.length;
  syy /= stroke.length;
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const mean = (sxx + syy) / 2;
  const diff = hypot((sxx - syy) / 2, sxy);
  // Points spread evenly round an ellipse have variance a²/2 along each axis.
  let ra = Math.sqrt(2 * (mean + diff));
  let rb = Math.sqrt(2 * Math.max(mean - diff, 1e-12));
  const aspect = ra / rb;
  if (aspect < t.circleAspect) ra = rb = Math.sqrt(ra * rb);
  const steps = Math.max(
    24,
    Math.ceil((2 * Math.PI) / (2 * Math.acos(Math.max(0, 1 - (t.flatten * unit) / ra)))),
  );
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const points: Vec2[] = [];
  for (let i = 0; i < steps; i++) {
    const u = (2 * Math.PI * i) / steps;
    const x = ra * Math.cos(u);
    const y = rb * Math.sin(u);
    points.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return { points, aspect };
}

/** Turn a straight line to the nearest multiple of `stepRad` if it is already close, about its middle. */
function snapLine(
  a: Vec2,
  b: Vec2,
  stepRad: number,
  withinDeg: number,
  maxShift: number,
): [Vec2, Vec2] {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const snapped = Math.round(angle / stepRad) * stepRad;
  const half = dist(a, b) / 2;
  if (Math.abs(snapped - angle) * (180 / Math.PI) > withinDeg) return [a, b];
  if (2 * half * Math.sin(Math.abs(snapped - angle) / 2) > maxShift) return [a, b];
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = Math.cos(snapped) * half;
  const dy = Math.sin(snapped) * half;
  return [
    [mx - dx, my - dy],
    [mx + dx, my + dy],
  ];
}

// ------------------------------------------------------------ the two modes

function gaussianSmooth(
  pts: readonly Vec2[],
  sigma: number,
  pinned: ReadonlySet<number>,
  closed: boolean,
): Vec2[] {
  const n = pts.length;
  const radius = Math.ceil(sigma * 3);
  return pts.map((p, i) => {
    if (pinned.has(i) || (!closed && (i === 0 || i === n - 1))) return p;
    let wx = 0;
    let wy = 0;
    let w = 0;
    for (let k = -radius; k <= radius; k++) {
      let j = i + k;
      if (closed) j = ((j % n) + n) % n;
      else if (j < 0 || j >= n) continue;
      // Do not blur across a corner.
      let blocked = false;
      for (const c of pinned) {
        if ((k > 0 && c > i && c < j) || (k < 0 && c < i && c > j)) blocked = true;
      }
      if (blocked) continue;
      const g = Math.exp(-(k * k) / (2 * sigma * sigma));
      wx += pts[j]![0] * g;
      wy += pts[j]![1] * g;
      w += g;
    }
    return [wx / w, wy / w] as Vec2;
  });
}

function simplify(pts: readonly Vec2[], tolerance: number): Vec2[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment(pts[i]!, pts[a]!, pts[b]!);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i] === 1);
}

function isClosed(pts: readonly Vec2[], unit: number, t: typeof FIT): boolean {
  const length = pathLength(pts);
  if (length < t.closeMinLength * unit) return false;
  return (
    dist(pts[0]!, pts[pts.length - 1]!) <= Math.max(t.closeGap * unit, t.closeGapShare * length)
  );
}

/** Exact mode: the hand's own path with the sensor noise taken out. */
export function fitExact(raw: readonly Vec2[], unit: number, t: typeof FIT = FIT): Fit | null {
  if (raw.length < 2 || pathLength(raw) < t.minLength * unit) return null;
  const closed = isClosed(raw, unit, t);
  const even = resample(raw, 2 * unit);
  if (closed) even.pop();
  const pinned = new Set(corners(even, Math.round(t.cornerWindow / 2), t.cornerAngleDeg, closed));
  const smooth = gaussianSmooth(even, t.exactSigma, pinned, closed);
  const points = simplify(closed ? [...smooth, smooth[0]!] : smooth, t.exactSimplify * unit);
  if (closed) points.pop();
  return { kind: 'freehand', points, closed };
}

/**
 * Smooth mode. `angleStep` is the snapping step for straight cuts in radians
 * (half the wedge angle, so lines snap to the fold lines and their bisector).
 */
export function fitSmooth(
  raw: readonly Vec2[],
  unit: number,
  angleStep: number,
  t: typeof FIT = FIT,
): Fit | null {
  const exact = fitExact(raw, unit, t);
  if (!exact) return null;
  const closed = exact.closed;
  const step = Math.max(t.resample * unit, pathLength(raw) / t.maxSamples);
  const stroke = resample(raw, step);
  if (closed) stroke.pop();
  if (stroke.length < 3) return exact;
  const length = pathLength(stroke, closed);
  const window = Math.max(2, Math.round((t.cornerWindow * unit) / step));
  const cornerAt = corners(stroke, window, t.cornerAngleDeg, closed);
  const flat = t.flatten * unit;
  const list: Candidate[] = [];
  const add = (kind: FitKind, points: Vec2[], penalty: number): void => {
    const [rms, max] = deviation(stroke, points, closed);
    const ok =
      rms <= (t.rmsBase + (t.rmsShare * length) / unit) * unit &&
      max <= (t.maxBase + (t.maxShare * length) / unit) * unit;
    const scaled = penalty === 0 ? 0 : penalty * (unit + (t.costShare * length) / 1.8);
    if (ok) list.push({ kind, points, closed, cost: rms + scaled });
  };
  if (closed) {
    const e = ellipse(stroke, t, unit);
    const missed = t.costMissedCorner * cornerAt.length;
    add(
      e.aspect < t.circleAspect ? 'circle' : 'ellipse',
      e.points,
      missed + (e.aspect < t.circleAspect ? 0 : t.costEllipse),
    );
    if (cornerAt.length >= 2) {
      const poly = throughCorners(stroke, cornerAt, true, t, unit);
      add('polygon', poly.points, t.costCorner * cornerAt.length * 0.5 + t.costArc * poly.arcs);
    }
  } else {
    const a = stroke[0]!;
    const b = stroke[stroke.length - 1]!;
    const missed = t.costMissedCorner * cornerAt.length;
    add('line', [a, b], missed);
    const arc = bestArc(stroke, flat);
    if (Math.abs(arc.sagitta) > t.minSagittaShare * dist(a, b))
      add('arc', arc.points, t.costArc + missed);
    add('curve', bestCurve(stroke, flat), t.costCurve + missed);
    if (cornerAt.length >= 1) {
      const poly = throughCorners(stroke, cornerAt, false, t, unit);
      add('corners', poly.points, t.costCorner * cornerAt.length + t.costArc * poly.arcs);
    }
  }
  if (list.length === 0) return exact;
  const best = list.reduce((p, q) => (q.cost < p.cost ? q : p));
  if (best.kind === 'line') {
    const [a, b] = snapLine(
      best.points[0]!,
      best.points[1]!,
      angleStep,
      t.snapAngleDeg,
      t.snapMaxShift * unit,
    );
    return { kind: 'line', points: [a, b], closed: false };
  }
  return { kind: best.kind, points: best.points, closed };
}
