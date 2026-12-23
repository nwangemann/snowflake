import { describe, expect, it } from 'vitest';
import { LINK_FIXTURES } from './codec.fixtures.ts';
import {
  decode,
  decodeBytes,
  documentBytes,
  encode,
  encodeBytes,
  fromBase64url,
  toBase64url,
} from './codec.ts';
import {
  QUANT,
  replayDocument,
  validateCuts,
  validateDocument,
  type CutSource,
  type FlakeDocument,
} from './document.ts';
import { MOTIFS, PATTERN } from './patterns.ts';
import { STARTING_SHAPES, shapeSource, startingShape } from './shapes.ts';
import { STAMP_IDS, STAMP_LIMITS } from './stamps.ts';
import type { SymmetryOrder } from './symmetry.ts';

const cuts: CutSource[] = [
  {
    tool: 'scissors',
    closed: false,
    points: [
      [0.31234567, -0.02],
      [0.4123457, 0.1111111],
      [0.5234567, 0.2],
    ],
    keep: 0,
  },
  {
    tool: 'scissors',
    closed: true,
    points: [
      [0.6, 0.05],
      [0.7, 0.05],
      [0.65, 0.12],
    ],
    keep: 1,
  },
  {
    tool: 'stamp',
    placement: {
      stamp: 'heart',
      x: 0.7012345,
      y: 0.1123456,
      size: 0.1234567,
      stretch: 1.2345678,
      rotation: -0.7654321,
    },
    keep: 0,
  },
  {
    tool: 'stamp',
    placement: { stamp: 'chevron', x: 0.4, y: -0.3, size: 0.2, stretch: 0.5, rotation: 3 },
    keep: 1,
  },
  {
    tool: 'pattern',
    spec: {
      motif: 'ripples',
      density: 0.4567891,
      angle: 7.1234567,
      patches: [
        { shape: 'circle', x: 0.5512345, y: 0.1412345, size: 0.0912345 },
        { shape: 'square', x: 0.42, y: 0.08, size: 0.07 },
      ],
    },
    keep: 0,
  },
];
const doc: FlakeDocument = { version: 1, n: 6, cuts };

/** A raw link from hand-written bytes. */
const raw = (bytes: number[]): string => 'r' + toBase64url(Uint8Array.from(bytes));
/**
 * A valid stamp cut's bytes after its header: heart, x 1, y 1, size 2294 (0.14, zigzag 4588),
 * stretch 256, rotation 0.
 */
const stampBody = [6, 2, 2, 236, 35, 128, 2, 0];

/** A document of one cut. */
const one = (source: CutSource, n: SymmetryOrder = 6): FlakeDocument => ({
  version: 1,
  n,
  cuts: [source],
});
/** A dense `dots` pattern of one square patch. */
const patch = (size: number): CutSource => ({
  tool: 'pattern',
  spec: {
    motif: 'dots',
    density: 1,
    angle: 0,
    patches: [{ shape: 'square', x: 0.5, y: 0.1, size }],
  },
  keep: 0,
});
/** A six-point star stamp. */
const starStamp = (size: number, stretch: number): CutSource => ({
  tool: 'stamp',
  placement: { stamp: 'star6', x: 0.5, y: 0.1, size, stretch, rotation: 0.3 },
  keep: 0,
});

