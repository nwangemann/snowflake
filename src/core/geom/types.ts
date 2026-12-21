// Plain geometry types shared by the core modules.

/** A 2D point or vector, in paper units. */
export type Vec2 = readonly [number, number];

/**
 * A 2D isometry: x' = a·u + b·v + tx; y' = c·u + d·v + ty.
 * [[a, b], [c, d]] is orthogonal with det = ±1 (−1 means the transform mirrors).
 */
export interface Iso2 {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

/** A directed line through `p` with unit direction `d`. "Left" is the side `d` turns toward counter-clockwise. */
export interface Line {
  p: Vec2;
  d: Vec2;
}
