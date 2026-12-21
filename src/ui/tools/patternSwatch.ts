// A swatch for each motif: a small lattice of the motif's own holes, cut from a unit sheet with
// the same generator the pattern tool uses, so the swatch shows what the motif will look like.

import { outlineRegion, toRings } from '../../core/paper.ts';
import { patternRegion, type Motif } from '../../core/patterns.ts';
import { PATTERNS } from './constants.ts';

const cache = new Map<Motif, string>();

/** The path (in a 24 px box) of the holes the motif makes in a small square patch. */
export function swatchPath(motif: Motif): string {
  const kept = cache.get(motif);
  if (kept !== undefined) return kept;
  const { half, density } = PATTERNS.swatch;
  const sheet = outlineRegion([
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  ]);
  const holes = patternRegion(sheet, {
    motif,
    density,
    angle: 0,
    patches: [{ shape: 'square', x: 0.5, y: 0.5, size: half }],
  });
  const k = 24 / (half * 2);
  const path = toRings(holes)
    .map(
      (ring) =>
        `M${ring
          .map(
            ([x, y]) => `${((x - 0.5 + half) * k).toFixed(2)} ${((0.5 + half - y) * k).toFixed(2)}`,
          )
          .join('L')}Z`,
    )
    .join('');
  cache.set(motif, path);
  return path;
}
