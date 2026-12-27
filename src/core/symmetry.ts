// The fold: how a sheet with n-fold mirror symmetry stacks into one wedge, and
// where every layer is at any moment of unfolding.
//
// Paper space: the sheet's center O is the origin, its circumradius is 1, a
// corner lies on the +x axis. z is height above the table, in the same units.
// The sheet is cut by 2n rays from O into 2n wedges; wedge k spans the angles
// [k·ω, (k+1)·ω] with ω = π/n. Wedge 0 is the one that is drawn and cut.
//
// Folding is a list of accordion folds. Accordion j divides the current stack
// (a sector of angle Φ) into m equal sectors and pleats them onto sector 0,
// each sector turning about the ray it shares with the one before: valley,
// mountain, valley... A fold in half is the accordion with m = 2.
//
// Every layer moves rigidly (rotations only, never a mirror image), so both
// faces of the paper are lit correctly and no layer passes through another.

import type { Vec2 } from './geom/types.ts';

export type { Vec2 };

/** A 4×4 matrix in column-major order, as three.js and WebGL store it. */
export type Mat4 = Float64Array;

export type SymmetryOrder = 3 | 4 | 5 | 6 | 8 | 12;

/** The orders the app offers. Order 3 folds, but reads as a triangle rather than a snowflake. */
export const OFFERED_ORDERS: readonly SymmetryOrder[] = [4, 5, 6, 8, 12];

export interface FoldPlan {
  /** Mirror lines through the center: the snowflake has n arms. */
  readonly n: SymmetryOrder;
  /** Wedge angle in radians, π / n. */
  readonly omega: number;
  /** Number of layers in the folded stack, 2n. */
  readonly layers: number;
  /** Sectors per accordion fold, first fold first. Their product is 2n. */
  readonly accordions: readonly number[];
  /** The cut wedge, counter-clockwise from the center: [O, A-end, ..., B-end]. */
  readonly wedge: readonly Vec2[];
  /** For each wedge k and each fold j, the sector the wedge is in when fold j is made. */
  readonly sectors: readonly (readonly number[])[];
  /** For each wedge k, its layer in the folded stack: 0 is the bottom. */
  readonly height: readonly number[];
  /** For each wedge k, true when it lies face down in the folded stack. */
  readonly flipped: readonly boolean[];
}

const ACCORDIONS: Record<SymmetryOrder, readonly number[]> = {
  3: [2, 3],
  4: [2, 2, 2],
  5: [2, 5],
  6: [2, 3, 2],
  8: [2, 2, 2, 2],
  12: [2, 3, 2, 2],
};

/** Sides of the sheet for each order. Order 3 uses a hexagon so the arms are not slivers. */
const SHEET_SIDES: Record<SymmetryOrder, number> = { 3: 6, 4: 4, 5: 5, 6: 6, 8: 8, 12: 12 };

// ---------------------------------------------------------------- matrices

export function mat4Identity(): Mat4 {
  const m = new Float64Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** a · b: apply b first, then a. */
export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let i = 0; i < 4; i++) s += a[i * 4 + r]! * b[c * 4 + i]!;
      out[c * 4 + r] = s;
    }
  }
  return out;
}

