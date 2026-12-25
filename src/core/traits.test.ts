import { EndType, JoinType, inflatePaths } from 'clipper2-ts';
import { describe, expect, it } from 'vitest';
import type { DecorStyle } from './decor.ts';
import { dress } from './decorSets.ts';
import type { CutSource, FlakeDocument } from './document.ts';
import { commit, currentPaper, newHistory, type History } from './history.ts';
import { GRID, regionArea, unfold, type Region } from './paper.ts';
import { STARTING_SHAPES, type StartingShape } from './shapes.ts';
import { OFFERED_ORDERS, type FoldPlan, type SymmetryOrder, type Vec2 } from './symmetry.ts';
import { traitsOf, windowsOf } from './traits.ts';

const hole = (x: number, y: number, size = 0.05): CutSource => ({
  tool: 'stamp',
  placement: { stamp: 'circle', x, y, size, stretch: 1, rotation: 0 },
  keep: 0,
});
const snip = (points: Vec2[], keep: 0 | 1 = 0): CutSource => ({
  tool: 'scissors',
  closed: false,
  points,
  keep,
});
const border = (style: DecorStyle, depth: number): CutSource => ({
  tool: 'decor',
  spec: { style, where: 'rim', amount: 0.5, depth },
  keep: 0,
});
const made = (n: SymmetryOrder, cuts: CutSource[], shape: StartingShape = 'plain'): History =>
  cuts.reduce(commit, newHistory(n, shape));
const facts = (h: History) => traitsOf(h.doc, h.plan, currentPaper(h));

describe('traits', () => {
  it('finds nothing in an uncut sheet, and does not count its starting shape as a cut', () => {
    expect(facts(made(6, []))).toEqual({
      points: 6,
      cuts: 0,
      windows: 0,
      paperShare: 1,
      decorations: 0,
      wears: null,
    });
    const round = facts(made(8, [], 'round'));
    expect([round.cuts, round.windows]).toEqual([0, 0]);
    expect(round.paperShare).toBeLessThan(1);
  });

  it('counts the windows of the open flake', () => {
    // Inside the wedge: one in every layer.
    expect(facts(made(6, [hole(0.6, 0.15)])).windows).toBe(12);
    // Across a fold: the two halves make one.
    expect(facts(made(6, [hole(0.6, 0)])).windows).toBe(6);
    // The tip cut off: one at the center.
    const tip = snip([
      [0.2, -0.1],
      [0.2, 0.2],
    ]);
    expect(facts(made(6, [tip])).windows).toBe(1);
    // All three, at another order.
    expect(facts(made(5, [hole(0.6, 0.15), hole(0.85, 0), tip]))).toMatchObject({
      points: 5,
      cuts: 3,
      windows: 16,
    });
    // A notch in the rim is no window.
    const notch = snip([
      [1.05, 0.1],
      [0.8, 0.2],
      [1.05, 0.3],
    ]);
    expect(facts(made(6, [notch])).windows).toBe(0);
  });

  it('counts them in a flake that has let go of a fold', () => {
    // The part above the snip is kept: it reaches edge B only, so the flake opens into six pairs.
    const along = snip(
      [
        [-0.1, 0.04],
        [1.1, 0.04],
      ],
      1,
    );
    const pairs = made(6, [along, hole(0.6, 0.18, 0.03)]);
    expect(facts(pairs).windows).toBe(12);
  });

  it('counts the decorations and names the last, a set by its parts', () => {
    const plain = made(6, [hole(0.6, 0.15)]);
    expect(facts(plain)).toMatchObject({ cuts: 1, decorations: 0, wears: null });
    const one = commit(plain, border('beads', 0.04));
    expect(facts(one)).toMatchObject({ cuts: 2, decorations: 1, wears: 'beads' });
    // A cut made after it is no decoration, and does not hide it.
    expect(facts(commit(one, hole(0.35, 0)))).toMatchObject({
      cuts: 3,
      decorations: 1,
      wears: 'beads',
    });
    const two = commit(one, border('scallops', 0.032));
    expect(facts(two)).toMatchObject({ cuts: 3, decorations: 2, wears: 'scallops' });
    const lace = dress(plain, 'lace');
    expect(lace.parts).toBe(3);
    expect(facts(lace.history)).toMatchObject({ cuts: 4, decorations: 3, wears: 'graded' });
  });

  it('gives a replayed document the same facts', () => {
    const h = made(6, [hole(0.6, 0.15), hole(0.8, 0)]);
    const copy = JSON.parse(JSON.stringify(h.doc)) as FlakeDocument;
    expect(facts(made(copy.n, copy.cuts))).toEqual(facts(h));
    // Eighteen discs of radius 0.025 out of a hexagon of area 1.5·√3.
    const discs = (18 * Math.PI * 0.025 ** 2) / (1.5 * Math.sqrt(3));
    expect(facts(h).paperShare).toBeCloseTo(1 - discs, 3);
  });
});

