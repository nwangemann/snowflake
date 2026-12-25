import { describe, expect, it } from 'vitest';
import { foldPlan, type SymmetryOrder } from '../core/symmetry.ts';
import { FIT_MARGIN_SHARE } from './layout.ts';
import { barInsets, fitView, paperToScreen, screenToPaper } from './view.ts';

const ORDERS: SymmetryOrder[] = [3, 4, 5, 6, 8, 12];
const SIZES: [number, number][] = [
  [1280, 800],
  [390, 844],
  [844, 390],
  [320, 480],
];

describe('view', () => {
  it('maps screen to paper and back exactly, at every order, size and zoom', () => {
    for (const n of ORDERS) {
      const plan = foldPlan(n);
      for (const [w, h] of SIZES) {
        const { frame, view: home } = fitView(plan, w, h);
        const views = [
          home,
          { ...home, zoom: 3.7 },
          { cx: home.cx + 0.03, cy: home.cy - 0.05, zoom: 8 },
        ];
        for (const view of views) {
          for (const [sx, sy] of [
            [0, 0],
            [w / 2, h / 2],
            [w - 1, h - 1],
            [17.25, h * 0.61],
          ] as const) {
            const p = screenToPaper(frame, view, sx, sy);
            const [bx, by] = paperToScreen(frame, view, p);
            expect(bx).toBeCloseTo(sx, 9);
            expect(by).toBeCloseTo(sy, 9);
          }
          for (const p of plan.wedge) {
            const [sx, sy] = paperToScreen(frame, view, p);
            const back = screenToPaper(frame, view, sx, sy);
            expect(back[0]).toBeCloseTo(p[0], 12);
            expect(back[1]).toBeCloseTo(p[1], 12);
          }
        }
      }
    }
  });

  it('fits the wedge point down inside the free area at zoom 1', () => {
    for (const n of ORDERS) {
      const plan = foldPlan(n);
      for (const [w, h] of SIZES) {
        const { frame, view } = fitView(plan, w, h);
        const insets = barInsets(w, h);
        const margin = FIT_MARGIN_SHARE * Math.min(w, h) - 1e-6;
        const points = plan.wedge.map((p) => paperToScreen(frame, view, p));
        for (const [x, y] of points) {
          expect(x).toBeGreaterThanOrEqual(insets.left + margin);
          expect(x).toBeLessThanOrEqual(w - insets.right - margin);
          expect(y).toBeGreaterThanOrEqual(insets.top + margin);
          expect(y).toBeLessThanOrEqual(h - insets.bottom - margin);
        }
        // The center O is the lowest point on screen.
        const oy = points[0]![1];
        for (const [, y] of points.slice(1)) expect(oy).toBeGreaterThan(y);
      }
    }
  });
});