export function mat4Translate(x: number, y: number, z: number): Mat4 {
  const m = mat4Identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

/** The inverse of a rigid motion (rotation and translation only). */
export function mat4InvertRigid(m: Mat4): Mat4 {
  const out = mat4Identity();
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[c * 4 + r] = m[r * 4 + c]!;
  for (let r = 0; r < 3; r++) {
    out[12 + r] = -(out[r]! * m[12]! + out[4 + r]! * m[13]! + out[8 + r]! * m[14]!);
  }
  return out;
}

export function mat4Apply(m: Mat4, p: readonly [number, number, number]): [number, number, number] {
  return [
    m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
    m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
    m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
  ];
}

/**
 * Rotation by `angle` (right-handed) about the horizontal line through
 * (0, 0, z) with direction (cos β, sin β, 0).
 */
export function hingeMatrix(beta: number, z: number, angle: number): Mat4 {
  const ux = Math.cos(beta);
  const uy = Math.sin(beta);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  const m = mat4Identity();
  // Rodrigues' rotation about the unit axis (ux, uy, 0).
  m[0] = c + ux * ux * t;
  m[1] = ux * uy * t;
  m[2] = -uy * s;
  m[4] = ux * uy * t;
  m[5] = c + uy * uy * t;
  m[6] = ux * s;
  m[8] = uy * s;
  m[9] = -ux * s;
  m[10] = c;
  // Rotate about the point (0, 0, z): p' = R(p − a) + a, so the translation is a − R·a.
  m[12] = -(m[8]! * z);
  m[13] = -(m[9]! * z);
  m[14] = z - m[10]! * z;
  return m;
}

// ---------------------------------------------------------------- the plan

/** The folded wedge's outline for an order: all a view needs to fit the paper on a screen. */
export function wedgeOutline(n: SymmetryOrder): Vec2[] {
  const omega = Math.PI / n;
  if (SHEET_SIDES[n] === n) {
    // The rim runs from a corner to the midpoint of a side: a right angle at the B end.
    const r = Math.cos(omega);
    return [
      [0, 0],
      [1, 0],
      [r * Math.cos(omega), r * Math.sin(omega)],
    ];
  }
  // A sheet with 2n sides: the rim is one whole side.
  return [
    [0, 0],
    [1, 0],
    [Math.cos(omega), Math.sin(omega)],
  ];
}

/** Hinges of accordion j, as [β, z in layers, sign]; multiply z by the paper thickness. */
function hingesOf(
  accordions: readonly number[],
  j: number,
): { beta: number; zLayers: number; sign: number }[] {
  let phi = 2 * Math.PI;
  let before = 1;
  for (let i = 0; i < j; i++) {
    phi /= accordions[i]!;
    before *= accordions[i]!;
  }
  const m = accordions[j]!;
  const out: { beta: number; zLayers: number; sign: number }[] = [];
  for (let i = 1; i < m; i++) {
    const valley = i % 2 === 1;
    out.push({
      beta: (i * phi) / m,
      // A valley turns about a line half a layer above the stack it lands on;
      // a mountain about a line half a layer below it.
      zLayers: valley ? before - 0.5 : -0.5,
      sign: valley ? 1 : -1,
    });
  }
  return out;
}

/**
 * The pose of one wedge of the flat sheet when fold j is turned by thetas[j]
 * (0 flat, π folded). `sectors` is that wedge's row of FoldPlan.sectors.
 */
function poseOf(
  accordions: readonly number[],
  sectors: readonly number[],
  thetas: readonly number[],
  thickness: number,
): Mat4 {
  let pose = mat4Identity();
  for (let j = 0; j < accordions.length; j++) {
    const hinges = hingesOf(accordions, j);
    const sector = sectors[j]!;
    let level = mat4Identity();
    // Sector i hangs off sector i−1: its own hinge acts first, hinge 1 last.
    for (let i = 1; i <= sector; i++) {
      const h = hinges[i - 1]!;
      level = mat4Multiply(level, hingeMatrix(h.beta, h.zLayers * thickness, h.sign * thetas[j]!));
    }
    pose = mat4Multiply(level, pose);
  }
  return pose;
}

export function foldPlan(n: SymmetryOrder): FoldPlan {
  const accordions = ACCORDIONS[n];
  const omega = Math.PI / n;
  const layers = 2 * n;
  const sectors: number[][] = [];
  const height: number[] = [];
  const flipped: boolean[] = [];
  const allFolded = accordions.map(() => Math.PI);
  for (let k = 0; k < layers; k++) {
    // Find the wedge's sector at each fold by following its center line through
    // the folds made so far. Thickness 1 makes the final z the layer index.
    const mid = (k + 0.5) * omega;
    const probe: [number, number, number] = [0.5 * Math.cos(mid), 0.5 * Math.sin(mid), 0];
    const row: number[] = [];
    let phi = 2 * Math.PI;
    for (let j = 0; j < accordions.length; j++) {
      const partial = allFolded.map((t, i) => (i < j ? t : 0));
      const at = mat4Apply(
        poseOf(accordions, row.concat(accordions.slice(j).map(() => 0)), partial, 1),
        probe,
      );
      let angle = Math.atan2(at[1], at[0]);
      if (angle < 0) angle += 2 * Math.PI;
      const m = accordions[j]!;
      row.push(Math.min(m - 1, Math.floor(angle / (phi / m))));
      phi /= m;
    }
    sectors.push(row);
    const pose = poseOf(accordions, row, allFolded, 1);
    height.push(Math.round(mat4Apply(pose, probe)[2]));
    flipped.push(pose[10]! < 0);
  }
  return { n, omega, layers, accordions, wedge: wedgeOutline(n), sectors, height, flipped };
}

/**
 * The matrix that places wedge 0's geometry (drawn at z = 0) as layer k.
 * thetas[j] is how far fold j is closed: π folded, 0 open. With every fold
 * at π the layers are stacked on wedge 0; with every fold at 0 they tile the sheet.
 */
export function layerMatrix(
  plan: FoldPlan,
  k: number,
  thetas: readonly number[],
  thickness: number,
): Mat4 {
  return layerMatrixInto(new Float64Array(16), plan, k, thetas, thickness);
}

/** What `layerMatrixInto` needs of a plan that never changes with the fold angles. */
interface LayerParts {
  /** Hinges of each accordion. */
  hinges: { beta: number; zLayers: number; sign: number }[][];
  /** Per thickness, each layer's folded pose undone and lifted to its height in the stack. */
  rest: Map<number, Mat4[]>;
}

const layerParts = new WeakMap<FoldPlan, LayerParts>();
const poseScratch = new Float64Array(16);
const levelScratch = new Float64Array(16);
const hingeScratch = new Float64Array(16);
const productScratch = new Float64Array(16);

/** a · b written into `out`, which may be a or b. */
function multiplyInto(out: Mat4, a: Mat4, b: Mat4): Mat4 {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let i = 0; i < 4; i++) s += a[i * 4 + r]! * b[c * 4 + i]!;
      productScratch[c * 4 + r] = s;
    }
  }
  out.set(productScratch);
  return out;
}

