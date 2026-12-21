import { describe, expect, it } from 'vitest';
import { flatSymmetry, foldPlan, layerMatrix, mat4Apply, type SymmetryOrder } from './symmetry.ts';

const ORDERS: SymmetryOrder[] = [3, 4, 5, 6, 8, 12];
const THICKNESS = 0.0015;

describe('the fold', () => {
  it.each(ORDERS)('order %i: folded, every layer lies on wedge 0 at its own height', (n) => {
    const plan = foldPlan(n);
    expect(plan.height.toSorted((a, b) => a - b)).toEqual(
      Array.from({ length: 2 * n }, (_, i) => i),
    );
    const folded = plan.accordions.map(() => Math.PI);
    for (let k = 0; k < plan.layers; k++) {
      const m = layerMatrix(plan, k, folded, THICKNESS);
      for (const p of plan.wedge) {
        const q = mat4Apply(m, [p[0], p[1], 0]);
        expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThan(1e-9);
        expect(q[2]).toBeCloseTo(plan.height[k]! * THICKNESS, 9);
      }
    }
  });

  it.each(ORDERS)(
    'order %i: unfolded, layer k is wedge 0 moved by symmetry k, flat on the table',
    (n) => {
      const plan = foldPlan(n);
      const open = plan.accordions.map(() => 0);
      for (let k = 0; k < plan.layers; k++) {
        const m = layerMatrix(plan, k, open, THICKNESS);
        const g = flatSymmetry(plan, k);
        for (const p of [...plan.wedge, [0.4, 0.1] as const]) {
          const q = mat4Apply(m, [p[0], p[1], 0]);
          expect(q[0]).toBeCloseTo(g[0] * p[0] + g[2] * p[1], 9);
          expect(q[1]).toBeCloseTo(g[1] * p[0] + g[3] * p[1], 9);
          expect(q[2]).toBeCloseTo(0, 9);
        }
      }
    },
  );

  it.each(ORDERS)(
    'order %i: between folds, layers sit in whole stacks with no two at one height',
    (n) => {
      const plan = foldPlan(n);
      const probe: [number, number, number] = [
        0.5 * Math.cos(plan.omega / 2),
        0.5 * Math.sin(plan.omega / 2),
        0,
      ];
      for (let made = 0; made <= plan.accordions.length; made++) {
        const thetas = plan.accordions.map((_, j) => (j < made ? Math.PI : 0));
        const stacks = new Map<string, number[]>();
        for (let k = 0; k < plan.layers; k++) {
          const q = mat4Apply(layerMatrix(plan, k, thetas, THICKNESS), probe);
          const key = `${q[0].toFixed(6)},${q[1].toFixed(6)}`;
          stacks.set(key, [...(stacks.get(key) ?? []), Math.round(q[2] / THICKNESS) + 0]);
        }
        const depth = plan.accordions.slice(0, made).reduce((a, b) => a * b, 1);
        for (const heights of stacks.values()) {
          expect(heights.toSorted((a, b) => a - b)).toEqual(
            Array.from({ length: depth }, (_, i) => i),
          );
        }
      }
    },
  );
});
