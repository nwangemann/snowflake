import { describe, expect, it } from 'vitest';
import { LINK_FIXTURES } from './codec.fixtures.ts';
import {
  CODEC,
  decode,
  decodeBytes,
  decodeLink,
  documentBytes,
  encode,
  encodeBytes,
  fromBase64url,
  toBase64url,
} from './codec.ts';
import {
  DECOR_LATTICES,
  DECOR_PLACES,
  DECOR_STYLE,
  DECOR_STYLES,
  type DecorSpec,
  takesStamp,
  type DecorStyle,
} from './decor.ts';
import {
  QUANT,
  SHARE_LIMITS,
  WORK,
  depthSteps,
  replayDocument,
  replaySteps,
  validateCuts,
  validateDocument,
  workOf,
  workOfCut,
  type CutSource,
  type FlakeDocument,
} from './document.ts';
import { FORMAT_LIMITS } from './formatLimits.ts';
import { MOTIFS, PATTERN } from './patterns.ts';
import { STARTING_SHAPES, shapeSource, startingShape } from './shapes.ts';
import { STAMP_IDS } from './stamps.ts';
import type { SymmetryOrder } from './symmetry.ts';
import { tangleOf } from './tangle.ts';

/** The least and the greatest of a range, in paper units or as a ratio. */
type Ends = [number, number];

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

/** A valid decoration's bytes after its header: beads, rim, amount 128, depth 819 (0.05), no patch. */
const beadsBody = [0, 0, 128, 1, 179, 6, 0];

/** The row of a stamp's place in the style list: the byte a link stores for it. */
const STAMPS = DECOR_STYLES.indexOf('stamps');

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
/** Where a six-point star of a size stands. */
const starPlace = (size: number, stretch = 1) =>
  ({ stamp: 'star6', x: 0.5, y: 0.1, size, stretch, rotation: 0.3 }) as const;
/** A six-point star stamp. */
const starStamp = (size: number, stretch: number): CutSource => ({
  tool: 'stamp',
  placement: starPlace(size, stretch),
  keep: 0,
});

/** The bytes of a document on the grid, whatever its size, and the raw link they make. */
const bytesOf = (d: FlakeDocument): Uint8Array => documentBytes(validateDocument(d)!);
const rawLink = (d: FlakeDocument): string => 'r' + toBase64url(bytesOf(d));

/** One tap of the pattern tool: a round patch of a motif at a density. */
const tap = (motif: (typeof MOTIFS)[number], density: number, size: number): CutSource => ({
  tool: 'pattern',
  spec: { motif, density, angle: 0, patches: [{ shape: 'circle', x: 0.5, y: 0.1, size }] },
  keep: 0,
});
/** The tap as the tool makes it when nothing is changed. */
const usual = (motif: (typeof MOTIFS)[number]): CutSource =>
  tap(motif, PATTERN.defaultDensity, PATTERN.defaultPatch);
/** A decoration of the whole sheet at its style's usual numbers, or with what is given instead. */
const decor = (
  style: DecorStyle,
  spec: Partial<DecorSpec> = {},
): Extract<CutSource, { tool: 'decor' }> => ({
  tool: 'decor',
  spec: {
    style,
    where: DECOR_STYLE[style].places[0]!,
    amount: DECOR_STYLE[style].amount,
    depth: DECOR_STYLE[style].depth[2],
    ...spec,
  },
  keep: 0,
});
/** A window and a notch for the decorations to go round. */
const windowed: CutSource[] = [
  {
    tool: 'scissors',
    closed: true,
    points: [
      [0.42, 0.1],
      [0.6, 0.08],
      [0.58, 0.22],
      [0.46, 0.2],
    ],
    keep: 0,
  },
  { tool: 'stamp', placement: { ...starPlace(0.1), x: 0.78, y: 0.16 }, keep: 0 },
];
/**
 * The styles whose numbers are still free to change: no link fixture wears one, so no paper of
 * theirs is held fast. Every other style is worn by a fixture.
 */
const FREE_STYLES: readonly string[] = [];
/** The edge treatments: each reshapes the rim, so one paper wears one of them at a time. */
const EDGES = DECOR_STYLES.filter((style) => DECOR_STYLE[style].shelf === 'edges');
/** The borders: rows set in from an edge, which take one another's room on one paper. */
const BORDERS = DECOR_STYLES.filter((style) => DECOR_STYLE[style].shelf === 'borders');
/**
 * The styles one paper wears together: one edge treatment, the borders that fall to it when they
 * are dealt round the edge treatments, and every fill. Between them the papers wear every style.
 */
const wornWith = (edge: DecorStyle): DecorStyle[] =>
  DECOR_STYLES.filter((style) =>
    EDGES.includes(style)
      ? style === edge
      : !BORDERS.includes(style) || BORDERS.indexOf(style) % EDGES.length === EDGES.indexOf(edge),
  );
/** Which round of the deal gave a border to its paper: 0 for anything else. */
const dealtAt = (style: DecorStyle): number =>
  Math.floor(Math.max(0, BORDERS.indexOf(style)) / EDGES.length);
/** The fills. */
const FILLS = DECOR_STYLES.filter((style) => DECOR_STYLE[style].shelf === 'fills');
/**
 * Of two borders on one paper the later of the list is cut first: Beads and Echo, the first of it,
 * find room beside a row that is there, and a row of larger units might not. A fill that needs
 * a clear circle or a clear fold line is cut before any border, and Graded fill, which dots
 * whatever open paper is left, after them all.
 */
const placeOf = (source: CutSource): number =>
  source.tool !== 'decor'
    ? 0
    : source.spec.style === 'graded'
      ? 1
      : FILLS.includes(source.spec.style)
        ? -BORDERS.length - FILLS.indexOf(source.spec.style)
        : -BORDERS.indexOf(source.spec.style);
