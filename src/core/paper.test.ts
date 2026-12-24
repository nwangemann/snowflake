import { describe, expect, it } from 'vitest';
import {
  applyCut,
  joined,
  kerfRegion,
  outlineRegion,
  pieces,
  regionArea,
  sheetRegion,
  unfold,
  type Region,
} from './paper.ts';
import { patternRegion, MOTIFS } from './patterns.ts';
import { placeStamp } from './stamps.ts';
import { strokeToCut } from './stroke.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder, type Vec2 } from './symmetry.ts';

function randomSource(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** A cut of a random kind: a wobbly stroke, a blob, a strip along a fold line, or a grid of dots. */
function randomCut(plan: FoldPlan, rnd: () => number): Region {
  const between = (a: number, b: number): number => a + (b - a) * rnd();
  const kind = rnd();
  if (kind < 0.35) {
    const a: Vec2 = [between(-0.05, 1.05), between(-0.05, 0.6)];
    const b: Vec2 = [between(-0.05, 1.05), between(-0.05, 0.6)];
    const phase = rnd() * 6;
    return kerfRegion(
      Array.from({ length: 41 }, (_, i): Vec2 => {
        const u = i / 40;
        return [
          a[0] + (b[0] - a[0]) * u + 0.02 * Math.sin(u * 9 + phase),
          a[1] + (b[1] - a[1]) * u + 0.02 * Math.cos(u * 7),
        ];
      }),
    );
  }
  if (kind < 0.65) {
    const angle = between(0, plan.omega);
    const r = between(0.1, 0.95);
    const size = between(0.01, 0.06);
    const sides = 3 + Math.floor(rnd() * 20);
    return outlineRegion([
      Array.from({ length: sides }, (_, i): Vec2 => [
        r * Math.cos(angle) + size * Math.cos((i / sides) * 6.283),
        r * Math.sin(angle) + size * Math.sin((i / sides) * 6.283),
      ]),
    ]);
  }
  if (kind < 0.85) {
    const x0 = between(0.1, 0.6);
    const x1 = x0 + between(0.05, 0.3);
    const h = between(0.0005, 0.03);
    return outlineRegion([
      [
        [x0, -0.01],
        [x1, -0.01],
        [x1, h],
        [x0, h],
      ],
    ]);
  }
  const cx = between(0.3, 0.8);
  const rings: Vec2[][] = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = 0; j <= 3; j++) {
      rings.push(
        Array.from({ length: 10 }, (_, k): Vec2 => [
          cx + i * 0.025 + 0.007 * Math.cos(k * 0.6283),
          0.03 + j * 0.025 + 0.007 * Math.sin(k * 0.6283),
        ]),
      );
    }
  }
  return outlineRegion(rings);
}

const line = (a: Vec2, b: Vec2): Vec2[] =>
  Array.from({ length: 31 }, (_, i): Vec2 => [
    a[0] + ((b[0] - a[0]) * i) / 30,
    a[1] + ((b[1] - a[1]) * i) / 30,
  ]);

function unfoldedPieces(plan: FoldPlan, paper: Region): number {
  return pieces(plan, unfold(plan, paper)).filter((p) => p.area > 1e-5).length;
}

/** A seeded run of many cuts: a second or more on a quiet machine, several on a busy one. */
const HEAVY_TIMEOUT_MS = 20_000;

