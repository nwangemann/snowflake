// A fixed, already-cut sheet for looking at the stage before any tool exists:
// six varied cuts made through the core, placed relative to the wedge so they
// fit every symmetry order. Opened in the dev server with `?fixture=<n>`.

import { applyCut, kerfRegion, outlineRegion, sheetRegion, type Region } from '../core/paper.ts';
import { patternRegion } from '../core/patterns.ts';
import { placeStamp } from '../core/stamps.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder, type Vec2 } from '../core/symmetry.ts';

/** Where the fixture's cuts sit, as shares of the wedge (radii along the sheet, widths across it). */
const FIXTURE = {
  /** A V notch into the middle of the rim: half-width and depth as shares of the rim's length, overshoot outside it. */
  rimNotch: { halfWidth: 0.18, depth: 0.35, overshoot: 0.05 },
  /** A round notch on fold edge A (unfolds into a ring of holes): centre, radius, and the width it shrinks under. */
  foldNotch: { at: 0.42, radius: 0.05, sides: 32, fullWidth: 0.15 },
  /** A straight scissors line clipping the wedge's outer corner on edge A, from below the edge to past the rim. */
  cornerClip: { start: [0.84, -0.02], end: [1.05, 0.09] },
  /** Two stamps on the bisector: radius from the centre, size as a share of the wedge's width there, at most maxSize. */
  stampMaxSize: 0.24,
  stamps: [
    { stamp: 'star6', at: 0.62, size: 0.75, rotation: 0.3 },
    { stamp: 'heart', at: 0.3, size: 0.8, rotation: 0 },
  ],
  /** A round patch of dots off the bisector, towards edge B. */
  pattern: { at: 0.47, toward: 0.68, size: 0.45, density: 0.5 },
} as const;

const polar = (r: number, a: number): Vec2 => [r * Math.cos(a), r * Math.sin(a)];

/** The removals, in cutting order, for a plan's wedge. */
function fixtureCuts(plan: FoldPlan, paperAt: () => Region): (() => Region)[] {
  const w = plan.omega;
  const tip: Vec2 = [1, 0];
  const m = plan.wedge[plan.wedge.length - 1]!;
  const width = (r: number) => 2 * r * Math.tan(w / 2);

  const rimNotch = () => {
    const { halfWidth, depth, overshoot } = FIXTURE.rimNotch;
    const mid: Vec2 = [(tip[0] + m[0]) / 2, (tip[1] + m[1]) / 2];
    const along: Vec2 = [m[0] - tip[0], m[1] - tip[1]];
    const len = Math.hypot(along[0], along[1]);
    const u: Vec2 = [along[0] / len, along[1] / len];
    const out: Vec2 = [u[1], -u[0]]; // the rim runs counter-clockwise, so outward is its right
    const half = halfWidth * len;
    const reach = depth * len;
    const ring: Vec2[] = [
      [mid[0] - u[0] * half + out[0] * overshoot, mid[1] - u[1] * half + out[1] * overshoot],
      [mid[0] + u[0] * half + out[0] * overshoot, mid[1] + u[1] * half + out[1] * overshoot],
      [mid[0] - out[0] * reach, mid[1] - out[1] * reach],
    ];
    return outlineRegion([ring]);
  };

  const foldNotch = () => {
    const { at, radius, sides, fullWidth } = FIXTURE.foldNotch;
    const r = radius * Math.min(1, width(at) / fullWidth);
    const ring = Array.from({ length: sides }, (_, i): Vec2 => {
      const t = (i / sides) * Math.PI * 2;
      return [at + r * Math.cos(t), r * Math.sin(t)];
    });
    return outlineRegion([ring]);
  };

  const cornerClip = () => kerfRegion([FIXTURE.cornerClip.start, FIXTURE.cornerClip.end]);

  const stamps = FIXTURE.stamps.map((s) => () => {
    const [x, y] = polar(s.at, w / 2);
    return outlineRegion([
      placeStamp({
        stamp: s.stamp,
        x,
        y,
        size: Math.min(FIXTURE.stampMaxSize, s.size * width(s.at)),
        stretch: 1,
        rotation: w / 2 + s.rotation,
      }),
    ]);
  });

  const pattern = () => {
    const { at, toward, size, density } = FIXTURE.pattern;
    const [x, y] = polar(at, w * toward);
    return patternRegion(paperAt(), {
      motif: 'dots',
      density,
      angle: 0,
      patches: [{ shape: 'circle', x, y, size: size * width(at) }],
    });
  };

  return [rimNotch, foldNotch, cornerClip, ...stamps, pattern];
}

/** The fixture's paper for order n: the sheet after the fixture's cuts. */
export function fixturePaper(n: SymmetryOrder): { plan: FoldPlan; paper: Region } {
  const plan = foldPlan(n);
  let paper = sheetRegion(plan);
  for (const cut of fixtureCuts(plan, () => paper)) paper = applyCut(plan, paper, cut()).paper;
  return { plan, paper };
}