/**
 * Every style at every place it offers, each at numbers of its own, some kept to patches; of the
 * edge treatments only the one named.
 */
function everyStyle(edge: DecorStyle): CutSource[] {
  const out: CutSource[] = [];
  let i = 0;
  for (const style of DECOR_STYLES) {
    const [least, greatest] = depthSteps(style);
    for (const where of DECOR_STYLE[style].places) {
      i++;
      if (!wornWith(edge).includes(style)) continue;
      out.push(
        decor(style, {
          where,
          amount: ((37 + 53 * i) % (2 * QUANT.ratio)) / QUANT.ratio / 2,
          // Two borders dealt to one paper walk the depths a step apart, never in step.
          depth:
            (least + Math.floor(((greatest - least) * ((i + dealtAt(style)) % 4)) / 3)) /
            QUANT.length,
          ...(i % 3 === 0 ? { patches: [{ shape: 'circle', x: 0.6, y: 0.2, size: 0.3 }] } : {}),
          ...(takesStamp(style) ? { stamp: STAMP_IDS[i % STAMP_IDS.length]! } : {}),
        }),
      );
    }
  }
  for (const lattice of DECOR_LATTICES) out.push(decor('graded', { lattice, amount: 0.3 }));
  // the paper that wears a row of a stamp is asked for one of every stamp, after all the rest
  const last: CutSource[] = [];
  if (wornWith(edge).includes('stamps'))
    STAMP_IDS.forEach((stamp, k) => {
      const places = DECOR_STYLE.stamps.places;
      last.push(decor('stamps', { stamp, where: places[k % places.length]!, amount: 0.3 }));
    });
  // The rim is reshaped first: an edge treatment needs a plain rim, and the borders then follow
  // the new one.
  const first = (source: CutSource): boolean =>
    source.tool === 'decor' && source.spec.style === edge;
  return [
    ...out.filter(first),
    ...out.filter((source) => !first(source)).toSorted((a, b) => placeOf(a) - placeOf(b)),
    ...last,
  ];
}

/** Four papers wearing a dozen rows each take seconds on a quiet machine, more on a busy one. */
const WORN_TIMEOUT_MS = 60_000;
/** Every pattern and stamp at every order: under 1 s on a quiet machine, 5 on a very busy one. */
const REFUSED_TIMEOUT_MS = 20_000;
/** Ten tangled documents, each weighed, sent and read: 2 s on a quiet machine, 15 on a very busy one. */
const TANGLED_TIMEOUT_MS = 60_000;

/** Rims of thousands of teeth, each decorated twice: 3 s on a quiet machine. */
const FINE_TIMEOUT_MS = 60_000;

/**
 * Links that wear an Echo on a pattern cut through by one fine line of small loops: 3,000 points,
 * and 3,982 with Picots first.
 */
