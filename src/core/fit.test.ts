import { describe, expect, it } from 'vitest';
import { fitExact, fitSmooth, type FitKind } from './fit.ts';
import type { Vec2 } from './symmetry.ts';

function randomSource(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
}
const along = (f: (u: number) => Vec2, count: number): Vec2[] =>
  Array.from({ length: count + 1 }, (_, i) => f(i / count));
function through(corners: Vec2[], per: number, closed: boolean): Vec2[] {
  const out: Vec2[] = [];
  const spans = closed ? corners.length : corners.length - 1;
  for (let s = 0; s < spans; s++) {
    const a = corners[s]!;
    const b = corners[(s + 1) % corners.length]!;
    for (let i = 0; i < per; i++)
      out.push([a[0] + ((b[0] - a[0]) * i) / per, a[1] + ((b[1] - a[1]) * i) / per]);
  }
  if (!closed) out.push(corners[corners.length - 1]!);
  return out;
}

// Shapes in pixels (unit = 1), each drawn at three sizes with a mouse's jitter and wobble.
const SHAPES: [string, FitKind[], (s: number) => Vec2[]][] = [
  ['a line', ['line'], (s) => along((u) => [u * s, 0], 40)],
  [
    'a deep arc',
    ['arc'],
    (s) =>
      along((u) => [0.5 * s * Math.cos(Math.PI * (1 - u)), 0.5 * s * Math.sin(Math.PI * u)], 50),
  ],
  [
    'a V',
    ['corners'],
    (s) =>
      through(
        [
          [0, 0],
          [0.5 * s, 0.6 * s],
          [s, 0],
        ],
        25,
        false,
      ),
  ],
  [
    'a zigzag',
    ['corners'],
    (s) =>
      through(
        [
          [0, 0],
          [0.25 * s, 0.4 * s],
          [0.5 * s, 0],
          [0.75 * s, 0.4 * s],
          [s, 0],
        ],
        16,
        false,
      ),
  ],
  [
    'a circle',
    ['circle'],
    (s) => along((u) => [0.5 * s * Math.cos(u * 6.2), 0.5 * s * Math.sin(u * 6.2)], 60),
  ],
  [
    'an ellipse',
    ['ellipse'],
    (s) => along((u) => [0.5 * s * Math.cos(u * 6.2), 0.27 * s * Math.sin(u * 6.2)], 60),
  ],
  [
    'a triangle',
    ['polygon'],
    (s) =>
      through(
        [
          [0, 0],
          [s, 0],
          [0.5 * s, 0.85 * s],
        ],
        22,
        true,
      ).slice(3),
  ],
];

describe('smooth mode', () => {
  it.each(SHAPES)('reads %s drawn by a slightly unsteady hand', (_name, want, make) => {
    const rnd = randomSource(7);
    const gauss = (): number => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283 * rnd());
    let right = 0;
    let total = 0;
    for (const size of [70, 140, 280]) {
      for (let trial = 0; trial < 8; trial++) {
        const turn = rnd() * 6.283;
        const phase = rnd() * 6;
        const drawn = make(size).map(([x, y], i, all): Vec2 => {
          const u = i / all.length;
          const wx = x + gauss() * 0.6 + (size / 140) * Math.sin(phase + u * 15);
          const wy = y + gauss() * 0.6 + (size / 140) * Math.cos(phase * 1.3 + u * 12);
          return [
            300 + wx * Math.cos(turn) - wy * Math.sin(turn),
            300 + wx * Math.sin(turn) + wy * Math.cos(turn),
          ];
        });
        total++;
        if (want.includes(fitSmooth(drawn, 1, Math.PI / 12)!.kind)) right++;
      }
    }
    expect(right / total).toBeGreaterThanOrEqual(0.9);
  });

  it('leaves a deliberate spiral alone rather than forcing a shape on it', () => {
    const spiral = along(
      (u) => [300 + 70 * u * Math.cos(u * 12), 300 + 70 * u * Math.sin(u * 12)],
      90,
    );
    expect(['freehand', 'corners']).toContain(fitSmooth(spiral, 1, Math.PI / 12)!.kind);
  });

  it('exact mode keeps the path with fewer points and ignores a tap', () => {
    const wave = along((u) => [u * 200, 30 * Math.sin(u * 9)], 120);
    const fit = fitExact(wave, 1)!;
    expect(fit.points.length).toBeLessThan(wave.length);
    for (const p of wave) {
      const nearest = Math.min(...fit.points.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
      expect(nearest).toBeLessThan(25); // to the nearest kept vertex, not the nearest edge
    }
    expect(
      fitExact(
        [
          [0, 0],
          [2, 1],
        ],
        1,
      ),
    ).toBeNull();
  });
});
