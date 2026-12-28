import { describe, expect, it, vi } from 'vitest';
import { validateDocument, type CutSource, type FlakeDocument } from '../core/document.ts';
import { documentId, nameOf } from '../core/naming.ts';
import type { ShelfFlake, WorkRecord } from './db.ts';
import { merging, type Here, type Merging } from './shelf.ts';

/** A cut that starts here stands for a document so large that working out its id throws. */
const NO_ID_AT = 7.5;

vi.mock('../core/naming.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../core/naming.ts')>();
  return {
    ...actual,
    documentId: (document: FlakeDocument) => {
      if (JSON.stringify(document).includes(`[${NO_ID_AT},`)) throw new RangeError('too long');
      return actual.documentId(document);
    },
  };
});

const SAVED_AT = 1_800_000_000_000;

const snip = (x: number): CutSource => ({
  tool: 'scissors',
  closed: false,
  points: [
    [x, -0.05],
    [x + 0.125, 0.125],
    [x + 0.25, -0.05],
  ],
  keep: 0,
});
const [a, b, c, d] = [snip(0.125), snip(0.25), snip(0.375), snip(0.5)] as const;
const doc = (...cuts: CutSource[]): FlakeDocument =>
  validateDocument({ version: 1, n: 6, cuts }) as FlakeDocument;
const idOf = (...cuts: CutSource[]) => documentId(doc(...cuts));

const flake = (
  cuts: CutSource[],
  createdAt: number,
  more: Partial<ShelfFlake> = {},
): ShelfFlake => {
  const document = doc(...cuts);
  const { name, number } = nameOf(document);
  return { id: documentId(document), doc: document, name, number, createdAt, thumb: null, ...more };
};
const folded = (cuts: CutSource[], redo: CutSource[] = [], more: Partial<ShelfFlake> = {}) =>
  flake(cuts, 50, { folded: true, redo: doc(...redo).cuts, ...more });

const workOf = (cuts: CutSource[], redo: CutSource[] = []): WorkRecord => ({
  doc: doc(...cuts),
  redo: doc(...redo).cuts,
});

const here = (
  flakes: ShelfFlake[] = [],
  { highest = 0, table = null, broken = [] }: Partial<Here> & { broken?: string[] } = {},
): Here => ({
  find: (id) => (broken.includes(id) ? null : flakes.find((known) => known.id === id)),
  numbers: new Map(flakes.flatMap(({ ordinal, id }) => (ordinal ? [[ordinal, id] as const] : []))),
  highest,
  table,
});
const copy = (flakes: ShelfFlake[], highest = 0, table: WorkRecord | null = null) => ({
  flakes,
  highest,
  table,
  savedAt: SAVED_AT,
});
const nothing: Omit<Merging, 'here' | 'highest'> = {
  add: [],
  unfold: [],
  settle: [],
  came: 0,
  refused: 0,
};
const numbersOf = ({ add }: Merging) => add.map(({ ordinal }) => ordinal);

describe('merging a copy: what is here stays', () => {
  it('brings everything into an empty device as it was, numbers and gaps too', () => {
    const flakes = [
      flake([a], 10, { ordinal: 2 }),
      flake([b], 20, { ordinal: 5 }),
      flake([c], 30, { variantOf: 5 }),
      folded([a, b], [c]),
    ];
    const result = merging(copy(flakes, 7), here());
    expect(result).toEqual({ ...nothing, add: flakes, highest: 7, came: 4, here: 0 });
  });

  it('writes nothing the second time, whatever the numbers', () => {
    const mine = [flake([a], 5, { ordinal: 1 })];
    const theirs = copy(
      [flake([b], 10, { ordinal: 1 }), flake([c], 20, { variantOf: 1 }), folded([d], [a])],
      3,
      { doc: doc(a, b), redo: doc(c).cuts },
    );
    const first = merging(theirs, here(mine, { highest: 1 }));
    expect(first.add).toHaveLength(4);
    const again = merging(theirs, here([...mine, ...first.add], { highest: first.highest }));
    expect(again).toEqual({ ...nothing, highest: first.highest, here: 4 });
  });

  it('leaves a snowflake that is here alone, with its own number and date', () => {
    const result = merging(
      copy([flake([a], 10, { ordinal: 9 })], 9),
      here([flake([a], 99, { ordinal: 1 })], { highest: 1 }),
    );
    expect(result).toEqual({ ...nothing, highest: 9, here: 1 });
  });

  it('leaves a snowflake that is here alone when the copy has its paper still folded', () => {
    const result = merging(copy([folded([a])]), here([flake([a], 1, { ordinal: 1 })]));
    expect(result).toEqual({ ...nothing, highest: 1, here: 1 });
  });

  it('counts a paper whose place a damaged record has, and writes nothing there', () => {
    const result = merging(
      copy([flake([a], 1, { ordinal: 1 }), flake([b], 2, { ordinal: 2 })], 2),
      here([], { broken: [idOf(a)] }),
    );
    expect(result.add.map(({ id }) => id)).toEqual([idOf(b)]);
    expect(result).toMatchObject({ came: 1, here: 0, refused: 1 });
  });

  it('lets a paper that has no id cost no other', () => {
    const endless: CutSource = {
      ...a,
      points: [
        [NO_ID_AT, 0],
        [0.5, 0.5],
        [0.25, 0.25],
      ],
    } as CutSource;
    const result = merging(
      copy([folded([a], [endless]), flake([b], 2, { ordinal: 2 })], 2, {
        doc: doc(endless),
        redo: [],
      }),
      here([folded([a])]),
    );
    expect(result.add.map(({ id }) => id)).toEqual([idOf(b)]);
    expect(result).toMatchObject({ came: 1, here: 0, refused: 2 });
  });

  it('takes a paper that is here from the tab that was still cutting it, and changes nothing else', () => {
    const result = merging(copy([folded([a])]), here([folded([a], [], { draft: 'tab' })]));
    expect(result).toEqual({ ...nothing, settle: [idOf(a)], highest: 0, here: 1 });
  });

  it('never hands on a draft', () => {
    const result = merging(copy([folded([a], [], { draft: 'tab' })]), here());
    expect(result.add).toEqual([folded([a])]);
  });
});

