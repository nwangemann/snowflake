import { describe, expect, it } from 'vitest';
import { DECOR_STYLE, DECOR_STYLES } from './decor.ts';
import { SHARE_LIMITS, replayDocument, validateDocument, type FlakeDocument } from './document.ts';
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

/**
 * One paper for each edge treatment, each replayed at every order: 13 s on a quiet
 * machine, over 80 on a very busy one.
 */
const WORN_TIMEOUT_MS = 180_000;
/** A second border on one paper stands this much deeper in than the first. */
const INNER_STEP = 0.035;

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

  it(
    'carries every style of decoration to every order, where it is worked out again',
    () => {
      // A window for the styles that go round one, then every style at every place it offers,
      // and each style once more kept to a patch.
      const patch = { shape: 'circle', x: 0.6, y: 0.16, size: 0.2 } as const;
      // An edge treatment needs a plain rim, so one paper wears one of them, under every border
      // and fill.
      const edges = DECOR_STYLES.filter((style) => DECOR_STYLE[style].shelf === 'edges');
      // Borders take one another's room, so they are dealt round the papers.
      const borders = DECOR_STYLES.filter((style) => DECOR_STYLE[style].shelf === 'borders');
      const carried = new Set<string>();
      for (const edge of edges) {
        // The rim is reshaped first, and the borders then follow the new one.
        // Of the borders that fall to this paper the later of the list is cut first, at its
        // usual depth, and each one after it deeper in.
        const dealt = borders
          .filter((style) => borders.indexOf(style) % edges.length === edges.indexOf(edge))
          .toReversed();
        const styles = [
          edge,
          ...dealt,
          // Of the fills the later of the list is cut first: Graded fill dots what they leave.
          ...DECOR_STYLES.filter(
            (style) => !edges.includes(style) && !borders.includes(style),
          ).toReversed(),
        ];
        const depthOf = (style: (typeof DECOR_STYLES)[number]): number => {
          const [, greatest, usual] = DECOR_STYLE[style].depth;
          const turn = dealt.indexOf(style);
          return turn <= 0
            ? usual
            : Math.min(usual + turn * INNER_STEP, greatest - INNER_STEP / 10);
        };
        for (const style of styles) carried.add(style);
        const worn = validateDocument({
          version: 1,
          n: 6,
          cuts: [
            ...doc.cuts.slice(1, 3),
            ...styles.flatMap((style) =>
              [...DECOR_STYLE[style].places, null].map((where) => ({
                tool: 'decor' as const,
                spec: {
                  style,
                  where: where ?? DECOR_STYLE[style].places[0]!,
                  amount: DECOR_STYLE[style].amount,
                  depth: depthOf(style),
                  ...(where === null ? { patches: [patch] } : {}),
                  ...(style === 'stamps' ? { stamp: 'heart' as const } : {}),
                },
                keep: 0 as const,
              })),
            ),
          ],
        } satisfies FlakeDocument)!;
        expect(worn).not.toBeNull();
        expect(warpDocument(worn, worn.n)).toEqual(worn);
        for (const n of [3, ...OFFERED_ORDERS] as const) {
          const warped = warpDocument(worn, n, SHARE_LIMITS);
          expect(warped, `${n}`).not.toBeNull();
          expect(warped!.n).toBe(n);
          expect(validateDocument(warped)).toEqual(warped);
          // what was asked for goes through as it was; only the patches move
          warped!.cuts.forEach((source, i) => {
            const from = worn.cuts[i]!;
            if (source.tool !== 'decor' || from.tool !== 'decor') return;
            expect({ ...source.spec, patches: [] }).toEqual({ ...from.spec, patches: [] });
            expect(source.spec.patches).toHaveLength(from.spec.patches!.length);
            for (const moved of source.spec.patches!) {
              const turn = Math.atan2(moved.y, moved.x) / (Math.PI / n);
              expect(Math.abs(turn - Math.atan2(patch.y, patch.x) / (Math.PI / 6))).toBeLessThan(
                1e-3,
              );
            }
          });
          const { papers } = replayDocument(warped!);
          expect(papers).toHaveLength(worn.cuts.length + 1);
          // every style still cuts on the new order's paper
          for (const style of styles) {
            const cut = warped!.cuts.some(
              (c, i) => c.tool === 'decor' && c.spec.style === style && papers[i + 1] !== papers[i],
            );
            expect(cut, `${style} at ${n}`).toBe(true);
          }
          expect(replayDocument(warped!).papers).toEqual(papers);
        }
      }
      expect(carried).toEqual(new Set(DECOR_STYLES));
    },
    WORN_TIMEOUT_MS,
  );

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
