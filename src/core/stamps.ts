// Stamps: outline shapes that cut their own silhouette. Each is drawn once,
// as rings inside the unit square centered on the origin (largest extent 1),
// y up, and placed with a transform.

import type { Vec2 } from './symmetry.ts';

/**
 * Every stamp, in a fixed order. A share link stores a stamp as its index here,
 * so this list is a file format: append only, never reorder or remove.
 */
export const STAMP_IDS = [
  'circle',
  'diamond',
  'triangle',
  'hexagon',
  'star5',
  'star6',
  'heart',
  'drop',
  'moon',
  'leaf',
  'tree',
  'chevron',
] as const;
export type StampId = (typeof STAMP_IDS)[number];

export interface StampPlacement {
  stamp: StampId;
  /** Center, in paper units. */
  x: number;
  y: number;
  /** Height of the shape's unit square, in paper units. */
  size: number;
  /** Width over height: 1 is the shape as drawn. */
  stretch: number;
  /** Radians, counter-clockwise. */
  rotation: number;
}

export const STAMP_LIMITS = {
  minSize: 0.03,
  maxSize: 0.6,
  minStretch: 0.35,
  maxStretch: 2.8,
  defaultSize: 0.14,
} as const;

const TAU = Math.PI * 2;
const ring = (count: number, f: (t: number) => Vec2): Vec2[] =>
  Array.from({ length: count }, (_, i) => f((i / count) * TAU));
const regular = (sides: number, radius: number, phase: number): Vec2[] =>
  ring(sides, (t) => [radius * Math.cos(t + phase), radius * Math.sin(t + phase)]);
const star = (points: number, outer: number, inner: number): Vec2[] =>
  ring(points * 2, (t) => {
    const r = Math.round((t / TAU) * points * 2) % 2 === 0 ? outer : inner;
    return [r * Math.sin(t), r * Math.cos(t)];
  });

/** Scale and center a ring so its bounding box fits the unit square exactly. */
function fitUnit(points: Vec2[]): Vec2[] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const k = 1 / Math.max(maxX - minX, maxY - minY);
  return points.map(([x, y]): Vec2 => [(x - (minX + maxX) / 2) * k, (y - (minY + maxY) / 2) * k]);
}

function moon(): Vec2[] {
  // The part of a disc outside a second disc: two arcs meeting at two horns.
  const r1 = 0.5;
  const r2 = 0.43;
  const d = 0.24;
  const x = (d * d + r1 * r1 - r2 * r2) / (2 * d);
  const a1 = Math.acos(x / r1);
  const a2 = Math.acos((x - d) / r2);
  const out: Vec2[] = [];
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const t = a1 + ((TAU - 2 * a1) * i) / steps;
    out.push([r1 * Math.cos(t), r1 * Math.sin(t)]);
  }
  for (let i = 1; i < steps; i++) {
    const t = -a2 - ((TAU - 2 * a2) * i) / steps;
    out.push([d + r2 * Math.cos(t), r2 * Math.sin(t)]);
  }
  return out;
}

function leaf(): Vec2[] {
  // Two equal arcs between two tips.
  const half = 0.5;
  const bulge = 0.2;
  const radius = (half * half + bulge * bulge) / (2 * bulge);
  const sweep = Math.asin(half / radius);
  const out: Vec2[] = [];
  const steps = 20;
  for (let i = 0; i < steps; i++) {
    const t = -sweep + (2 * sweep * i) / steps;
    out.push([bulge - radius + radius * Math.cos(t), radius * Math.sin(t)]);
  }
  for (let i = 0; i < steps; i++) {
    const t = sweep - (2 * sweep * i) / steps;
    out.push([radius - bulge - radius * Math.cos(t), radius * Math.sin(t)]);
  }
  return out;
}

const SHAPES: Record<StampId, () => Vec2[]> = {
  circle: () => regular(48, 0.5, 0),
  diamond: () => [
    [0, 0.5],
    [-0.32, 0],
    [0, -0.5],
    [0.32, 0],
  ],
  triangle: () => regular(3, 0.5, Math.PI / 2),
  hexagon: () => regular(6, 0.5, 0),
  star5: () => star(5, 0.5, 0.2),
  star6: () => star(6, 0.5, 0.27),
  heart: () =>
    ring(64, (t) => [
      16 * Math.sin(t) ** 3,
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
    ]),
  drop: () =>
    // A point at the top swelling to a round base.
    ring(56, (t) => [
      0.5 * Math.sin(t) * Math.sin(t / 2) ** 2 * 1.3,
      Math.cos(t) * 0.5 * (1 + 0.15 * Math.cos(t)),
    ]),
  moon,
  leaf,
  tree: () => [
    [0, 0.5],
    [-0.17, 0.22],
    [-0.09, 0.22],
    [-0.27, -0.06],
    [-0.14, -0.06],
    [-0.36, -0.36],
    [-0.07, -0.36],
    [-0.07, -0.5],
    [0.07, -0.5],
    [0.07, -0.36],
    [0.36, -0.36],
    [0.14, -0.06],
    [0.27, -0.06],
    [0.09, 0.22],
    [0.17, 0.22],
  ],
  chevron: () => [
    [0, 0.3],
    [-0.5, -0.12],
    [-0.5, -0.4],
    [0, 0.02],
    [0.5, -0.4],
    [0.5, -0.12],
  ],
};

const cache = new Map<StampId, Vec2[]>();

/** The stamp's outline in its unit square, counter-clockwise or clockwise as drawn. */
export function stampOutline(id: StampId): Vec2[] {
  let shape = cache.get(id);
  if (!shape) {
    shape = fitUnit(SHAPES[id]());
    cache.set(id, shape);
  }
  return shape;
}

/** The outline placed on the paper. */
export function placeStamp(p: StampPlacement): Vec2[] {
  const c = Math.cos(p.rotation);
  const s = Math.sin(p.rotation);
  return stampOutline(p.stamp).map(([x, y]): Vec2 => {
    const sx = x * p.size * p.stretch;
    const sy = y * p.size;
    return [p.x + sx * c - sy * s, p.y + sx * s + sy * c];
  });
}
