import { describe, expect, it } from 'vitest';
import type { DecorStyle } from './decor.ts';
import { dress } from './decorSets.ts';
import type { CutSource, FlakeDocument } from './document.ts';
import { commit, currentPaper, newHistory, type History } from './history.ts';
import type { StartingShape } from './shapes.ts';
import type { SymmetryOrder, Vec2 } from './symmetry.ts';
import { traitsOf } from './traits.ts';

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
    // The tip cut off: one at the centre.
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