const hexagon = (x: number, y: number, size: number): CutSource => ({
  tool: 'stamp',
  placement: { stamp: 'hexagon', x, y, size, stretch: 1, rotation: 0 },
  keep: 0,
});

/** A seeded source of numbers from 0 to 1. */
function seeded(seed: number): (from: number, to: number) => number {
  let state = seed;
  return (from, to) => {
    state = (state * 48271) % 2147483647;
    return from + ((to - from) * state) / 2147483647;
  };
}

/**
 * The open flake's pieces and holes, counted on its outline: unfolded, then grown and shrunk by a
 * hair, which closes the seams rounding leaves between the copies.
 */
function countOpen(plan: FoldPlan, paper: Region): { pieces: number; holes: number } {
  const hair = 5e-4 * GRID;
  const grown = inflatePaths(unfold(plan, paper), hair, JoinType.Miter, EndType.Polygon);
  const open = inflatePaths(grown, -hair, JoinType.Miter, EndType.Polygon);
  const holes = open.filter((ring) => regionArea([ring]) < 0).length;
  return { pieces: open.length - holes, holes };
}

/** A line across the wedge a little way in from fold edge A, or from fold edge B. */
const alongFold = (plan: FoldPlan, edge: 'a' | 'b', off: number): Vec2[] => {
  const turned = ([x, y]: Vec2): Vec2 => {
    const c = Math.cos(plan.omega);
    const s = Math.sin(plan.omega);
    return [x * c + y * s, x * s - y * c];
  };
  const line: Vec2[] = [
    [-0.1, off],
    [1.2, off],
  ];
  return edge === 'a' ? line : line.map(turned);
};

describe('windows, against a count on the open flake', () => {
  it('agrees over 200 seeded papers, whole or let go of a fold or of both', () => {
    const kinds = { whole: 0, pairs: 0, singles: 0 };
    let most = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const u = seeded(seed * 7919);
      const n = OFFERED_ORDERS[seed % OFFERED_ORDERS.length]!;
      let h = newHistory(n, STARTING_SHAPES[seed % STARTING_SHAPES.length]);
      // Two papers in eight are cut free of fold A first, and one of those of fold B as well.
      if (seed % 8 >= 6) h = commit(h, snip(alongFold(h.plan, 'a', u(0.02, 0.05)), 1));
      if (seed % 8 === 7) h = commit(h, snip(alongFold(h.plan, 'b', u(0.02, 0.05)), 0));
      const cuts = 2 + Math.floor(u(0, 5));
      for (let i = 0; i < cuts; i++) {
        const r = u(0.05, 0.95);
        const t = u(0, h.plan.omega);
        const x = r * Math.cos(t);
        const y = r * Math.sin(t);
        const near = (): Vec2 => [x + u(-0.3, 0.3), y + u(-0.3, 0.3)];
        h = commit(h, u(0, 1) < 0.7 ? hexagon(x, y, u(0.03, 0.2)) : snip([[x, y], near(), near()]));
      }
      const paper = currentPaper(h);
      const open = countOpen(h.plan, paper);
      expect(windowsOf(h.plan, paper), `seed ${seed}`).toBe(open.holes);
      if (open.pieces === 1) kinds.whole++;
      if (open.pieces === n) kinds.pairs++;
      if (open.pieces === 2 * n) kinds.singles++;
      most = Math.max(most, open.holes);
    }
    // Every kind of flake was among them, and some had many windows.
    expect(kinds.whole).toBeGreaterThan(100);
    expect(kinds.pairs).toBeGreaterThan(15);
    expect(kinds.singles).toBeGreaterThan(5);
    expect(kinds.whole + kinds.pairs + kinds.singles).toBe(200);
    expect(most).toBeGreaterThan(30);
  }, 20_000);
});