describe('merging a copy: a paper folded here and unfolded there', () => {
  it('makes it that snowflake, with its number and the undone cuts from here', () => {
    const result = merging(
      copy([flake([a], 10, { ordinal: 4 })], 4),
      here([folded([a], [b], { draft: 'tab' })], { highest: 2 }),
    );
    const unfolded = flake([a], 10, { ordinal: 4, redo: doc(b).cuts });
    expect(result).toEqual({ ...nothing, unfold: [unfolded], highest: 4, came: 1, here: 0 });
  });

  it('gives it the next number where another has its own', () => {
    const result = merging(
      copy([flake([a], 10, { ordinal: 1 })], 1),
      here([folded([a]), flake([b], 5, { ordinal: 1 })], { highest: 1 }),
    );
    expect(result.unfold[0]!.ordinal).toBe(2);
    expect(result.highest).toBe(2);
  });
});

describe('merging a copy: undone cuts', () => {
  it('is content when the record here has them, or more', () => {
    // The next to redo is last: here c, then b; in the copy c only.
    const result = merging(copy([folded([a], [c])]), here([folded([a], [b, c])]));
    expect(result).toEqual({ ...nothing, highest: 0, here: 1 });
  });

  it.each([
    ['a folded paper', folded([a], [])],
    ['a folded paper that has others', folded([a], [d])],
    ['a snowflake', flake([a], 1, { ordinal: 1 })],
  ])('brings those that %s here lacks as a paper of their own', (_, known) => {
    const result = merging(copy([folded([a], [b, c])]), here([known]));
    expect(result.add).toEqual([folded([a, c], [b])]);
    expect(result).toMatchObject({ unfold: [], settle: [], came: 1, here: 0 });
  });

  it('goes on to the next where that paper is here too, with others', () => {
    const result = merging(
      copy([folded([a], [b, c])]),
      here([folded([a]), flake([a, c], 1, { ordinal: 1 })]),
    );
    expect(result.add).toEqual([folded([a, c, b])]);
  });

  it('finds the paper they lead to unfolded later in the same copy', () => {
    const result = merging(
      copy([folded([a], [b]), flake([a, b], 9, { ordinal: 1 })], 1),
      here([folded([a])]),
    );
    expect(result.add).toEqual([flake([a, b], 9, { ordinal: 1 })]);
    expect(result).toMatchObject({ came: 1, here: 1 });
  });
});

