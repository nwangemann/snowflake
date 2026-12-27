import { describe, expect, it, vi } from 'vitest';
import stored100 from '../../e2e/stored/first-release.json?raw';
import stored110 from '../../e2e/stored/1.1.0.json?raw';
import stored120 from '../../e2e/stored/1.2.0.json?raw';
import copy120 from '../../e2e/stored/copy-1.2.0.json?raw';
import {
  replayDocument,
  SHARE_LIMITS,
  validateDocument,
  type CutSource,
  type FlakeDocument,
} from '../core/document.ts';
import { documentId, nameOf } from '../core/naming.ts';
import { shapeSource } from '../core/shapes.ts';
import {
  COPY_KIND,
  COPY_LIMITS,
  COPY_VERSION,
  readCopy,
  readCopyFile,
  writeCopy,
  type Held,
  type OpenedCopy,
} from './copyFile.ts';
import { toFlake, toRecord, type ShelfFlake } from './db.ts';

/** A cut that starts here stands for a document so large that working out its id throws. */
const NO_ID_AT = 7.5;

vi.mock('../core/naming.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../core/naming.ts')>();
  return {
    ...actual,
    documentId: (document: FlakeDocument) => {
      const large = document.cuts.some(
        (cut) => cut.tool === 'scissors' && cut.points[0]?.[0] === NO_ID_AT,
      );
      if (large) throw new RangeError('Invalid array length');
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
    [x + 0.1, 0.1],
    [x + 0.15, -0.05],
  ],
  keep: 0,
});
const doc = (...cuts: CutSource[]): FlakeDocument =>
  validateDocument({ version: 1, n: 6, cuts }) as FlakeDocument;
const record = (document: FlakeDocument, more: Partial<ShelfFlake> = {}): ShelfFlake => ({
  id: documentId(document),
  doc: document,
  name: nameOf(document).name,
  number: nameOf(document).number,
  createdAt: 1000,
  thumb: new Uint8Array([1, 2, 3]).buffer,
  ...more,
});
const nothing: Held = { flakes: [], table: undefined, aside: [], highest: undefined };

const copyOf = (held: Partial<Held>): string => writeCopy({ ...nothing, ...held }, SAVED_AT) ?? '';
function opened(text: string): OpenedCopy {
  const read = readCopy(text);
  if (read.is !== 'copy') throw new Error(`the copy is ${read.is}`);
  return read;
}
/** A file as somebody else might write it. */
const file = (fields: object): string =>
  JSON.stringify({ kind: COPY_KIND, version: COPY_VERSION, savedAt: SAVED_AT, ...fields });

/** A paper's fingerprint, as `paperOf` in `e2e/stored/device.ts` takes it. */
async function fingerprint(document: FlakeDocument): Promise<string> {
  const paper = JSON.stringify(replayDocument(document).papers.at(-1));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(paper));
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** A document of a later release: an engine this one does not have. */
const later = { version: 2, n: 6, cuts: [snip(0.2)] };

describe('a copy of what the releases left on a device', () => {
  for (const [release, text] of [
    ['1.0.0', stored100],
    ['1.1.0', stored110],
    ['1.2.0', stored120],
  ] as const) {
    const device = JSON.parse(text) as {
      work: Record<string, unknown>;
      flakes: { id: string; thumb: { base64: string } | null }[];
    };
    const flakes = device.flakes.map((flake) => ({
      ...flake,
      thumb: flake.thumb && new TextEncoder().encode(flake.thumb.base64).buffer,
    }));
    const { current, highest, rescue } = device.work;

    it(`brings back everything of ${release}, without the pictures`, () => {
      const copy = opened(copyOf({ flakes, table: current, aside: [rescue], highest }));
      const expected = flakes.map((flake) => {
        const known = toFlake(flake) as ShelfFlake;
        const { draft: _, ...kept } = known;
        return { ...kept, thumb: null };
      });
      expect(expected.length).toBe(10);
      expect(copy.flakes).toEqual(expected);
      expect(copy.table).toEqual(toRecord(current));
      expect(copy.highest).toBe(highest);
      // What was put aside there is the work of a later release.
      expect(copy).toMatchObject({ unread: 1, newer: 1 });
    });

    it(`gives the same papers as ${release} had`, () => {
      const copy = opened(copyOf({ flakes, table: current }));
      for (const [i, flake] of copy.flakes.entries())
        expect(replayDocument(flake.doc).papers.at(-1)).toEqual(
          replayDocument((toFlake(flakes[i]) as ShelfFlake).doc).papers.at(-1),
        );
    });
  }
});