const FINE_LINKS = [
  'z1VhLjtpAEMVuIUagQc7wE3iwgMbW7H2QnCGbnGOkYBZZ5zBziEgDI83nCDlADhC5bfe3qt3GQJJ1yV3l6lfvvWqPEL_76B_6nvfzu_f0Zf-18zT78fnXYrjtJvN7ehMPJksSB-vVp6Szmr54e59FFnGfDmZLEt8pkd52fk9FZJT4q-nB2_vBppeISLDejBI_Kr7Z5HniGzqYhfybMc9TRMw8yXwhncYiLI9SAZBHq02J3EoVTA_eLj-N9UDOE0k9oH3RnQcR2Zp50g8C_-jR-yaVNll2-SdHL0N-59nLzFazFhxZBGqbyEPLCoL1avTgR6wC-HqKPNDvHK0RuG3PrIKeUsEG6IFbnleSDoGi7Wjbqc2h7DArql0wJSKsoVa07QrsVs2hFQzKPDjatiZA6lANd0dBNb-EaJx-ECvajIHj-LCiTR8rhg8L2swKJFQb16PivWwOryAA0BaNJRw2QnU18vyy2cjjeM8RamMwjCkdGAxBAcihZmm1ecAWOKFNa_WLI6rN7oAc-kaGCnRhDjXurRxSTtVO7AqjOoMIpKzAgurT2BXBu9JQyk5T2RXtgZ7nnaSX1-XitBa6rFVQy5SaLtsxZTIl6FpuJVSbOsJ7kKu8TRVt7GoMqYTqRnhv4BlUtFk9QzyYhHx6ruYZKg49UZfFyBu6rIgSossiD4LqFkxp1-VqsEsOtU2cG6qr7qRvxObOMMWuc2dn9gwA3i_lGfQKmnqG99yH4l7v7-qygmpNl6v9rhGqwYjLfqcTCI5qsSmdZefIEMN9Ic9QjzZ6Rw121QTmvJ6BcahWtHbX_6kuo6hGmNLp1aJ-j2Q-VB2eYhfANtyKP05CdUPPkCGkcz3PkHFqcfUMrxKH2nVZ1_9L6LI0iqAuUx3V7hsMrsu21wT7qwXUHcahp2640oIJ7xyGZwibbmQa6RQ_-s94BmApzTelNi-LV9DlsNG7q4wpN11u_2ph7PJtN1xVL0_0DAjaFM9gKLbdIzfzDOGCAj2o3cg0z1ByqDmK7i-Lougr6zL6CoRh6nyvFriO5O-hjvxRjzbi-4_-b9L5Aw',
  'z1VlLjtpAEMV2CCMQiAyfEXggQGNr9hwkZ8gm50DKmEUWWeUwOUMUaWAkhjlCDpADRG7b7f5Ul7tt4yTrll3l8qv3XlU73hvvbWvv_nBbbnvvHruO8_OL8_3j4VPr6_tvH37NB9t2OLsnN0FvsvCC4Xr1Lmytps_OwaUn86BLencLL7gVTjrb2T3JT0ahu5oenYM73HTC_GS43oxCd5k8s4njBDekd-ezZ8YsTnKixglnc-5t9ITGETIA4ki5CSd9LoPp0XmM30ZrwMdZcjUg3bw6D_nJVo2ze_XgDz05n7nUJos2e-TkRJrPeXIitdS0BCd6ApUtj0PSDIbr1ejBXdIM4N-TxIE-54SewGV7ohl0hAw2QA3M4py93QBIGkfbo1gcQl-GotoEU_kJLSiKtscEu1lxSAaDNI4ebVsVIEWohqsjoJr9hOV49-qhaFMajuEDRZvcVhQfCNrUDDhUK79HxHtaHJbBEEDbcszh0ArVWcuzn01bXo_3GKEYg-mY0oDBNCgAOVRNrTAOWAIjtEmlfjZEtVodkENfvIEAXZhDlf-WNimjaiN2hVEdQQSSZoCguhy7avAuFJTQt4nsqq2BHOfi7a6vy8nbKuiylEEhU0q6jGNKZUrQtfQ5VKs6wmoQqzymihi7Kk3KodoK7xaeQUQb6hmC3sRn3dOYZ8g4tKQu5y2v6LIgShpdzuNoUF2BKXFdzho75VCs48xQnVVn9-Jh7kyn2EXurGbPAOD9Wp5BzsDWM1xiH6r3en9XlwVUS7qczXdWqAZPTOY7mUD0qM4npVpmjkhjuK_kGYrRRm6Jwq6SwNTrGSiHSklL__o_1WUtqjVMabS1KJ4jqQ8VmyeZBXQTbsYfpVBt6RkiDek05xkiRi2mnuHMcSiuy7L-X0OXuVYEdZnIqDafYPS6jG0T8K0FVB3KoWUnXG7AhGcOxTP4thOZRDrJh_4zngEYSuNJqcpmsQFd9q32rjymzHS5-tZCmeWrTriiXpb0DBq0CZ5BUWzcI9t5Bn9OgBoUTmSSZ0g5VG1F881innTDuqzdAukwVd_WQq8j8T7UkD8s2FW4UAH2h417BoVdzT2DZXUudJavRZcTBitym-a6bDTBdIP-xEd1meg2YTZbC_PqoBxafcJFVbFAL21ugew8g7jSKbfF1XmGROXRHYzcvpU3i4gu8-OqjS6b3ITh3sRma4HNkWyWByfpWrfigm1iJl1ANTBjX80zQFtcq70ajOozzqEF96HVdJlzBo3pcsHWIlBdi-ENVZYB3dij-8OiWyDzmaPsRCaQjue6e_e31_oD',
] as const;

/** A decorated pattern whose one line of 172 points leaves a crumb of paper in a window. */
const CRUMB_LINK =
  'zY2Rm5ljD-KDyXt5Xxr2C7xgPCH5l3C_4gfGA4HcojSm-Fyq-n4D4XjRzcInTwt59RLgHZP4-ItwDMY-we3Dbi6wP2V5McUzzsIujhgN2cXTz8bkHM1wHs71M7A1Mn1gZGVuq35X_imJmYWhgus7OAAA';

const polar = (reach: number, angle: number): [number, number] => [
  reach * Math.cos(angle),
  reach * Math.sin(angle),
];
/** Teeth along the rim of a 3 point sheet, `count` of them in each of `lines` that never cross. */
const teethOnRim = (lines: number, count: number): CutSource[] =>
  Array.from({ length: lines }, (_line, j) => {
    const wide = Math.PI / 3 + 0.04;
    const from = -0.02 + (wide * j) / lines;
    const to = from + wide / lines + 0.0005;
    const teeth = Array.from({ length: count }, (_tooth, i) =>
      polar(0.85 + (i % 2 ? 0.001 : -0.001), from + ((to - from) * i) / (count - 1)),
    );
    return line([...teeth, polar(2, to), polar(2, from)]);
  });
const deepEcho: CutSource = {
  tool: 'decor',
  spec: { style: 'echo', where: 'rim', amount: 0.7, depth: 1474 / QUANT.length },
  keep: 0,
};
/** The time the last cut takes on a paper that wears the others, in milliseconds. */
const lastCutTime = (made: readonly CutSource[]): number => {
  const replay = replaySteps({ version: 1, n: 3, cuts: [...made] });
  for (let i = 1; i < made.length; i++) replay.step();
  const start = performance.now();
  replay.step();
  return performance.now() - start;
};
const leastTime = (made: readonly CutSource[]): number =>
  Math.min(...Array.from({ length: 4 }, () => lastCutTime(made)));

// Lines that cross themselves.
let state = 1;
const random = (): number => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const line = (points: [number, number][], closed = true): CutSource => ({
  tool: 'scissors',
  closed,
  points,
  keep: 0,
});
const flake = (...lines: CutSource[]): FlakeDocument => ({ version: 1, n: 6, cuts: lines });
/** Random points in a box: every stretch crosses a third of the others. */
const knot = (count: number, width: number, closed = true): CutSource =>
  line(
    Array.from({ length: count }, () => [0.5 + width * random(), 0.05 + width * random()]),
    closed,
  );
