// Surprise's palette: the two stamps and the one motif a sheet keeps to, and what those shapes
// measure (a stamp's reach and area, the step of a row, the densest lattice a motif can be cut
// at). Each measure is taken once and kept.

import { bridgeWithin } from '../calm.ts';
import { DECOR_PLACES, DECOR_STYLES } from '../decor.ts';
import type { CutSource } from '../document.ts';
import { QUANT } from '../document.ts';
import { hypot } from '../geom/vec.ts';
import { fnv1a } from '../naming.ts';
import { outlineRegion, toRings } from '../paper.ts';
import { MOTIFS, patternMetrics, patternRegion, type Motif } from '../patterns.ts';
import { stampOutline, STAMP_IDS, type StampId } from '../stamps.ts';
import { SURPRISE, type Random } from './table.ts';

/** The stamps and the motif a sheet keeps to. */
export interface Palette {
  readonly stamps: readonly StampId[];
  readonly motif: Motif;
}

const reaches = new Map<StampId, number>();
const areas = new Map<StampId, number>();

/** The farthest point of a stamp's unit outline from its centre. */
export function unitReach(id: StampId): number {
  let far = reaches.get(id);
  if (far !== undefined) return far;
  far = 0;
  for (const p of stampOutline(id)) far = Math.max(far, hypot(p[0], p[1]));
  reaches.set(id, far);
  return far;
}

/** The area of a stamp's unit outline. */
export function unitArea(id: StampId): number {
  let area = areas.get(id);
  if (area !== undefined) return area;
  const ring = stampOutline(id);
  area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    area += (ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1]) / 2;
  area = Math.abs(area);
  areas.set(id, area);
  return area;
}

/** From one stamp of a row to the next: their reach twice over, and the paper left between. */
export const rowStep = (stamp: StampId, size: number): number =>
  size * unitReach(stamp) * 2 + SURPRISE.guards.bridge * SURPRISE.row.gap;

const densest = new Map<Motif, number | null>();

/**
 * The densest setting at which a motif's holes still leave the narrowest bridge between them, or
 * null when even its sparsest lattice does not. Measured once a motif: the gap between the holes
 * of a sparse probe patch, which grows in step with the spacing.
 */
export function densestWith(motif: Motif): number | null {
  const known = densest.get(motif);
  if (known !== undefined) return known;
  const { bridge } = SURPRISE.guards;
  const sparse = patternMetrics(motif, 0).spacing;
  const dense = patternMetrics(motif, 1).spacing;
  const size = sparse * SURPRISE.probe;
  const far = size * 2;
  const ground = outlineRegion([
    [
      [-far, -far],
      [far, -far],
      [far, far],
      [-far, far],
    ],
  ]);
  const holes = patternRegion(ground, {
    motif,
    density: 0,
    angle: 0,
    patches: [{ shape: 'circle', x: 0, y: 0, size }],
  });
  const gap = bridgeWithin(toRings(holes), sparse);
  let most: number | null = null;
  if (gap >= bridge && Number.isFinite(gap)) {
    // The spacing at which the gap is the bridge, as a density, rounded down to a stored step.
    const needed = (sparse * bridge) / gap;
    const density = Math.min(1, (sparse - needed) / (sparse - dense));
    most = Math.floor(density * QUANT.ratio) / QUANT.ratio;
  }
  densest.set(motif, most);
  return most;
}

/** The motifs Surprise can cut: those whose holes can leave the bridge between them. */
export const usableMotifs = (): Motif[] => MOTIFS.filter((motif) => densestWith(motif) !== null);

/** A small seeded random source (mulberry32): the same numbers for the same seed. */
function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A seed from a stored cut: a hash of the whole steps its numbers stand for. A decoration is
 * hashed by its style and place, as their numbers in the lists, and its amount and depth.
 */
function seedOf(source: CutSource): number {
  const numbers: number[] =
    source.tool === 'stamp'
      ? [source.placement.x, source.placement.y, source.placement.size, source.placement.rotation]
      : source.tool === 'scissors'
        ? source.points.flat()
        : source.tool === 'pattern'
          ? source.spec.patches.flatMap((p) => [p.x, p.y, p.size])
          : [
              DECOR_STYLES.indexOf(source.spec.style),
              DECOR_PLACES.indexOf(source.spec.where),
              source.spec.amount,
              source.spec.depth,
              ...(source.spec.patches ?? []).flatMap((p) => [p.x, p.y, p.size]),
            ];
  const steps = Int32Array.from(numbers, (v) => Math.round(v * QUANT.length));
  return fnv1a(new Uint8Array(steps.buffer), SURPRISE.palette.seed);
}

/**
 * The sheet's palette: the first stamps and the first motif cut on it, whoever cut them. What the
 * sheet does not have yet is drawn from a seed taken from its first cut, so the same document
 * always has the same palette; a sheet with no cut draws from `random`.
 */
export function surprisePalette(cuts: readonly CutSource[], random: Random): Palette {
  const stamps: StampId[] = [];
  let motif: Motif | null = null;
  for (const cut of cuts) {
    if (cut.tool === 'pattern') motif ??= cut.spec.motif;
    else if (cut.tool === 'stamp' && !stamps.includes(cut.placement.stamp))
      stamps.push(cut.placement.stamp);
  }
  const draw = cuts.length > 0 ? seeded(seedOf(cuts[0]!)) : random;
  const rest = STAMP_IDS.filter((id) => !stamps.includes(id));
  while (stamps.length < SURPRISE.palette.stamps && rest.length > 0)
    stamps.push(...rest.splice(Math.floor(draw() * rest.length), 1));
  // Drawn from the motifs Surprise can cut; one the person chose is kept whichever it is.
  const motifs = usableMotifs();
  motif ??= motifs[Math.floor(draw() * motifs.length)] ?? MOTIFS[0];
  return { stamps: stamps.slice(0, SURPRISE.palette.stamps), motif };
}
