// The geometry of a pending stamp's handles (S6.3): where the eight box handles and the rotate
// handle sit, what a drag of each one does, and the soft snaps. Pure arithmetic in paper units, so
// it is unit-tested apart from the DOM. Every result is clamped by the caller (`clampPlacement`).

import type { StampPlacement } from '../../core/stamps.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { STAMPS } from './constants.ts';

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';

export const HANDLE_IDS: readonly HandleId[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
  'rotate',
];

/** Each box handle's side on the stamp's own width and height axes (-1, 0 or 1). */
const SIDES: Record<Exclude<HandleId, 'rotate'>, readonly [number, number]> = {
  nw: [-1, 1],
  n: [0, 1],
  ne: [1, 1],
  e: [1, 0],
  se: [1, -1],
  s: [0, -1],
  sw: [-1, -1],
  w: [-1, 0],
};

const TINY = 1e-6;

/** The stamp's width axis and height axis (the "up" of the stamp) in paper coordinates. */
export const axesOf = (rotation: number): { u: Vec2; v: Vec2 } => {
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return { u: [c, s], v: [-s, c] };
};

/** Where a handle sits, in paper units; `stalk` is the rotate handle's reach beyond the top. */
export function handlePoint(p: StampPlacement, id: HandleId, stalk: number): Vec2 {
  const { u, v } = axesOf(p.rotation);
  const hw = (p.size * p.stretch) / 2;
  const hh = p.size / 2;
  const [a, b] = id === 'rotate' ? [0, 1] : SIDES[id];
  const up = id === 'rotate' ? hh + stalk : b * hh;
  const side = a * hw;
  return [p.x + u[0] * side + v[0] * up, p.y + u[1] * side + v[1] * up];
}

const local = (start: StampPlacement, at: Vec2): Vec2 => {
  const { u, v } = axesOf(start.rotation);
  const dx = at[0] - start.x;
  const dy = at[1] - start.y;
  return [dx * u[0] + dy * u[1], dx * v[0] + dy * v[1]];
};

const wrap = (a: number): number => {
  const t = Math.PI * 2;
  return a - t * Math.round(a / t);
};

/**
 * What dragging a box handle does, from the stamp as it was at the press (`start`), the pointer's
 * paper position at the press (`from`) and now (`to`). A corner resizes about the centre; a
 * left or right side changes the stretch; a top or bottom side changes the size and keeps the width.
 * The distance the pointer was from the handle's own point is kept, so the handle does not jump.
 */
export function dragBox(
  start: StampPlacement,
  id: Exclude<HandleId, 'rotate'>,
  from: Vec2,
  to: Vec2,
): StampPlacement {
  const [a, b] = SIDES[id];
  if (a !== 0 && b !== 0) {
    const r0 = Math.hypot(from[0] - start.x, from[1] - start.y);
    const r1 = Math.hypot(to[0] - start.x, to[1] - start.y);
    return { ...start, size: start.size * (r1 / Math.max(r0, TINY)) };
  }
  const q0 = local(start, from);
  const q1 = local(start, to);
  if (a !== 0) {
    const half = (start.size * start.stretch) / 2 + a * (q1[0] - q0[0]);
    return { ...start, stretch: (2 * Math.max(half, TINY)) / start.size };
  }
  const half = start.size / 2 + b * (q1[1] - q0[1]);
  const size = 2 * Math.max(half, TINY);
  return { ...start, size, stretch: (start.size * start.stretch) / size };
}

/** The rotation after dragging the rotate handle from `from` to `to` about the stamp's centre. */
export function dragRotate(start: StampPlacement, from: Vec2, to: Vec2): number {
  const a0 = Math.atan2(from[1] - start.y, from[0] - start.x);
  const a1 = Math.atan2(to[1] - start.y, to[0] - start.x);
  return start.rotation + wrap(a1 - a0);
}

export interface Snapped<T> {
  value: T;
  /** True while the value is held by a snap. */
  held: boolean;
}

/**
 * Rotation snapped to multiples of 15° within 4°. Once snapped it holds until the pointer is
 * 6 px further out than the 4° zone (`radiusPx` is the pointer's distance from the centre).
 */
export function snapRotation(raw: number, wasHeld: boolean, radiusPx: number): Snapped<number> {
  const { rotateStepDeg, rotateWithinDeg, releasePx } = STAMPS.snap;
  const step = (rotateStepDeg * Math.PI) / 180;
  const near = Math.round(raw / step) * step;
  const off = Math.abs(raw - near);
  const within = (rotateWithinDeg * Math.PI) / 180;
  const limit = wasHeld ? within + releasePx / Math.max(radiusPx, 1) : within;
  return off <= limit ? { value: near, held: true } : { value: raw, held: false };
}

/** The lines through the centre a stamp's centre snaps to: edge A, the bisector, edge B. */
export const snapLines = (omega: number): readonly number[] => [0, omega / 2, omega];

/**
 * The centre snapped onto edge A, the bisector or edge B when within 8 px of one (`unit` is paper
 * units per pixel). The snap holds until the raw centre is 6 px further away. `line` is the
 * index into `snapLines`, or null.
 */
export function snapCentre(
  raw: Vec2,
  held: number | null,
  omega: number,
  unit: number,
): { centre: Vec2; line: number | null } {
  const { linePx, releasePx } = STAMPS.snap;
  let best: { line: number; d: number } | null = null;
  snapLines(omega).forEach((angle, line) => {
    const d = (-Math.sin(angle) * raw[0] + Math.cos(angle) * raw[1]) / unit;
    const limit = line === held ? linePx + releasePx : linePx;
    if (Math.abs(d) <= limit && (best === null || Math.abs(d) < Math.abs(best.d)))
      best = { line, d };
  });
  if (best === null) return { centre: raw, line: null };
  const found: { line: number; d: number } = best;
  const angle = snapLines(omega)[found.line]!;
  return {
    centre: [raw[0] + Math.sin(angle) * found.d * unit, raw[1] - Math.cos(angle) * found.d * unit],
    line: found.line,
  };
}

/** The hit size of each handle: up to 44 px, less where handles sit closer together than that. */
export function hitSizes(screen: readonly Vec2[]): number[] {
  const { hit, minHit } = STAMPS.handle;
  return screen.map((p, i) => {
    let nearest = Infinity;
    screen.forEach((q, j) => {
      if (j !== i) nearest = Math.min(nearest, Math.hypot(p[0] - q[0], p[1] - q[1]));
    });
    return Math.min(hit, Math.max(minHit, nearest));
  });
}