/** Rows, and rows across them: `(rows - 1)²` crossings, `gap` apart. */
const hatching = (rows: number, gap: number): CutSource => {
  const wide = gap * (rows - 1);
  const across = (i: number, turned: boolean): [number, number][] =>
    [i % 2, (i + 1) % 2].map((side): [number, number] =>
      turned ? [0.5 + i * gap, 0.05 + side * wide] : [0.5 + side * wide, 0.05 + i * gap],
    );
  const row = Array.from({ length: rows }, (_, i) => i);
  return line([...row.flatMap((i) => across(i, false)), ...row.flatMap((i) => across(i, true))]);
};
/** 4000 points up and down, a cell apart, every end at a height of its own; lengths in steps. */
const teeth = (tall: number, uneven: number): CutSource =>
  line(
    Array.from({ length: 4000 }, (_, i) => {
      const height = random() * uneven + (i % 2 ? uneven + tall : 0);
      return [0.2 + (i * 96) / QUANT.length, 0.02 + height / QUANT.length];
    }),
    false,
  );
/** An open line that winds round 70 times, its turns as far apart as a blade is wide. */
const spiral = line(
  Array.from({ length: 4000 }, (_, i) => {
    const turn = 6 + 8.7 * Math.sqrt(i);
    const reach = (0.002 * turn) / (2 * Math.PI);
    return [0.5 + reach * Math.cos(turn), 0.4 + reach * Math.sin(turn)];
  }),
  false,
);
const ripples: CutSource = {
  tool: 'pattern',
  keep: 0,
  spec: {
    motif: 'ripples',
    density: 1,
    angle: 0,
    patches: [{ shape: 'square', x: 0.5, y: 0.4, size: PATTERN.wholePatch }],
  },
};
/** A line turned about its first point. */
const turned = (source: CutSource, angle: number): CutSource => {
  if (source.tool !== 'scissors') return source;
  const [x, y] = source.points[0]!;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return {
    ...source,
    points: source.points.map((p) => [
      x + (p[0] - x) * c - (p[1] - y) * s,
      y + (p[0] - x) * s + (p[1] - y) * c,
    ]),
  };
};
/** A hand going round and round over the paper for `seconds`, 60 points a second. */
const scribble = (seconds: number): CutSource =>
  line(
    Array.from({ length: seconds * 60 }, (_, i) => {
      const t = i / 60;
      return [
        0.55 + 0.3 * Math.sin(t * 5.1) * Math.cos(t * 0.37),
        0.17 + 0.16 * Math.sin(t * 7.3 + 1) * Math.cos(t * 0.23),
      ];
    }),
  );

/** The crossings `tangleOf` counts in a line. */
const crossingsOf = (points: [number, number][]) =>
  tangleOf(
    points.map(([x, y]) => [Math.round(x * 16384), Math.round(y * 16384)]),
    false,
    WORK.tangle.cell,
    () => false,
  ).crossed;

