import { describe, expect, it } from 'vitest';
import { applyCut, containsPoint, sheetRegion } from './paper.ts';
import { strokeToCut, type Carry, type StrokeMode } from './stroke.ts';
import { foldPlan, type Vec2 } from './symmetry.ts';

const plan = foldPlan(6);
const sheet = sheetRegion(plan);
const unit = 1 / 600;

/** A straight stroke with a hand's wobble of a pixel or so. */
const stroke = (a: Vec2, b: Vec2): Vec2[] =>
  Array.from({ length: 31 }, (_, i): Vec2 => [
    a[0] + ((b[0] - a[0]) * i) / 30 + Math.sin(i * 1.7) * unit,
    a[1] + ((b[1] - a[1]) * i) / 30 + Math.cos(i * 1.3) * unit,
  ]);

const cutOf = (path: readonly Vec2[], mode: StrokeMode, carry: Carry) =>
  strokeToCut(sheet, path, mode, unit, plan.omega / 2, carry)!;

const HALFWAY = stroke([0.75, -0.05], [0.68, 0.15]);
const INSIDE = stroke([0.7, 0.1], [0.65, 0.22]);

describe.each(['smooth', 'exact'] as const)('a %s stroke that stops inside the paper', (mode) => {
  it.each([
    ['from outside', HALFWAY],
    ['with both ends inside', INSIDE],
  ])('is carried on to the edge as a first stroke, %s', (_, path) => {
    const cut = cutOf(path, mode, 'any');
    expect(containsPoint(sheet, cut.path[0]!)).toBe(false);
    expect(containsPoint(sheet, cut.path.at(-1)!)).toBe(false);
    expect(applyCut(plan, sheet, cut.removal).fallen).toHaveLength(1);
  });

  it('cuts nothing otherwise', () => {
    for (const path of [HALFWAY, INSIDE]) {
      expect(applyCut(plan, sheet, cutOf(path, mode, 'near').removal).changed).toBe(false);
    }
  });

  it('cuts nothing as a first stroke when it is only a dab', () => {
    const dab = stroke([0.6, 0.12], [0.62, 0.15]);
    expect(applyCut(plan, sheet, cutOf(dab, mode, 'any').removal).changed).toBe(false);
  });

  it('is the same cut either way when it goes right across', () => {
    const across = stroke([0.6, -0.05], [0.6, 0.4]);
    expect(cutOf(across, mode, 'any').path).toEqual(cutOf(across, mode, 'near').path);
  });
});