describe('merging a copy: the paper on the table', () => {
  it('comes in folded, dated by the copy', () => {
    const result = merging(copy([], 0, workOf([a], [b])), here());
    expect(result.add).toEqual([folded([a], [b], { createdAt: SAVED_AT })]);
  });

  it('comes in with its first cut made again when all were undone, and not without cuts', () => {
    expect(merging(copy([], 0, workOf([], [b, a])), here()).add).toEqual([
      folded([a], [b], { createdAt: SAVED_AT }),
    ]);
    expect(merging(copy([], 0, workOf([])), here())).toEqual({ ...nothing, highest: 0, here: 0 });
  });

  it('is not put among the saved ones when it is on the table here', () => {
    const same = workOf([a], [b]);
    expect(merging(copy([], 0, same), here([], { table: same }))).toEqual({
      ...nothing,
      highest: 0,
      here: 1,
    });
  });

  it('is put among the saved ones when the table here has it with every cut undone', () => {
    // Such a sheet is not put away when another takes its place, so the table does not hold it.
    const undone = workOf([], [b, a]);
    for (const theirs of [undone, workOf([a], [b]), workOf([a])]) {
      const result = merging(copy([], 0, theirs), here([], { table: undone }));
      expect(result.add).toEqual([
        folded([a], theirs.redo.length > 0 || theirs === undone ? [b] : [], {
          createdAt: SAVED_AT,
        }),
      ]);
      expect(result).toMatchObject({ came: 1, here: 0 });
    }
    // Opened again, it is here.
    const again = merging(copy([], 0, undone), here([folded([a], [b])], { table: undone }));
    expect(again).toMatchObject({ add: [], came: 0, here: 1 });
  });

  it('brings the undone cuts the table here lacks under an id the table will not take away', () => {
    const result = merging(copy([], 0, workOf([a], [b])), here([], { table: workOf([a], [c]) }));
    expect(result.add).toEqual([folded([a, b], [], { createdAt: SAVED_AT })]);
  });

  it('leaves a snowflake in the copy a snowflake, though its paper is on the table here', () => {
    const result = merging(
      copy([flake([a], 1, { ordinal: 1 })], 1),
      here([], { table: workOf([a]) }),
    );
    expect(result.add).toEqual([flake([a], 1, { ordinal: 1 })]);
  });

  it('is the snowflake when the copy has it unfolded as well', () => {
    const result = merging(copy([flake([a], 1, { ordinal: 1 })], 1, workOf([a])), here());
    expect(result.add).toEqual([flake([a], 1, { ordinal: 1 })]);
    expect(result).toMatchObject({ came: 1, here: 1 });
  });

  it('makes up a folded sheet without cuts in the same way', () => {
    expect(merging(copy([folded([], [b, a])]), here()).add).toEqual([folded([a], [b])]);
    expect(merging(copy([folded([])]), here()).add).toEqual([]);
  });
});

describe('merging a copy: the numbers', () => {
  it('gives the 5th of the copy the next number where there is a 5th here', () => {
    const result = merging(
      copy([flake([a], 10, { ordinal: 5 }), flake([b], 20, { ordinal: 6 })], 6),
      here([flake([c], 15, { ordinal: 5 })], { highest: 5 }),
    );
    expect(numbersOf(result)).toEqual([7, 6]);
    expect(result.highest).toBe(7);
  });

  it('gives new numbers oldest first, after the highest of both', () => {
    const mine = [1, 2, 3].map((n) => flake([snip(0.5 + n / 16)], n, { ordinal: n }));
    const theirs = [
      flake([a], 30, { ordinal: 1 }),
      flake([b], 10, { ordinal: 2 }),
      flake([c], 20, { ordinal: 3 }),
    ];
    const result = merging(copy(theirs, 3), here(mine, { highest: 8 }));
    expect(numbersOf(result)).toEqual([11, 9, 10]);
    expect(result.highest).toBe(11);
  });

  it('lets the older of two with one number in the copy keep it, and numbers one without', () => {
    const result = merging(
      copy([flake([a], 30, { ordinal: 4 }), flake([b], 10, { ordinal: 4 }), flake([c], 20)]),
      here(),
    );
    expect(numbersOf(result)).toEqual([6, 4, 5]);
  });

  it('counts numbers above the highest that was stored, on either side', () => {
    const result = merging(
      copy([flake([a], 1, { ordinal: 3 }), flake([b], 2, { ordinal: 20 })], 1),
      here([flake([c], 1, { ordinal: 3 })], { highest: 0 }),
    );
    expect(numbersOf(result)).toEqual([21, 20]);
  });

  it('gives none to a folded paper or an order, whatever the file says', () => {
    const result = merging(
      copy([folded([a], [], { ordinal: 1 }), flake([b], 1, { ordinal: 1, variantOf: null })]),
      here(),
    );
    expect(result.add).toEqual([folded([a]), flake([b], 1, { variantOf: null })]);
    expect(result.highest).toBe(0);
  });

  it('keeps the number of a snowflake just deleted here for it, and for no other', () => {
    const deleted: Here = { ...here([], { highest: 1 }), numbers: new Map([[1, idOf(a)]]) };
    expect(numbersOf(merging(copy([flake([a], 1, { ordinal: 1 })]), deleted))).toEqual([1]);
    expect(numbersOf(merging(copy([flake([b], 1, { ordinal: 1 })]), deleted))).toEqual([2]);
  });

  it('has an order follow the snowflake it is of', () => {
    const order = (cut: CutSource, variantOf: number | null) => flake([a, cut], 99, { variantOf });
    const result = merging(
      copy(
        [
          order(b, 1),
          order(c, 2),
          order(d, 3),
          flake([a], 1, { ordinal: 1 }),
          flake([b], 2, { ordinal: 2 }),
        ],
        3,
      ),
      // The copy's 1st meets another 1st; its 2nd is here as the 4th; its 3rd was deleted there.
      here([flake([c], 1, { ordinal: 1 }), flake([b], 9, { ordinal: 4 })], { highest: 4 }),
    );
    expect(result.add.map(({ ordinal, variantOf }) => ordinal ?? variantOf)).toEqual([
      5,
      4,
      null,
      5,
    ]);
  });
});
