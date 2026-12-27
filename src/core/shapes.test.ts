import { describe, expect, it } from 'vitest';
import { shapeOfSource, shapeSource, sheetLines, sheetRim, STARTING_SHAPES } from './shapes.ts';
import { foldPlan, OFFERED_ORDERS, type Vec2 } from './symmetry.ts';

const turn = ([x, y]: Vec2): number => (Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI);

describe('sheetLines', () => {
  it('runs from edge B round to edge A and leaves out the wedge itself', () => {
    for (const n of OFFERED_ORDERS) {
      const plan = foldPlan(n);
      for (const shape of STARTING_SHAPES) {
        const { rim, creases } = sheetLines(plan, shape);
        const reach = sheetRim(plan, shape);
        expect(creases).toHaveLength(plan.layers - 2);
        for (const p of [...rim.slice(1, -1), ...creases]) {
          expect(turn(p)).toBeGreaterThan(plan.omega);
        }
        expect(turn(rim[0]!)).toBeCloseTo(plan.omega);
        expect(Math.hypot(...rim[0]!)).toBeCloseTo(reach(plan.omega));
        expect(rim.at(-1)![0]).toBeCloseTo(reach(0));
        expect(rim.at(-1)![1]).toBeCloseTo(0);
      }
    }
  });
});

describe('shapeOfSource', () => {
  it('reads every starting shape back from its outline, however often it is asked', () => {
    for (const n of OFFERED_ORDERS)
      for (const shape of STARTING_SHAPES) {
        const source = shapeSource(n, shape);
        if (!source) continue;
        expect(shapeOfSource(n, source)).toBe(shape);
        expect(shapeOfSource(n, shapeSource(n, shape) ?? undefined)).toBe(shape);
      }
  });

  it('hands out an outline of its own each time, so no document shares one', () => {
    for (const shape of STARTING_SHAPES) {
      const [one, two] = [shapeSource(6, shape), shapeSource(6, shape)];
      if (!one || !two) continue;
      shapeOfSource(6, one);
      expect(shapeSource(6, shape)).not.toBe(one);
      expect(two).toEqual(one);
    }
  });

  it('calls a sheet plain when its first cut is no starting shape', () => {
    expect(shapeOfSource(6, undefined)).toBe('plain');
  });
});
