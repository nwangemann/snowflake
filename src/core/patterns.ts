// Patterns: small holes repeated on a lattice, laid down through round or
// square patches. The lattice belongs to the paper, not to the patch, so
// patches that overlap or touch line up with each other.
//
// Guard rails are part of the generator: a hole is made only if it lies wholly
// inside a patch and wholly inside the paper with a bridge of paper to spare,
// and neighbours always leave a bridge between them. A pattern cannot cut the
// paper in two.

import { EndType, JoinType, inflatePaths } from 'clipper2-ts';
import {
  GRID,
  containsPoint,
  insetRegion,
  outlineRegion,
  toRegion,
  toRings,
  type Region,
} from './paper.ts';
import type { Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

/**
 * Every motif, in a fixed order. A share link stores a motif as its index here,
 * so this list is a file format: append only, never reorder or remove.
 */
export const MOTIFS = [
  'dots',
  'honeycomb',
  'dashes',
  'chevrons',
  'diamonds',
  'stars',
  'spirals',
  'ripples',
] as const;
export type Motif = (typeof MOTIFS)[number];

export interface Patch {
  shape: 'circle' | 'square';
  x: number;
  y: number;
  /** Radius, or half the side. */
  size: number;
}

export interface PatternSpec {
  motif: Motif;
  /** 0 sparse to 1 dense. */
  density: number;
  /** Lattice rotation in radians. */
  angle: number;
  patches: Patch[];
}

export const PATTERN = {
  /** Distance between neighbouring holes at density 0 and 1. */
  spacingSparse: 0.085,
  spacingDense: 0.036,
  /** Paper always left between two holes, and between a hole and any edge. */
  bridge: 0.01,
  /** A hole's half-width as a share of the spacing, before the bridge is enforced. */
  fill: 0.36,
  defaultDensity: 0.5,
  defaultPatch: 0.11,
  minPatch: 0.04,
  maxPatch: 0.4,
  /**
   * Half the side of the square patch that counts as a whole wedge when a pattern's work is
   * weighed (`patternPlaces`). Part of the link format, and so not `maxPatch`, though it began
   * equal to it: raised, it makes links already sent heavier and could refuse them. It may only
   * be lowered.
   */
  wholePatch: 0.4,
} as const;

const TAU = Math.PI * 2;

/** Motifs with fine detail are drawn larger, so they still read at the densest setting. */
const MOTIF_SCALE: Record<Motif, number> = {
  dots: 1,
  honeycomb: 1,
  dashes: 1,
  chevrons: 1.2,
  diamonds: 1,
  stars: 1.2,
  spirals: 1.75,
  ripples: 1.25,
};

/** True when a hole at `p` that reaches `margin` lies inside the patch. Frozen (ADR 0009). */
function inPatch(patch: Patch, p: Vec2, margin: number): boolean {
  const dx = p[0] - patch.x;
  const dy = p[1] - patch.y;
  if (patch.shape === 'circle') return hypot(dx, dy) <= patch.size - margin;
  return Math.abs(dx) <= patch.size - margin && Math.abs(dy) <= patch.size - margin;
}

/** One hole centred on the origin, radius r, as closed rings or an open path to thicken. */
function motifShape(motif: Motif, r: number): { rings?: Vec2[][]; path?: Vec2[]; width?: number } {
  switch (motif) {
    case 'dots':
    case 'honeycomb':
      return {
        rings: [
          Array.from({ length: 14 }, (_, i): Vec2 => [
            r * Math.cos((i / 14) * TAU),
            r * Math.sin((i / 14) * TAU),
          ]),
        ],
      };
    case 'diamonds':
      return {
        rings: [
          [
            [0, r],
            [-0.62 * r, 0],
            [0, -r],
            [0.62 * r, 0],
          ],
        ],
      };
    case 'stars':
      return {
        rings: [
          Array.from({ length: 10 }, (_, i): Vec2 => {
            const k = i % 2 === 0 ? r : 0.42 * r;
            return [k * Math.sin((i / 10) * TAU), k * Math.cos((i / 10) * TAU)];
          }),
        ],
      };
    case 'dashes':
      return {
        path: [
          [-r, 0],
          [r, 0],
        ],
        width: 0.42 * r,
      };
    case 'chevrons':
      return {
        path: [
          [-r, -0.45 * r],
          [0, 0.45 * r],
          [r, -0.45 * r],
        ],
        width: 0.36 * r,
      };
    case 'spirals':
      return {
        path: Array.from({ length: 26 }, (_, i): Vec2 => {
          const t = (i / 25) * 1.6 * TAU;
          const k = r * (0.16 + (0.84 * i) / 25);
          return [k * Math.cos(t), k * Math.sin(t)];
        }),
        width: 0.2 * r,
      };
    case 'ripples':
      return {
        path: Array.from({ length: 12 }, (_, i): Vec2 => {
          const t = Math.PI * 0.15 + (i / 11) * Math.PI * 0.7;
          return [1.25 * r * Math.cos(t), 1.25 * r * Math.sin(t) - 0.85 * r];
        }),
        width: 0.34 * r,
      };
  }
}

/** From one row of the lattice to the next, for holes `spacing` apart along a row. */
function rowGapOf(motif: Motif, spacing: number): number {
  return motif === 'honeycomb'
    ? spacing * (Math.sqrt(3) / 2)
    : motif === 'dashes' || motif === 'ripples'
      ? spacing * 0.62
      : spacing;
}

/** Lattice points covering a disc of `reach` round `centre`, in the lattice's own rotated frame. */
function lattice(
  motif: Motif,
  spacing: number,
  angle: number,
  centre: Vec2,
  reach: number,
): Vec2[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // The patch centre in lattice coordinates.
  const u0 = centre[0] * c + centre[1] * s;
  const v0 = -centre[0] * s + centre[1] * c;
  const staggered =
    motif === 'honeycomb' || motif === 'dashes' || motif === 'chevrons' || motif === 'ripples';
  const rowGap = rowGapOf(motif, spacing);
  const out: Vec2[] = [];
  const row0 = Math.floor((v0 - reach) / rowGap);
  const row1 = Math.ceil((v0 + reach) / rowGap);
  for (let row = row0; row <= row1; row++) {
    const shift = staggered && ((row % 2) + 2) % 2 === 1 ? spacing / 2 : 0;
    const col0 = Math.floor((u0 - reach - shift) / spacing);
    const col1 = Math.ceil((u0 + reach - shift) / spacing);
    for (let col = col0; col <= col1; col++) {
      const u = col * spacing + shift;
      const v = row * rowGap;
      out.push([u * c - v * s, u * s + v * c]);
    }
  }
  return out;
}

/** The spacing and hole radius for a density. */
export function patternMetrics(motif: Motif, density: number): { spacing: number; radius: number } {
  const d = Math.min(1, Math.max(0, density));
  const spacing =
    (PATTERN.spacingSparse + (PATTERN.spacingDense - PATTERN.spacingSparse) * d) *
    MOTIF_SCALE[motif];
  const tight =
    motif === 'dashes' || motif === 'ripples' ? 0.62 : motif === 'honeycomb' ? Math.sqrt(3) / 2 : 1;
  // Never so large that two neighbours come closer than the bridge.
  const radius = Math.min(
    PATTERN.fill * spacing,
    (spacing * Math.min(1, tight / 0.62) - PATTERN.bridge) / 2,
  );
  return { spacing, radius };
}

/**
 * How many places of its lattice a pattern's patches cover, each patch counted whole and by
 * itself: what the pattern's work grows with. `whole` is the count for one square patch of
 * `PATTERN.wholePatch`, about as many as a whole wedge holds: more places than that make few more
 * holes, though each is still tried. Sums, products and quotients only, so every engine counts alike.
 */
export function patternPlaces(spec: PatternSpec): { places: number; whole: number } {
  const { spacing } = patternMetrics(spec.motif, spec.density);
  const cell = spacing * rowGapOf(spec.motif, spacing);
  let area = 0;
  for (const patch of spec.patches)
    area += (patch.shape === 'circle' ? Math.PI : 4) * patch.size * patch.size;
  return { places: area / cell, whole: (4 * PATTERN.wholePatch * PATTERN.wholePatch) / cell };
}

/** Every hole the pattern makes in this paper, as one region to remove. Empty if nothing fits. */
export function patternRegion(paper: Region, spec: PatternSpec): Region {
  const { spacing, radius } = patternMetrics(spec.motif, spec.density);
  const shape = motifShape(spec.motif, radius);
  const c = Math.cos(spec.angle);
  const s = Math.sin(spec.angle);
  const turned = (pts: Vec2[], at: Vec2): Vec2[] =>
    pts.map(([x, y]): Vec2 => [at[0] + x * c - y * s, at[1] + x * s + y * c]);
  const safe = insetRegion(paper, PATTERN.bridge);
  const seen = new Set<string>();
  const holes: Region = [];
  // A hole's reach from its centre, for the whole-inside-the-patch test. Frozen with engine 1, as is
  // the round tolerance below.
  const extent = spec.motif === 'ripples' ? radius * 1.5 : radius * 1.05;
  for (const patch of spec.patches) {
    for (const at of lattice(
      spec.motif,
      spacing,
      spec.angle,
      [patch.x, patch.y],
      patch.size * Math.SQRT2 + spacing,
    )) {
      const key = `${Math.round(at[0] * 1e5)},${Math.round(at[1] * 1e5)}`;
      if (seen.has(key) || !inPatch(patch, at, extent)) continue;
      let made: Region;
      if (shape.rings) {
        made = outlineRegion(shape.rings.map((r) => turned(r, at)));
      } else {
        const [open] = toRegion([turned(shape.path!, at)]);
        made = inflatePaths(
          [open!],
          (shape.width! / 2) * GRID,
          JoinType.Round,
          EndType.Round,
          2,
          0.0004 * GRID,
        );
      }
      // Whole holes only: every vertex must be on paper, a bridge away from any edge.
      const fits = made.every((ring) => toRings([ring])[0]!.every((p) => containsPoint(safe, p)));
      if (!fits) continue;
      seen.add(key);
      holes.push(...made);
    }
  }
  return holes;
}
