import { describe, expect, it } from 'vitest';
import { replayDocument, validateDocument, type FlakeDocument } from './document.ts';
import { commit, currentPaper, newHistory } from './history.ts';
import { sheetRim, type StartingShape } from './shapes.ts';
import { OFFERED_ORDERS, type Vec2 } from './symmetry.ts';
import { warpDocument } from './warp.ts';

/** One cut of every kind on a six-point fold, with a stroke that starts outside the wedge. */
const doc = validateDocument({
  version: 1,
  n: 6,
  cuts: [
    {
      tool: 'scissors',
      closed: false,
      points: [
        [0.35, -0.02],
        [0.42, 0.08],
        [0.5, -0.02],
      ],
      keep: 0,
    },
    {
      tool: 'scissors',
      closed: true,
      points: [
        [0.6, 0.14],
        [0.7, 0.16],
        [0.64, 0.22],
      ],
      keep: 0,
    },
    {
      tool: 'stamp',
      placement: { stamp: 'heart', x: 0.82, y: 0.1, size: 0.14, stretch: 1.25, rotation: -0.5 },
      keep: 0,
    },
    {
      tool: 'pattern',
      spec: {
        motif: 'dots',
        density: 0.5,
        angle: 0.3,
        patches: [{ shape: 'circle', x: 0.3, y: 0.08, size: 0.06 }],
      },
      keep: 0,
    },
  ],
} satisfies FlakeDocument)!;

describe('warp', () => {
  it('warping to the same order is the identity', () => {
    expect(warpDocument(doc, doc.n)).toEqual(doc);
  });

  it('warping to every offered order gives a valid document that replays', () => {
    for (const n of OFFERED_ORDERS) {
      const warped = warpDocument(doc, n);
      expect(warped).not.toBeNull();
      expect(warped!.n).toBe(n);
      expect(validateDocument(warped)).toEqual(warped);
      const { papers } = replayDocument(warped!);
      expect(papers).toHaveLength(doc.cuts.length + 1);
    }
  });

  it.each<StartingShape>(['plain', 'round', 'pointed'])(
    'a notch in the rim of a %s sheet still cuts at every offered order',
    (shape) => {
      const NOTCH = { outside: 0.04, half: 0.03, depth: 0.06, places: [0.1, 0.5, 0.9] };
      for (const from of OFFERED_ORDERS) {
        const sheet = newHistory(from, shape);
        const rim = sheetRim(sheet.plan, shape);
        const on = (t: number): Vec2 => [rim(t) * Math.cos(t), rim(t) * Math.sin(t)];
        for (const place of NOTCH.places) {
          // A V standing square on the rim, its two ends outside the sheet.
          const t = place * sheet.plan.omega;
          const [p, a, b] = [on(t), on(t - 0.01), on(t + 0.01)];
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const along: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
          const at = (inward: number, aside: number): Vec2 => [
            p[0] - inward * along[1] + aside * along[0],
            p[1] + inward * along[0] + aside * along[1],
          ];
          const cut = commit(sheet, {
            tool: 'scissors',
            closed: false,
            points: [
              at(-NOTCH.outside, -NOTCH.half),
              at(NOTCH.depth, 0),
              at(-NOTCH.outside, NOTCH.half),
            ],
            keep: 0,
          });
          expect(currentPaper(cut)).not.toBe(currentPaper(sheet));
          for (const to of OFFERED_ORDERS) {
            const { papers } = replayDocument(warpDocument(cut.doc, to)!);
            expect(papers.at(-1), `${shape} ${from} to ${to} at ${place}`).not.toBe(papers.at(-2));
          }
        }
      }
    },
  );
});