// The file a visitor of that release has in a folder, and what the device it is of had stored. Neither
// is written by the code under test: one that fails here is a copy that would no longer open.
describe('a copy that a release wrote', () => {
  for (const [release, stored, text] of [['1.2.0', stored120, copy120]] as const) {
    const device = JSON.parse(stored) as {
      work: { current: { doc: FlakeDocument; redo: CutSource[] }; highest: number };
      flakes: (ShelfFlake & { draft?: string })[];
      papers: Record<string, string>;
    };

    it(`of ${release} opens with every snowflake, number and date`, () => {
      const copy = opened(text);
      const expected = device.flakes.map((flake) => {
        const { draft: _, ...kept } = flake;
        return { ...kept, thumb: null };
      });
      expect(expected.length).toBe(10);
      expect(copy.flakes).toEqual(expected);
      expect(copy.table).toEqual(device.work.current);
      expect(copy.highest).toBe(device.work.highest);
      expect(copy.savedAt).toBe((JSON.parse(text) as { savedAt: number }).savedAt);
      expect(copy.savedAt).toBeGreaterThan(Math.max(...expected.map((flake) => flake.createdAt)));
      // What was put aside there is the work of a later release.
      expect(copy).toMatchObject({ partial: [], unread: 1, lacking: 0, newer: 1 });
    });

    it(`of ${release} gives the papers it had`, async () => {
      const copy = opened(text);
      const papers: Record<string, string> = {};
      for (const { id, doc: document } of [...copy.flakes, { ...copy.table!, id: 'table' }])
        papers[id] = await fingerprint(document);
      expect(papers).toEqual(device.papers);
    });
  }
});