describe('codec', () => {
  it('round-trips a document with every tool, with and without compression', async () => {
    const expected = validateDocument(doc)!;
    for (const compress of [true, false]) {
      const text = await encode(doc, { compress });
      expect(text?.[0]).toBe(compress ? 'z' : 'r');
      const back = await decode(text!);
      expect(back).toEqual(expected);
      expect(replayDocument(back!).papers).toEqual(replayDocument(expected).papers);
      expect(await encode(back!, { compress })).toBe(text);
    }
    expect(decodeBytes(encodeBytes(doc)!)).toEqual(expected);
  });

  it('returns null for malformed input', async () => {
    const good = raw([1, 6, 1, 1, ...stampBody]);
    expect(await decode(good)).not.toBeNull();
    const bad = [
      '',
      'r',
      'x' + good.slice(1),
      good + '!',
      'rA', // a length base64url cannot have
      'zAAAA',
      raw([2, 6, 1, 1, ...stampBody]), // version
      raw([1, 7, 1, 1, ...stampBody]), // order
      raw([1, 6, 2, 1, ...stampBody]), // count says two, one given
      raw([1, 6, 1, 1, ...stampBody, 0]), // trailing byte
      raw([1, 6, 1, 1, 12, ...stampBody.slice(1)]), // stamp index
      raw([1, 6, 1, 3, ...stampBody]), // tool 3
      raw([1, 6, 1, 1 | 16, ...stampBody]), // reserved bit
      raw([1, 6, 1, 1 | 8, ...stampBody]), // closed stamp
      raw([1, 6, 1, 1, ...stampBody.slice(0, -1), 128, 32]), // rotation 4096
      raw([1, 6, 1, 2 | 4, 0, 0, 0, 0]), // pattern kept
      raw([1, 6, 1, 2, 8, 0, 0, 0]), // motif index
      raw([1, 6, 1, 2, 0, 129, 2, 0, 0]), // density 257
      raw([1, 6, 1, 2, 0, 0, 0, 1, 2, 0, 0, 2]), // patch shape
      raw([1, 6, 1, 0, 1, 0, 0]), // one point
      raw([1, 6, 1, 0, 2, 0, 0, 255, 255, 255, 255, 255, 1]), // six-byte varint
    ];
    for (const text of bad) expect(await decode(text), text).toBeNull();
  });

  it('refuses documents past the limits, both ways', async () => {
    const stamp = cuts[2]!;
    const tooMany: FlakeDocument = {
      version: 1,
      n: 6,
      cuts: Array.from({ length: 401 }, () => stamp),
    };
    const longStroke: FlakeDocument = {
      version: 1,
      n: 6,
      cuts: [
        {
          tool: 'scissors',
          closed: false,
          points: Array.from({ length: 4001 }, (): [number, number] => [0.5, 0]),
          keep: 0,
        },
      ],
    };
    const pattern = cuts[4]!;
    if (pattern.tool !== 'pattern') throw new Error('pattern expected');
    const manyPatches: FlakeDocument = {
      version: 1,
      n: 6,
      cuts: [
        {
          ...pattern,
          spec: {
            ...pattern.spec,
            patches: Array.from({ length: 65 }, () => pattern.spec.patches[0]!),
          },
        },
      ],
    };
    for (const d of [tooMany, longStroke, manyPatches]) {
      expect(encodeBytes(d)).toBeNull();
      expect(await encode(d)).toBeNull();
    }
    expect(encodeBytes({ ...tooMany, cuts: tooMany.cuts.slice(1) })).not.toBeNull();
    // the decoder refuses the counts before reading any cut
    expect(decodeBytes(Uint8Array.from([1, 6, 145, 3]))).toBeNull(); // 401 cuts
    expect(decodeBytes(Uint8Array.from([1, 6, 1, 0, 161, 31]))).toBeNull(); // 4001 points
    expect(decodeBytes(Uint8Array.from([1, 6, 1, 2, 0, 0, 0, 65]))).toBeNull(); // 65 patches
  });

  it("refuses patches and stamps outside the tools' limits, saved work and links alike", async () => {
    const orders: SymmetryOrder[] = [3, 4, 5, 6, 8, 12];
    const step = 1 / QUANT.length;
    const ratioStep = 1 / QUANT.ratio;
    const { minSize, maxSize, minStretch, maxStretch } = STAMP_LIMITS;

    // a heavy patch that once froze (size 5, 50) or crashed (size 1000) the tab
    const outside: CutSource[] = [
      patch(5),
      patch(50),
      patch(1000),
      patch(PATTERN.maxPatch + step),
      patch(PATTERN.minPatch - step),
      patch(0),
      starStamp(maxSize + step, 1),
      starStamp(minSize - step, 1),
      starStamp(1000, 1),
      starStamp(0.14, maxStretch + ratioStep),
      starStamp(0.14, minStretch - ratioStep),
      starStamp(0.14, 0),
    ];
    for (const source of outside) {
      const d = one(source);
      expect(validateDocument(d), JSON.stringify(source)).toBeNull();
      expect(validateCuts(d.cuts)).toBeNull();
      expect(encodeBytes(d)).toBeNull();
      expect(await encode(d)).toBeNull();
      const bytes = documentBytes(d);
      expect(decodeBytes(bytes)).toBeNull();
      expect(await decode('r' + toBase64url(bytes))).toBeNull();
    }

    // the largest and smallest the tools allow, at every offered order
    const inside: CutSource[] = [
      patch(PATTERN.maxPatch),
      patch(PATTERN.minPatch),
      starStamp(maxSize, maxStretch),
      starStamp(maxSize, minStretch),
      starStamp(minSize, maxStretch),
      starStamp(minSize, minStretch),
    ];
    for (const n of orders) {
      for (const source of inside) {
        const d = one(source, n);
        const expected = validateDocument(d);
        expect(expected, JSON.stringify(source)).not.toBeNull();
        for (const compress of [true, false]) {
          const back = await decode((await encode(d, { compress }))!);
          expect(back).toEqual(expected);
          expect(replayDocument(back!).papers).toEqual(replayDocument(expected!).papers);
        }
      }
    }
  });

  // Links already sent must open for good: these texts were written by the codec and are never
  // edited. A failure means the format moved under them.
  describe('old links', () => {
    it.each(LINK_FIXTURES.map((f) => [f.key, f] as const))(
      'still reads the link %s',
      async (_key, fixture) => {
        const { document } = fixture;
        // the document is on the grid already: validating it changes nothing
        expect(validateDocument(document)).toEqual(document);
        expect(fixture.raw[0]).toBe('r');
        expect(fixture.deflated[0]).toBe('z');
        expect(await decode(fixture.raw)).toEqual(document);
        expect(await decode(fixture.deflated)).toEqual(document);
        expect(await encode(document, { compress: false })).toBe(fixture.raw);
        expect(toBase64url(documentBytes(document))).toBe(fixture.raw.slice(1));
        expect(startingShape(document)).toBe(fixture.shape);
        if (fixture.shape !== 'plain') {
          expect(document.cuts[0]).toEqual(shapeSource(document.n, fixture.shape));
        }
        expect(replayDocument(document).papers).toHaveLength(document.cuts.length + 1);
      },
    );

    it('covers every tool, starting shape and kind of cut the format has', () => {
      const all = LINK_FIXTURES.flatMap((f) => f.document.cuts);
      for (const tool of ['scissors', 'stamp', 'pattern']) {
        expect(
          all.some((s) => s.tool === tool),
          tool,
        ).toBe(true);
      }
      for (const shape of STARTING_SHAPES) {
        expect(
          LINK_FIXTURES.some((f) => f.shape === shape),
          shape,
        ).toBe(true);
      }
      expect(all.some((s) => s.tool === 'scissors' && s.keep === 1)).toBe(true);
      expect(all.some((s) => s.tool === 'stamp' && s.keep === 1)).toBe(true);
      expect(all.some((s) => s.tool === 'scissors' && s.closed)).toBe(true);
      expect(all.some((s) => s.tool === 'scissors' && !s.closed)).toBe(true);
      expect(all.some((s) => s.tool === 'pattern' && s.spec.patches.length > 2)).toBe(true);
      for (const shape of ['circle', 'square']) {
        expect(
          all.some((s) => s.tool === 'pattern' && s.spec.patches.some((p) => p.shape === shape)),
          shape,
        ).toBe(true);
      }
      expect(new Set(LINK_FIXTURES.map((f) => f.document.n)).size).toBeGreaterThan(3);
      // every stamp outline and every motif is in a link somewhere
      for (const id of STAMP_IDS) {
        expect(
          all.some((s) => s.tool === 'stamp' && s.placement.stamp === id),
          id,
        ).toBe(true);
      }
      for (const motif of MOTIFS) {
        expect(
          all.some((s) => s.tool === 'pattern' && s.spec.motif === motif),
          motif,
        ).toBe(true);
      }
    });

    it('refuses a header whose tool code it does not know', async () => {
      // Tool code 3 has no tool: a link from a later version must fail to open, never open as
      // something else. Byte 3 of a link is its first cut's header.
      for (const fixture of LINK_FIXTURES) {
        const bytes = fromBase64url(fixture.raw.slice(1))!;
        expect(decodeBytes(bytes), fixture.key).not.toBeNull();
        for (const flags of [0, 4, 8, 12]) {
          const changed = Uint8Array.from(bytes);
          changed[3] = 3 | flags;
          expect(decodeBytes(changed), `${fixture.key} ${flags}`).toBeNull();
          expect(await decode('r' + toBase64url(changed))).toBeNull();
        }
      }
      // a lone cut of that code, with nothing or with a stamp's fields after it
      expect(await decode(raw([1, 6, 1, 3]))).toBeNull();
      expect(await decode(raw([1, 6, 1, 3, ...stampBody]))).toBeNull();
    });
  });
});