describe('cutting', () => {
  it.each([4, 5, 6, 12] as SymmetryOrder[])(
    'order %i: 150 random cuts never grow the paper or leave it in two',
    (n) => {
      const plan = foldPlan(n);
      const rnd = randomSource(12345 + n);
      let paper = sheetRegion(plan);
      const whole = regionArea(paper);
      let applied = 0;
      for (let i = 0; i < 150; i++) {
        const out = applyCut(plan, paper, randomCut(plan, rnd));
        if (!out.changed) {
          expect(out.paper).toBe(paper);
          continue;
        }
        expect(regionArea(out.paper)).toBeLessThanOrEqual(regionArea(paper) + 1e-7);
        expect(pieces(plan, out.paper)).toHaveLength(1);
        if (regionArea(out.paper) < whole * 0.25) continue;
        paper = out.paper;
        applied++;
        if (applied % 8 === 0) {
          // The shortcut on the wedge must agree with actually unfolding the sheet.
          const expected = { whole: 1, pairs: n, loose: 2 * n }[joined(plan, paper)];
          expect(unfoldedPieces(plan, paper)).toBe(expected);
        }
      }
      expect(applied).toBeGreaterThan(10);
    },
    HEAVY_TIMEOUT_MS,
  );

  it('a slit changes nothing, a short-ended stroke is carried over the edge, a loop makes a hole', () => {
    const plan = foldPlan(6);
    const sheet = sheetRegion(plan);
    const unit = 1 / 600;
    const slit = strokeToCut(
      sheet,
      line([0.3, -0.05], [0.4, 0.08]),
      'smooth',
      unit,
      plan.omega / 2,
    )!;
    expect(applyCut(plan, sheet, slit.removal).changed).toBe(false);
    const corner = strokeToCut(
      sheet,
      line([0.8, 0.013], [0.8, 0.33]),
      'smooth',
      unit,
      plan.omega / 2,
    )!;
    const cornerOut = applyCut(plan, sheet, corner.removal);
    expect(cornerOut.fallen).toHaveLength(1);
    const loop = Array.from({ length: 50 }, (_, i): Vec2 => [
      0.5 + 0.04 * Math.cos((i / 49) * 6.2),
      0.12 + 0.04 * Math.sin((i / 49) * 6.2),
    ]);
    const hole = strokeToCut(sheet, loop, 'smooth', unit, plan.omega / 2)!;
    expect(hole.kind).toBe('circle');
    expect(applyCut(plan, sheet, hole.removal).paper).toHaveLength(2);
  });

  it('keeping the other piece keeps the smaller one', () => {
    const plan = foldPlan(6);
    const sheet = sheetRegion(plan);
    const across = kerfRegion([
      [0.6, -0.05],
      [0.62, 0.5],
    ]);
    const first = applyCut(plan, sheet, across);
    const other = applyCut(plan, sheet, across, { keep: 1 });
    expect(first.choices).toBe(2);
    expect(regionArea(other.paper)).toBeLessThan(regionArea(first.paper));
  });

  it('cutting away a whole fold line is reported, not hidden', () => {
    const plan = foldPlan(6);
    const b: Vec2 = [Math.cos(plan.omega), Math.sin(plan.omega)];
    const strip = outlineRegion([
      [
        [0, 0],
        [b[0] * 1.1 - 0.02, b[1] * 1.1 + 0.035],
        [b[0] * 1.1, b[1] * 1.1],
        [0.03, 0],
      ],
    ]);
    expect(joined(plan, applyCut(plan, sheetRegion(plan), strip).paper)).toBe('pairs');
  });

  it.each(MOTIFS)('a %s pattern at any density leaves the sheet in one piece', (motif) => {
    const plan = foldPlan(6);
    for (const density of [0, 0.5, 1]) {
      let paper = sheetRegion(plan);
      paper = applyCut(
        plan,
        paper,
        outlineRegion([
          placeStamp({ stamp: 'star6', x: 0.86, y: 0, size: 0.2, stretch: 1, rotation: 0 }),
        ]),
      ).paper;
      const holes = patternRegion(paper, {
        motif,
        density,
        angle: 0.2,
        patches: [
          { shape: 'circle', x: 0.55, y: 0.14, size: 0.13 },
          { shape: 'square', x: 0.82, y: 0.2, size: 0.1 },
        ],
      });
      expect(holes.length).toBeGreaterThan(0);
      const out = applyCut(plan, paper, holes);
      expect(out.fallen).toHaveLength(0);
      expect(joined(plan, out.paper)).toBe('whole');
    }
  });
});
