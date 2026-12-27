import { describe, expect, it } from 'vitest';
import { sheetLines, sheetRim, STARTING_SHAPES } from './shapes.ts';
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