describe('writing a copy', () => {
  it('holds a snowflake that is too large for a link', () => {
    const points = Array.from({ length: SHARE_LIMITS.points + 1 }, (_, i): [number, number] => [
      0.3 + (i % 100) / 400,
      i / 20000,
    ]);
    const large = [
      doc(...Array.from({ length: SHARE_LIMITS.cuts + 1 }, (_, i) => snip(i / 1000))),
      doc({ tool: 'scissors', closed: false, points, keep: 0 }),
    ];
    for (const document of large) expect(validateDocument(document, SHARE_LIMITS)).toBeNull();
    const copy = opened(copyOf({ flakes: large.map((document) => record(document)) }));
    expect(copy.flakes.map((flake) => flake.doc)).toEqual(large);
    expect(copy.unread).toBe(0);
  });

  it('keeps the date, the number, the mark of another order, and undone cuts', () => {
    const flakes = [
      record(doc(snip(0.1)), { ordinal: 4 }),
      record(doc(snip(0.2)), { variantOf: 4 }),
      record(doc(snip(0.3)), { variantOf: null }),
      record(doc(snip(0.4)), { folded: true, redo: [snip(0.5)], createdAt: 7 }),
    ];
    const held = { flakes, table: { doc: doc(snip(0.6)), redo: [snip(0.7)] }, highest: 9 };
    const copy = opened(copyOf(held));
    expect(copy.flakes).toEqual(flakes.map((f) => ({ ...toFlake(f), thumb: null })));
    expect(copy.table).toEqual(toRecord(held.table));
    expect(copy.highest).toBe(9);
  });

  it("takes another tab's draft as a folded paper", () => {
    const [flake] = opened(
      copyOf({ flakes: [record(doc(snip(0.1)), { folded: true, redo: [], draft: 'tab' })] }),
    ).flakes;
    expect(flake).toMatchObject({ folded: true });
    expect(flake).not.toHaveProperty('draft');
  });

  it('brings work that was put aside back as a folded paper, dated by the copy', () => {
    const work = { doc: doc(snip(0.1)), redo: [snip(0.2)] };
    const copy = opened(copyOf({ aside: [work, { doc: doc(), redo: [] }] }));
    expect(copy.flakes).toHaveLength(1);
    expect(copy.flakes[0]).toMatchObject({
      ...toRecord(work),
      id: documentId(work.doc),
      folded: true,
      createdAt: SAVED_AT,
    });
  });

  it('has a paper that was put aside and saved as well only once, as the snowflake', () => {
    const paper = doc(snip(0.1));
    const copy = opened(
      copyOf({ flakes: [record(paper, { ordinal: 2 })], aside: [{ doc: paper, redo: [] }] }),
    );
    expect(copy.flakes).toHaveLength(1);
    expect(copy.flakes[0]).toMatchObject({ ordinal: 2 });
    expect(copy.flakes[0]).not.toHaveProperty('folded');
  });

  it('carries what cannot be read as it is stored, and brings back none of it', () => {
    const broken = { id: 'x', doc: { version: 1, n: 6, cuts: 'none' }, createdAt: 5 };
    const text = copyOf({
      flakes: [record(doc(snip(0.1))), broken],
      table: { doc: later, redo: [] },
      aside: ['words', null],
    });
    expect((JSON.parse(text) as { unread: unknown }).unread).toEqual([
      { from: 'flakes', value: broken },
      { from: 'table', value: { doc: later, redo: [] } },
      { from: 'aside', value: 'words' },
      { from: 'aside', value: null },
    ]);
    const copy = opened(text);
    expect(copy.flakes).toHaveLength(1);
    expect(copy).toMatchObject({ table: null, unread: 4, newer: 1 });
  });

  it('carries undone cuts that cannot be read beside the cuts that can', () => {
    const redo = [{ tool: 'glue' }];
    const flake = { ...record(doc(snip(0.1)), { folded: true }), redo };
    const text = copyOf({ flakes: [flake] });
    expect((JSON.parse(text) as { flakes: unknown[] }).flakes[0]).toMatchObject({ redo });
    expect(opened(text)).toMatchObject({
      unread: 1,
      newer: 1,
      partial: [flake.id],
      flakes: [{ folded: true, redo: [] }],
    });
  });

  it('brings in the undone cuts that come before one it cannot read, and says that some lack', () => {
    const paper = record(doc(snip(0.1)), { folded: true });
    const redo = [snip(0.2), { tool: 'glue' }, snip(0.3), snip(0.4)];
    const whole = record(doc(snip(0.5)), { folded: true, redo: [snip(0.6)] });
    const copy = opened(copyOf({ flakes: [{ ...paper, redo }, whole] }));
    // The last in the list is redone first.
    expect(copy.flakes[0]?.redo).toEqual(doc(snip(0.3), snip(0.4)).cuts);
    expect(copy).toMatchObject({ partial: [paper.id], unread: 1, newer: 1 });
    const damaged = { ...paper, redo: [snip(0.2), { tool: 'stamp' }] };
    expect(opened(copyOf({ flakes: [damaged] }))).toMatchObject({
      partial: [paper.id],
      unread: 1,
      newer: 0,
    });
    expect(opened(copyOf({ flakes: [whole] })).partial).toEqual([]);
  });

  it('brings work with every cut undone back with the first of them made again', () => {
    const redo = doc(snip(0.3), snip(0.2), snip(0.1)).cuts;
    const copy = opened(copyOf({ aside: [{ doc: doc(), redo }] }));
    expect(copy.flakes).toHaveLength(1);
    expect(copy.flakes[0]).toMatchObject({
      doc: doc(snip(0.1)),
      redo: redo.slice(0, 2),
      folded: true,
    });
    expect(copy.unread).toBe(0);
  });

  it('makes cuts again up to the first after a starting shape, and brings in no bare sheet', () => {
    const round = shapeSource(6, 'round') as CutSource;
    const undone = { doc: doc(), redo: doc(snip(0.1), round).cuts };
    const bare = { doc: doc(), redo: doc(round).cuts };
    const copy = opened(copyOf({ aside: [undone, bare] }));
    expect(copy.flakes.map((flake) => flake.doc)).toEqual([doc(round, snip(0.1))]);
  });

  it('gives a saved snowflake the undone cuts of the same paper put aside', () => {
    const paper = doc(snip(0.1));
    const redo = doc(snip(0.3), snip(0.2)).cuts;
    const saved = record(paper, { ordinal: 2 });
    const aside = [
      { doc: paper, redo },
      { doc: paper, redo: redo.slice(1) },
    ];
    for (const works of [aside, aside.toReversed()]) {
      const copy = opened(copyOf({ flakes: [saved], aside: works }));
      expect(copy.flakes).toEqual([{ ...saved, thumb: null, redo }]);
    }
  });

  it('keeps both where one paper was put aside with undone cuts of two kinds', () => {
    const paper = doc(snip(0.1));
    const works = [snip(0.2), snip(0.3), snip(0.4)].map((cut) => ({
      doc: paper,
      redo: doc(snip(0.5), cut).cuts,
    }));
    const copy = opened(copyOf({ aside: works }));
    const undone = doc(snip(0.5)).cuts;
    expect(copy.flakes.map(({ doc: made, redo }) => ({ made, redo }))).toEqual([
      { made: paper, redo: works[0]?.redo },
      { made: doc(snip(0.1), snip(0.3)), redo: undone },
      { made: doc(snip(0.1), snip(0.4)), redo: undone },
    ]);
  });

  it('writes the rest when a stored value cannot be written at all', () => {
    const round: Record<string, unknown> = { doc: 1n };
    round.self = round;
    const copy = opened(copyOf({ flakes: [round, record(doc(snip(0.1)))] }));
    expect(copy.flakes).toHaveLength(1);
    expect(copy.unread).toBe(1);
  });

  it('is plain ASCII, whatever is in it', () => {
    const words = 'снежинка ❄️ 🎐';
    const text = copyOf({ aside: [words] });
    expect(new TextEncoder().encode(text)).toHaveLength(text.length);
    expect((JSON.parse(text) as { unread: unknown[] }).unread).toEqual([
      { from: 'aside', value: words },
    ]);
  });

  it('writes no file that a page would refuse for its size', () => {
    const aside = Array.from({ length: COPY_LIMITS.records + 1 }, () => null);
    expect(writeCopy({ ...nothing, aside }, SAVED_AT)).toBeNull();
    const text = copyOf({ aside: aside.slice(1) });
    expect(opened(text).unread).toBe(COPY_LIMITS.records);
  });
});