describe('codec', () => {
  it(
    'round-trips a document that wears every style, and replays it to the same paper',
    async () => {
      expect(new Set(EDGES.flatMap(wornWith))).toEqual(new Set(DECOR_STYLES));
      const named = new Set<string>();
      for (const edge of EDGES) {
        const worn: FlakeDocument = { version: 1, n: 6, cuts: [...windowed, ...everyStyle(edge)] };
        const expected = validateDocument(worn)!;
        expect(expected).not.toBeNull();
        expect(
          new Set(expected.cuts.flatMap((c) => (c.tool === 'decor' ? [c.spec.style] : []))),
        ).toEqual(new Set(wornWith(edge)));
        const { papers } = replayDocument(expected);
        // every style cut something, so the same paper twice means the same holes twice
        for (const style of wornWith(edge)) {
          const cut = expected.cuts.some(
            (c, i) => c.tool === 'decor' && c.spec.style === style && papers[i + 1] !== papers[i],
          );
          expect(cut, style).toBe(true);
        }
        for (const c of expected.cuts)
          if (c.tool === 'decor' && c.spec.stamp !== undefined) named.add(c.spec.stamp);
        for (const compress of [true, false]) {
          const text = await encode(worn, { compress });
          expect(text?.[0]).toBe(compress ? 'z' : 'r');
          const back = await decode(text!);
          expect(back).toEqual(expected);
          expect(replayDocument(back!).papers).toEqual(papers);
          expect(await encode(back!, { compress })).toBe(text);
        }
        expect(decodeBytes(encodeBytes(worn)!)).toEqual(expected);
        // what is stored is what was asked, on the grid: a second pass changes nothing
        expect(validateDocument(expected)).toEqual(expected);
      }
      // every stamp went through a link as the unit of a row
      expect(named).toEqual(new Set(STAMP_IDS));
    },
    WORN_TIMEOUT_MS,
  );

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
    expect(await decode(raw([1, 6, 1, 3, ...beadsBody]))).toEqual(
      validateDocument(one(decor('beads'))),
    );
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
      raw([1, 6, 1, 3, ...stampBody]), // a decoration whose style is past the list
      raw([1, 6, 1, 3 | 4, ...beadsBody]), // decoration kept
      raw([1, 6, 1, 3 | 8, ...beadsBody]), // closed decoration
      raw([1, 6, 1, 3, DECOR_STYLES.length, ...beadsBody.slice(1)]), // style index
      raw([1, 6, 1, 3, 0, DECOR_PLACES.length, ...beadsBody.slice(2)]), // place index
      raw([1, 6, 1, 3, 0, 3, ...beadsBody.slice(2)]), // a place beads do not go: open
      raw([1, 6, 1, 3, 1, 1, ...beadsBody.slice(2)]), // a place scallops do not go: windows
      raw([1, 6, 1, 3, 0, 0, 129, 2, ...beadsBody.slice(4)]), // amount 257
      raw([1, 6, 1, 3, 3, 3, 64, 0, DECOR_LATTICES.length, 0]), // lattice index
      raw([1, 6, 1, 3, 3, 3, 64, 0, 0]), // a fill with no patch count after its lattice
      raw([1, 6, 1, 3, ...beadsBody, 0]), // a lattice byte after a style that has none
      raw([1, 6, 1, 3, STAMPS, ...beadsBody.slice(1, -1), STAMP_IDS.length, 0]), // stamp index
      raw([1, 6, 1, 3, STAMPS, ...beadsBody.slice(1, -1), 0]), // a row of a stamp with no patch count
      raw([1, 6, 1, 3, ...beadsBody.slice(0, -1), 17]), // 17 patches, none given
      raw([1, 6, 1, 3, ...beadsBody.slice(0, -1), 1, 2, 0, 0, 236, 35]), // patch shape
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

  it(
    "refuses patches and stamps outside the format's limits, saved work and links alike",
    { timeout: REFUSED_TIMEOUT_MS },
    async () => {
      const orders: SymmetryOrder[] = [3, 4, 5, 6, 8, 12];
      const step = 1 / QUANT.length;
      const ratioStep = 1 / QUANT.ratio;
      const [minPatch, maxPatch] = FORMAT_LIMITS.patchSize.map((v) => v / QUANT.length) as Ends;
      const [minSize, maxSize] = FORMAT_LIMITS.stampSize.map((v) => v / QUANT.length) as Ends;
      const [minStretch, maxStretch] = FORMAT_LIMITS.stampStretch.map(
        (v) => v / QUANT.ratio,
      ) as Ends;

      // a heavy patch that once froze (size 5, 50) or crashed (size 1000) the tab
      const outside: CutSource[] = [
        patch(5),
        patch(50),
        patch(1000),
        patch(maxPatch + step),
        patch(minPatch - step),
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

      // the largest and smallest the format allows, at every offered order
      const inside: CutSource[] = [
        patch(maxPatch),
        patch(minPatch),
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
    },
  );

  it('refuses a decoration one step past each of its limits, saved work and links alike', async () => {
    const step = 1 / QUANT.length;
    const ratioStep = 1 / QUANT.ratio;
    const spot = { shape: 'circle', x: 0.6, y: 0.2, size: 0.1 } as const;
    const [minPatch, maxPatch] = FORMAT_LIMITS.patchSize.map((v) => v / QUANT.length) as Ends;
    const [fewest, most] = FORMAT_LIMITS.decorPatches;
    expect([fewest, most]).toEqual([0, 16]);
    const outside: CutSource[] = [
      decor('beads', { amount: 1 + ratioStep }),
      decor('beads', { amount: -ratioStep }),
      decor('beads', { amount: Number.NaN }),
      decor('beads', { patches: Array.from({ length: most + 1 }, () => spot) }),
      decor('beads', { patches: [{ ...spot, size: maxPatch + step }] }),
      decor('beads', { patches: [{ ...spot, size: minPatch - step }] }),
      decor('beads', { where: 'open' }),
      decor('scallops', { where: 'windows' }),
      decor('graded', { where: 'rim' }),
      decor('beads', { lattice: 'honeycomb' }),
      decor('graded', { lattice: 'squares' as 'dots' }),
      decor('beads', { stamp: 'heart' }),
      decor('graded', { stamp: 'heart' }),
      decor('stamps', { stamp: 'rocket' as 'heart' }),
      { ...decor('beads'), spec: { ...decor('beads').spec, style: 'lace' as DecorStyle } },
      { ...decor('beads'), keep: 1 } as unknown as CutSource,
    ];
    const inside: CutSource[] = [
      decor('beads', { amount: 0 }),
      decor('beads', { amount: 1 }),
      decor('beads', { patches: Array.from({ length: most }, () => spot) }),
      decor('graded', { lattice: 'dots' }),
      decor('graded'),
      decor('stamps'),
      decor('stamps', { stamp: STAMP_IDS[0] }),
      decor('stamps', { stamp: STAMP_IDS.at(-1)! }),
    ];
    for (const style of DECOR_STYLES) {
      // the depths a style is offered at: the first and last grid steps inside its own range
      const [first, last] = depthSteps(style);
      expect(first / QUANT.length).toBeGreaterThanOrEqual(DECOR_STYLE[style].depth[0]);
      expect(last / QUANT.length).toBeLessThanOrEqual(DECOR_STYLE[style].depth[1]);
      expect((first - 1) / QUANT.length).toBeLessThan(DECOR_STYLE[style].depth[0]);
      expect((last + 1) / QUANT.length).toBeGreaterThan(DECOR_STYLE[style].depth[1]);
      // a depth one grid step under the format's least or over its greatest, and the two ends
      const [least, greatest] = FORMAT_LIMITS.decor[style].depth;
      outside.push(decor(style, { depth: (least - 1) * step }));
      outside.push(decor(style, { depth: (greatest + 1) * step }));
      inside.push(decor(style, { depth: least * step }), decor(style, { depth: greatest * step }));
    }
    for (const source of outside) {
      const d = one(source);
      expect(validateDocument(d), JSON.stringify(source)).toBeNull();
      expect(validateCuts(d.cuts)).toBeNull();
      expect(encodeBytes(d)).toBeNull();
      expect(await encode(d)).toBeNull();
    }
    for (const source of inside) {
      const d = one(source);
      const expected = validateDocument(d);
      expect(expected, JSON.stringify(source)).not.toBeNull();
      const back = await decode((await encode(d, { compress: false }))!);
      expect(back).toEqual(expected);
      // what a decoration replays from is what was asked, never refused as not on offer
      const { papers } = replayDocument({ ...expected!, cuts: [...windowed, ...expected!.cuts] });
      expect(papers).toHaveLength(windowed.length + 2);
    }
    // a row of a stamp always names its stamp once stored: the first of the list when none was
    const stored = validateDocument(one(decor('stamps')))!.cuts[0]!;
    expect(stored.tool === 'decor' && stored.spec.stamp).toBe(STAMP_IDS[0]);
    // an asked depth at the very end of a style's range is not on the grid: the nearest step
    // inside is, and a tool hands that in
    expect(validateDocument(one(decor('beads', { depth: 0.09 })))).toBeNull();
  });

  it('holds a link to 24 decorations and to its work, and saved work to neither', async () => {
    expect(SHARE_LIMITS.decorations).toBe(24);
    expect(SHARE_LIMITS.work).toBe(4000);
    // The weights are part of the link format: a heavier one would refuse links already sent.
    expect(WORK.cut).toBe(3);
    expect(WORK.decoration).toBe(100);
    expect(MOTIFS.map((motif) => workOfCut(usual(motif)))).toEqual([5, 5, 6, 4, 5, 4, 8, 7]);
    expect(MOTIFS.map((motif) => workOfCut(tap(motif, 1, PATTERN.wholePatch)))).toEqual([
      53, 60, 83, 38, 53, 38, 168, 130,
    ]);
    expect(workOfCut(cuts[0]!)).toBe(3);
    expect(workOfCut(cuts[2]!)).toBe(3);
    expect(workOfCut(decor('echo'))).toBe(100);
    // a row of a stamp weighs twice another decoration, whichever stamp it is of
    expect(WORK.stamps).toBe(200);
    for (const stamp of STAMP_IDS) expect(workOfCut(decor('stamps', { stamp }))).toBe(200);
    const rows = (count: number): FlakeDocument => ({
      version: 1,
      n: 6,
      cuts: Array.from({ length: count }, () => decor('stamps', { stamp: 'moon' })),
    });
    expect(encodeBytes(rows(20))).not.toBeNull();
    expect(encodeBytes(rows(21))).toBeNull();
    // 400 of the usual tap of any motif fit, as they did before work was counted
    for (const motif of MOTIFS) {
      const taps: FlakeDocument = {
        version: 1,
        n: 6,
        cuts: Array.from({ length: SHARE_LIMITS.cuts }, () => usual(motif)),
      };
      expect(encodeBytes(taps), motif).not.toBeNull();
    }

    const beads = decor('beads');
    const stamp = cuts[2]!;
    const full: FlakeDocument = {
      version: 1,
      n: 6,
      cuts: [
        ...Array.from({ length: SHARE_LIMITS.cuts - SHARE_LIMITS.decorations }, () => stamp),
        ...Array.from({ length: SHARE_LIMITS.decorations }, () => beads),
      ],
    };
    // 400 cuts by hand of which 24 are decorations: inside every limit
    expect(workOf(full.cuts)).toBe(376 * 3 + 24 * 100);
    expect(decodeBytes(encodeBytes(full)!)).toEqual(validateDocument(full));
    const oneMore: FlakeDocument = { ...full, cuts: [...full.cuts.slice(1), beads] };
    expect(oneMore.cuts).toHaveLength(SHARE_LIMITS.cuts);
    expect(encodeBytes(oneMore)).toBeNull();
    expect(await encode(oneMore)).toBeNull();
    expect(decodeBytes(bytesOf(oneMore))).toBeNull();
    expect(validateDocument(oneMore)).not.toBeNull();
    // a sound link with too much in it is told apart from a damaged one, and from one too long
    expect(await decodeLink(rawLink(oneMore))).toEqual({ doc: null, refused: 'heavy' });
    expect(await decodeLink(rawLink(full))).toEqual({ doc: validateDocument(full), refused: null });
    expect(await decodeLink(rawLink(full).slice(0, -3))).toEqual({ doc: null, refused: 'bad' });
    expect(await decodeLink('zNOT-A-FLAKE')).toEqual({ doc: null, refused: 'bad' });
    const tooMany: FlakeDocument = { ...full, cuts: [...full.cuts, stamp] };
    expect(await decodeLink(rawLink(tooMany))).toEqual({ doc: null, refused: 'bad' });

    // one of a newer release is neither: its version is told from the first byte, whatever follows
    const newer = { doc: null, refused: 'newer' };
    const bytes = bytesOf(full);
    expect(bytes[0]).toBe(1);
    expect(await decodeLink(raw([2, ...bytes.slice(1)]))).toEqual(newer);
    expect(await decodeLink(raw([255, 9, 9, 9]))).toEqual(newer);
    expect(await decodeLink(raw([2]))).toEqual(newer);
    expect(await decodeLink(raw([0, ...bytes.slice(1)]))).toEqual({ doc: null, refused: 'bad' });

    // work: the heaviest pattern cut a link may hold, as many as fit and then one more
    const heavy: CutSource = {
      tool: 'pattern',
      spec: {
        motif: 'spirals',
        density: 1,
        angle: 0,
        patches: Array.from({ length: SHARE_LIMITS.patches }, () => ({
          shape: 'square' as const,
          x: 0.5,
          y: 0.1,
          size: PATTERN.wholePatch,
        })),
      },
      keep: 0,
    };
    const each = workOfCut(heavy);
    expect(each).toBe(721);
    const fit = Math.floor(SHARE_LIMITS.work / each);
    const atCap: FlakeDocument = {
      version: 1,
      n: 6,
      cuts: [
        ...Array.from({ length: fit }, () => heavy),
        ...Array.from({ length: Math.floor((SHARE_LIMITS.work - fit * each) / 3) }, () => stamp),
      ],
    };
    expect(SHARE_LIMITS.work - workOf(atCap.cuts)).toBeLessThan(3);
    expect(encodeBytes(atCap)).not.toBeNull();
    const past: FlakeDocument = { ...atCap, cuts: [...atCap.cuts, stamp] };
    expect(workOf(past.cuts)).toBeGreaterThan(SHARE_LIMITS.work);
    expect(past.cuts.length).toBeLessThan(SHARE_LIMITS.cuts);
    expect(encodeBytes(past)).toBeNull();
    expect(await encode(past)).toBeNull();
    // refused from its bytes alone: nothing is replayed to find out
    expect(decodeBytes(bytesOf(past))).toBeNull();
    expect(await decode(rawLink(past))).toBeNull();
    expect(await decodeLink(rawLink(past))).toEqual({ doc: null, refused: 'heavy' });
    expect(validateDocument(past)).not.toBeNull();
  });

  describe('a line that crosses itself', () => {
    it('weighs what a plain one does when it only loops, and is still sent when long', () => {
      // the weights are part of the link format, as the others are
      expect(WORK.tangle).toEqual({
        cell: 96,
        gap: 2,
        crossed: { free: 64, per: 40, long: 500 },
        beside: { free: 10_000, per: 1000, long: 5000 },
        across: { free: 130_000, per: 50, long: 4000 },
      });
      const loops = Array.from({ length: 200 }, (_, i): [number, number] => {
        const t = i * 0.2;
        return [0.4 + 0.002 * i + 0.03 * Math.cos(t), 0.1 + 0.03 * Math.sin(t)];
      });
      for (const closed of [true, false]) expect(workOfCut(line(loops, closed))).toBe(3);
      expect(workOfCut(hatching(10, 0.02))).toBe(4);
      expect(workOfCut(hatching(30, 0.007))).toBe(61);
      expect(workOfCut(scribble(10))).toBe(8);
      expect(workOfCut(scribble(30))).toBe(733);
      expect(encodeBytes(flake(scribble(30), hatching(30, 0.007), line(loops)))).not.toBeNull();
    });

    it(
      'is refused from its points alone when cutting it would hold the page still',
      { timeout: TANGLED_TIMEOUT_MS },
      async () => {
        state = 1;
        const tooMuch: [string, FlakeDocument][] = [
          ['4000 points over the paper', flake(knot(4000, 0.4))],
          ['the same, open', flake(knot(4000, 0.4, false))],
          ['1000 points', flake(knot(1000, 0.4))],
          ['a small knot', flake(knot(200, 0.004))],
          ['a fine hatching', flake(hatching(100, 0.003))],
          [
            'the same stretch over and over',
            flake(line(Array.from({ length: 4000 }, (_, i) => [0.5 + 0.2 * (i % 2), 0.1]))),
          ],
          [
            'a fine comb',
            flake(
              line(
                Array.from({ length: 4000 }, (_, i) => [0.4 + i / 10_000, 0.05 + 0.2 * (i % 2)]),
              ),
            ),
          ],
          ['tall teeth', flake(teeth(960, 4000))],
          ['low teeth', flake(teeth(20, 1000))],
          ['tall teeth lying down', flake(turned(teeth(960, 4000), Math.PI / 2))],
          // level on the sheet, upright on its mirror image at 6 points
          ['low teeth on the mirror image', flake(turned(teeth(20, 1000), Math.PI / 3))],
          ['a spiral a blade apart', flake(spiral)],
          ['ripples, a spiral and teeth', flake(ripples, spiral, teeth(960, 4000))],
          [
            'far off the paper',
            flake(
              line([
                [-100_000, 9],
                [100_000, 7],
                [3, 100_000],
              ]),
            ),
          ],
          ['many', flake(...Array.from({ length: SHARE_LIMITS.cuts }, () => knot(4000, 0.4)))],
          [
            'many a little tangled',
            flake(...Array.from({ length: SHARE_LIMITS.cuts }, () => knot(60, 0.2))),
          ],
        ];
        for (const [name, tangled] of tooMuch) {
          const start = performance.now();
          expect(workOf(tangled.cuts), name).toBeGreaterThan(SHARE_LIMITS.work);
          // a few milliseconds; the rest is room for a busy machine
          expect(performance.now() - start, name).toBeLessThan(1000);
          expect(await decodeLink(rawLink(tangled)), name).toEqual({ doc: null, refused: 'heavy' });
          expect(await encode(tangled), name).toBeNull();
          // saved work has no such limit
          expect(validateDocument(tangled), name).not.toBeNull();
        }
      },
    );

    it('counts crossings the same whichever way the line runs, at corners and between them', () => {
      const plus: [number, number][] = [
        [0.4, 0.1],
        [0.6, 0.1],
        [0.6, 0.2],
        [0.5, 0.2],
        [0.5, 0.05],
      ];
      expect(crossingsOf(plus)).toBe(1);
      expect(crossingsOf(plus.toReversed())).toBe(1);
      // the same crossing with a corner of each stretch on it
      const cornered = plus.toSpliced(4, 0, [0.5, 0.1]).toSpliced(1, 0, [0.5, 0.1]);
      expect(crossingsOf(cornered)).toBe(1);
      expect(crossingsOf(plus.slice(0, 4))).toBe(0);
    });
  });

  it('refuses a decoration after more fine corners than it is quick on', async () => {
    // the weights are part of the link format, as the others are
    expect(WORK.points).toEqual({
      near: 48,
      most: 4,
      all: { free: 24_000, per: 4 },
      decorated: { free: 5000, per: 1, long: 1000 },
    });
    for (const link of FINE_LINKS)
      expect(await decodeLink(link)).toEqual({ doc: null, refused: 'heavy' });
    // the lines alone weigh what they did, and a long scribble is still decorated at no more
    const beads = decor('beads');
    expect(workOf([scribble(30), beads])).toBe(workOf([scribble(30)]) + 100);
    // a hundred strokes of a hand, and every part of a set
    const stroke = line(
      Array.from({ length: 50 }, (_, i) => [0.3 + 0.01 * i, 0.1 + 0.03 * Math.sin(i / 4)]),
      false,
    );
    const strokes = Array.from({ length: 100 }, () => stroke);
    expect(workOf([...strokes, beads, beads, beads])).toBe(600);
  });

  it(
    'works a decoration out in a moment beside a crumb of paper left in a window',
    { timeout: FINE_TIMEOUT_MS },
    async () => {
      const sent = (await decode(CRUMB_LINK))!.cuts;
      // Measured against the same paper without the line, so that a busy machine slows both:
      // about as long. Grown in one call with every other window, the crumb made it three times.
      const plain = sent.filter((cut) => cut.tool !== 'scissors');
      expect(leastTime(sent) / leastTime(plain)).toBeLessThan(2);
    },
  );

  it(
    'takes no longer for a rim of many fine teeth than for their number',
    { timeout: FINE_TIMEOUT_MS },
    () => {
      for (const [lines, points] of [
        [4, 500],
        [16, 250],
      ] as const) {
        const sent = [...teethOnRim(lines, points), deepEcho];
        expect(workOf(sent)).toBeLessThan(SHARE_LIMITS.work);
        // Measured against the same Echo on a tenth of the teeth, so that a busy machine slows
        // both: 7 to 17 times that. Grown whole, the rim made it 60 to 90 times.
        const fewer = [...teethOnRim(lines, points / 10), deepEcho];
        lastCutTime(fewer); // the first run is slower
        expect(lastCutTime(sent) / lastCutTime(fewer)).toBeLessThan(35);
      }
    },
  );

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
      for (const tool of CODEC.tools) {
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
      // every decoration style, every place one goes and every lattice, and one kept to patches
      const worn = all.flatMap((s) => (s.tool === 'decor' ? [s.spec] : []));
      // a style is worn by a fixture or named as still free to change: one of the two, never both
      for (const style of DECOR_STYLES) {
        const pinned = worn.some((d) => d.style === style);
        expect(pinned, style).toBe(!FREE_STYLES.includes(style));
      }
      for (const style of FREE_STYLES)
        expect((DECOR_STYLES as readonly string[]).includes(style), style).toBe(true);
      for (const place of DECOR_PLACES) expect(worn.some((d) => d.where === place)).toBe(true);
      for (const lattice of DECOR_LATTICES)
        expect(worn.some((d) => d.lattice === lattice)).toBe(true);
      for (const shape of ['circle', 'square'])
        expect(worn.some((d) => d.patches?.some((p) => p.shape === shape))).toBe(true);
    });

    it('cuts something with every decoration in a link fixture', () => {
      for (const fixture of LINK_FIXTURES) {
        const { papers } = replayDocument(fixture.document);
        fixture.document.cuts.forEach((source, i) => {
          if (source.tool !== 'decor') return;
          expect(papers[i + 1], `${fixture.key} cut ${i}`).not.toBe(papers[i]);
        });
      }
    }, 20_000);

    it('is refused by a reader that does not know its tool, never opened as something else', async () => {
      // A page cached from before decorations knows three tools. Tool code 3 is the fourth: a
      // link that uses it must fail to open there, whatever follows the header.
      const older = CODEC.tools.slice(0, 3);
      expect(older).toEqual(['scissors', 'stamp', 'pattern']);
      for (const fixture of LINK_FIXTURES) {
        const bytes = fromBase64url(fixture.raw.slice(1))!;
        const worn = fixture.document.cuts.some((s) => s.tool === 'decor');
        expect(decodeBytes(bytes), fixture.key).not.toBeNull();
        // the older reader opens every link it could have made, and no other
        if (worn) expect(decodeBytes(bytes, older), fixture.key).toBeNull();
        else expect(decodeBytes(bytes, older), fixture.key).toEqual(fixture.document);
        // byte 3 of a link is its first cut's header
        for (const flags of [0, 4, 8, 12]) {
          const changed = Uint8Array.from(bytes);
          changed[3] = 3 | flags;
          expect(decodeBytes(changed, older), `${fixture.key} ${flags}`).toBeNull();
        }
      }
      expect(decodeBytes(Uint8Array.from([1, 6, 1, 3]), older)).toBeNull();
      expect(decodeBytes(Uint8Array.from([1, 6, 1, 3, ...beadsBody]), older)).toBeNull();
      expect(decodeBytes(Uint8Array.from([1, 6, 1, 3, ...stampBody]), older)).toBeNull();
      // and this reader refuses a style, a place or a lattice from past the end of its lists
      const later = [DECOR_STYLES.length, DECOR_STYLES.length + 1, 255];
      for (const index of later) {
        expect(await decode(raw([1, 6, 1, 3, index, ...beadsBody.slice(1)]))).toBeNull();
        expect(await decode(raw([1, 6, 1, 3, 0, index, ...beadsBody.slice(2)]))).toBeNull();
        expect(await decode(raw([1, 6, 1, 3, 3, 3, 64, 0, index, 0]))).toBeNull();
      }
      expect(await decode(raw([1, 6, 1, 3, 3, 3, 64, 0, 1, 0]))).not.toBeNull();
      const beads = decor('beads');
      const unknown = { ...beads, spec: { ...beads.spec, style: 'style-17' } };
      expect(validateDocument(one(unknown as unknown as CutSource))).toBeNull();
    });
  });
});