function identityInto(out: Mat4): Mat4 {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

/** `hingeMatrix` written into `out`. */
function hingeInto(out: Mat4, beta: number, z: number, angle: number): Mat4 {
  const ux = Math.cos(beta);
  const uy = Math.sin(beta);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  identityInto(out);
  out[0] = c + ux * ux * t;
  out[1] = ux * uy * t;
  out[2] = -uy * s;
  out[4] = ux * uy * t;
  out[5] = c + uy * uy * t;
  out[6] = ux * s;
  out[8] = uy * s;
  out[9] = -ux * s;
  out[10] = c;
  out[12] = -(out[8]! * z);
  out[13] = -(out[9]! * z);
  out[14] = z - out[10]! * z;
  return out;
}

function partsOf(plan: FoldPlan): LayerParts {
  let parts = layerParts.get(plan);
  if (!parts) {
    parts = {
      hinges: plan.accordions.map((_, j) => hingesOf(plan.accordions, j)),
      rest: new Map(),
    };
    layerParts.set(plan, parts);
  }
  return parts;
}

/**
 * `layerMatrix` written into `out`, allocating nothing once the plan and the thickness have
 * been seen: for the render loop.
 */
export function layerMatrixInto(
  out: Mat4,
  plan: FoldPlan,
  k: number,
  thetas: readonly number[],
  thickness: number,
): Mat4 {
  const parts = partsOf(plan);
  let rest = parts.rest.get(thickness);
  if (!rest) {
    const folded = plan.accordions.map(() => Math.PI);
    rest = plan.sectors.map((row, i) =>
      mat4Multiply(
        mat4InvertRigid(poseOf(plan.accordions, row, folded, thickness)),
        mat4Translate(0, 0, plan.height[i]! * thickness),
      ),
    );
    parts.rest.set(thickness, rest);
  }
  // The pose now, as `poseOf` builds it, in place.
  const row = plan.sectors[k]!;
  const pose = identityInto(poseScratch);
  for (let j = 0; j < plan.accordions.length; j++) {
    const hinges = parts.hinges[j]!;
    const level = identityInto(levelScratch);
    for (let i = 1; i <= row[j]!; i++) {
      const h = hinges[i - 1]!;
      multiplyInto(
        level,
        level,
        hingeInto(hingeScratch, h.beta, h.zLayers * thickness, h.sign * thetas[j]!),
      );
    }
    multiplyInto(pose, level, pose);
  }
  return multiplyInto(out, pose, rest[k]!);
}

/**
 * The flat sheet's 2D symmetries: element k maps wedge 0 onto wedge k.
 * Returned as [a, b, c, d] with (x, y) → (a·x + c·y, b·x + d·y).
 */
export function flatSymmetry(plan: FoldPlan, k: number): readonly [number, number, number, number] {
  const odd = k % 2 === 1;
  const turn = (odd ? k + 1 : k) * plan.omega;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  // Odd wedges are mirror images: reflect in the x axis, then turn.
  return odd ? [c, s, s, -c] : [c, s, -s, c];
}

/**
 * Fold angles for an unfold progress p in [0, 1]: the last fold opens first.
 * `shares` gives each opening its share of the time, in opening order.
 */
export function unfoldAngles(
  plan: FoldPlan,
  p: number,
  shares: readonly number[],
  ease: (t: number) => number,
): number[] {
  const count = plan.accordions.length;
  const total = shares.slice(0, count).reduce((a, b) => a + b, 0);
  const thetas: number[] = Array.from({ length: count }, () => Math.PI);
  let start = 0;
  for (let step = 0; step < count; step++) {
    const span = shares[step]! / total;
    const local = Math.min(1, Math.max(0, (p - start) / span));
    thetas[count - 1 - step] = Math.PI * (1 - ease(local));
    start += span;
  }
  return thetas;
}