/** A cut from the middle of the sheet to a point `at` along its edge. */
const far = (at: number): CutSource => ({
  ...(snip(0.1) as CutSource & { tool: 'scissors' }),
  points: [
    [0, 0],
    [at, 0],
  ],
});
const documentOf = (cut: unknown) => ({ version: 1, n: 6, cuts: [cut] });

describe('reading a file', () => {
  const good = { doc: doc(snip(0.1)), createdAt: 5 };

  it('says that a file is no copy, or damaged', () => {
    const whole = copyOf({ flakes: [record(doc(snip(0.1)))] });
    const files = [
      '',
      'hello',
      'null',
      '[]',
      '{}',
      whole.slice(0, -1),
      '['.repeat(200_000),
      file({ kind: 'recipes' }),
      file({ version: 0 }),
      file({ version: '1' }),
      file({ version: 1.5 }),
      file({ flakes: {} }),
      file({ aside: 'none' }),
      file({ unread: null }),
    ];
    for (const text of files) expect(readCopy(text)).toEqual({ is: 'broken' });
  });

  it('says that a file of a newer release is newer, whatever else is in it', () => {
    expect(readCopy(file({ version: COPY_VERSION + 1, flakes: 'packed' }))).toEqual({
      is: 'newer',
    });
  });

  it('passes over fields it does not know, and lists that are left out', () => {
    const copy = opened(file({ flakes: [{ ...good, initials: 'AB' }], weather: 'snow' }));
    expect(copy.flakes).toEqual([
      { ...record(good.doc), createdAt: 5, thumb: null } satisfies ShelfFlake,
    ]);
    expect(copy).toMatchObject({ table: null, highest: 0, unread: 0 });
  });

  it('skips and counts a bad record, and keeps the others', () => {
    const bad = [
      null,
      7,
      [],
      {},
      { ...good, doc: { ...good.doc, n: 7 } },
      { ...good, doc: { ...good.doc, cuts: [{ ...snip(0.1), points: [[0, 1e300]] }] } },
      { ...good, doc: later },
    ];
    const copy = opened(file({ flakes: [...bad, good], table: 'gone' }));
    expect(copy.flakes).toHaveLength(1);
    expect(copy).toMatchObject({ table: null, unread: bad.length + 1, newer: 1 });
  });

  it('counts a record that no id can be worked out for, and keeps the others', () => {
    const large = doc(snip(NO_ID_AT));
    const paper = doc(snip(0.2));
    const copy = opened(
      file({
        flakes: [{ ...good, doc: large }, good],
        table: { doc: large, redo: [] },
        aside: [
          { doc: large, redo: [] },
          { doc: paper, redo: doc(snip(0.3)).cuts },
          // The same paper, whose next undone cut would have to be made again.
          { doc: paper, redo: large.cuts },
        ],
      }),
    );
    expect(copy.flakes.map(({ doc: made, redo }) => ({ made, redo }))).toEqual([
      { made: good.doc, redo: undefined },
      { made: paper, redo: doc(snip(0.3)).cuts },
    ]);
    expect(copy).toMatchObject({ table: null, unread: 4, newer: 0, partial: [] });
  });

  it('refuses lengths and angles without end, also among undone cuts', () => {
    const turned = {
      tool: 'stamp',
      placement: { stamp: 'heart', x: 0.4, y: 0.1, size: 0.1, stretch: 1, rotation: 1e308 },
      keep: 0,
    };
    const copy = opened(
      file({
        flakes: [
          { doc: documentOf(far(1e308)) },
          { doc: documentOf(far(1e9)) },
          { doc: documentOf(turned) },
        ],
        table: { doc: good.doc, redo: [far(1e308)] },
      }),
    );
    expect(copy).toMatchObject({ flakes: [], table: null, unread: 4 });
  });

  it('works the id, the name and the number out again', () => {
    const [flake] = opened(
      file({ flakes: [{ ...good, id: 'mine', name: 'Rude Word', number: -1, thumb: 'x' }] }),
    ).flakes;
    expect(flake).toEqual({ ...record(good.doc), createdAt: 5, thumb: null });
  });

  it('drops a date or a number that would do harm, and keeps the snowflake', () => {
    const copy = opened(
      file({
        highest: Number.MAX_SAFE_INTEGER,
        flakes: [
          { doc: doc(snip(0.1)), createdAt: 1e300, ordinal: Number.MAX_SAFE_INTEGER },
          { doc: doc(snip(0.2)), createdAt: 'May', variantOf: 1e300 },
        ],
      }),
    );
    expect(copy.highest).toBe(0);
    expect(copy.flakes[0]).toMatchObject({ createdAt: SAVED_AT });
    expect(copy.flakes[0]).not.toHaveProperty('ordinal');
    expect(copy.flakes[1]).toMatchObject({ createdAt: SAVED_AT, variantOf: null });
  });

  it('brings a document in once, unfolded if it is so anywhere', () => {
    const copy = opened(file({ flakes: [{ ...good, folded: true }, good, good] }));
    expect(copy.flakes).toHaveLength(1);
    expect(copy.flakes[0]).not.toHaveProperty('folded');
  });

  it('brings in what the page that wrote it could not read and this one can', () => {
    const work = { doc: doc(snip(0.2)), redo: [] };
    const unread = [
      { from: 'flakes', value: good },
      { from: 'table', value: work },
      { from: 'aside', value: { ...work, doc: doc(snip(0.3)) } },
      { from: 'elsewhere', value: good },
      'nothing',
    ];
    const copy = opened(file({ unread }));
    expect(copy.flakes.map((flake) => flake.folded)).toEqual([undefined, true]);
    expect(copy.table).toEqual(toRecord(work));
    expect(copy.unread).toBe(2);
  });

  it('refuses a file with too many records', () => {
    const flakes = Array.from({ length: COPY_LIMITS.records + 1 }, () => 0);
    expect(readCopy(file({ flakes }))).toEqual({ is: 'large' });
  });

  it('refuses a file that is too large without loading it', async () => {
    const slice = vi.fn<() => Blob>();
    const large = { size: COPY_LIMITS.bytes + 1, slice } as unknown as Blob;
    expect(await readCopyFile(large)).toEqual({ is: 'large' });
    expect(slice).not.toHaveBeenCalled();
  });

  it('reads a chosen file, also one an editor put a mark in front of', async () => {
    const text = copyOf({ flakes: [record(doc(snip(0.1)))] });
    for (const parts of [[text], ['\uFEFF', text]])
      expect(await readCopyFile(new Blob(parts))).toEqual(readCopy(text));
  });

  it('reads a file larger than one part, cut inside a letter as well', async () => {
    const start = `{"kind":"${COPY_KIND}","version":1,"note":"`;
    const text = `${start}${'x'.repeat(32_000_000 - start.length - 1)}❄${'"}'}`;
    expect(await readCopyFile(new Blob([text]))).toMatchObject({ is: 'copy', unread: 0 });
  });

  it('does not call a file broken that the browser could not read', async () => {
    const part = { arrayBuffer: () => Promise.reject(new Error('gone')) };
    const gone = { size: 1, slice: () => part } as unknown as Blob;
    expect(await readCopyFile(gone)).toEqual({ is: 'failed' });
  });

  it('tells a file that has gone, whose size is 0, from an empty one', async () => {
    const gone = {
      size: 0,
      slice: () => new Blob([]),
      arrayBuffer: () => Promise.reject(new Error('NotFoundError')),
    } as unknown as Blob;
    expect(await readCopyFile(gone)).toEqual({ is: 'failed' });
    expect(await readCopyFile(new Blob([]))).toEqual({ is: 'broken' });
  });
});
