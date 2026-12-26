import { describe, expect, it } from 'vitest';
import { documentBytes } from './codec.ts';
import { LINK_FIXTURES } from './codec.fixtures.ts';
import { DECOR_STYLE, DECOR_STYLES, type DecorStyle } from './decor.ts';
import { quantise, type CutSource, type FlakeDocument } from './document.ts';
import { NAME_POOLS, NAME_POOL_OF, NAME_WORDS, type NamePoolKey } from './names.ts';
import { NAMING, documentId, drawName, leaningsOf, nameOf, pickOf } from './naming.ts';
import { MOTIFS, type Motif } from './patterns.ts';
import { shapeSource, type StartingShape } from './shapes.ts';
import { STAMP_IDS, type StampId } from './stamps.ts';
import { OFFERED_ORDERS, type SymmetryOrder } from './symmetry.ts';

/** Five thousand documents named: 1 s on a quiet machine, 8 on a very busy one. */
const DRAWN_TIMEOUT_MS = 30_000;

const doc: FlakeDocument = {
  version: 1,
  n: 6,
  cuts: [
    {
      tool: 'scissors',
      closed: false,
      points: [
        [0.25, -0.0625],
        [0.5, 0.125],
      ],
      keep: 0,
    },
    {
      tool: 'stamp',
      placement: { stamp: 'heart', x: 0.75, y: 0.125, size: 0.125, stretch: 1, rotation: 0 },
      keep: 0,
    },
  ],
};

/**
 * What must never move for a document, whatever its name is drawn from: its id (the key of every
 * saved record), its number, and its two picks (one of three, and one of ten from the second
 * hash). One row for every link fixture.
 */
const PINNED: Record<string, readonly [id: string, number: number, first: number, second: number]> =
  {
    scissors: ['85e9ce63-b097dd29-3b', 72197, 0, 7],
    stamp: ['216e106d-b6d07c5f-86', 47311, 2, 0],
    pattern: ['3546c101-29e0999f-23', 92273, 0, 0],
    keep: ['cdabb5d2-3f9c8770-2d', 33569, 1, 4],
    patches: ['9a5146bb-11aae3dd-3f', 15090, 1, 2],
    order5: ['98bff1c4-22f077aa-3f', 90480, 1, 4],
    order12: ['747d6ad0-c1a4dea6-62', 40079, 1, 2],
    order4: ['9341db7d-189ec91b-34', 63486, 2, 2],
    stamps: ['64cdb362-3faab500-97', 62746, 2, 8],
    motifs: ['e0ae321f-d881e5a9-75', 27918, 2, 5],
    beads: ['77358450-eb756e9e-37', 81294, 1, 7],
    scallops: ['41562236-2c61646c-82', 87650, 1, 1],
    echo: ['4f98397-1c80dc21-48', 11792, 1, 6],
    graded: ['8dfc83df-2664590d-4e', 17047, 0, 8],
    fill4: ['abbaefc0-b277da0a-2f', 28993, 0, 7],
    stack8: ['9ab668c-5cf1a49e-83', 55784, 0, 3],
    pinked6: ['469ee0a-2fac2d70-31', 20975, 1, 4],
    fringed5: ['e8e60582-22f5b7bc-35', 34566, 0, 9],
    picots4: ['f26af5dd-d0184247-47', 85672, 0, 2],
    rows12: ['f5331707-2eceff59-35', 25575, 2, 2],
    lace6: ['d024a960-d76a204e-24', 92667, 1, 6],
    frost5: ['a7d1dda9-8f2c97f7-24', 88396, 1, 2],
    folk8: ['df9fe1b5-cdfcad4f-20', 23279, 1, 2],
    night4: ['375dcd29-ad3b05d7-27', 55551, 1, 7],
    garden12: ['fab2092f-3a316279-27', 24765, 2, 7],
    ladder3: ['9e88f93e-97277660-17', 71184, 0, 5],
    picots3: ['12b59913-3526a98d-16', 35139, 1, 6],
    pinked12: ['5f2ba425-3ea2140f-3b', 19868, 0, 4],
    pinked8: ['e2ee9d05-edd3d973-5f', 23857, 2, 3],
    picots6: ['d380628d-6e69313b-2b', 6168, 0, 5],
    scallops6: ['2ad979ea-21d8464-29', 89223, 1, 1],
    teardrops6: ['57642284-d3936f16-2b', 90303, 1, 3],
    eyelets5: ['8c3eadd8-7c9bf26a-1d', 15829, 1, 9],
    stitches12: ['897c5e01-7d73b787-5b', 56671, 0, 5],
    moons4: ['4ce32fc7-415a7d91-49', 60390, 0, 0],
    moons5: ['c6ce91af-adc60cdd-4b', 66944, 2, 6],
    pinked5: ['7180c8fd-fa04d583-7e', 62750, 1, 4],
    hexagons6: ['bc463bec-9d345fee-49', 81717, 0, 4],
    diamonds3: ['37432ace-ca3b8790-4c', 32890, 2, 1],
    patch4: ['5cfb726-808019a0-13', 376, 2, 6],
    stroke5: ['8e9c8eef-1680f225-19', 53125, 1, 0],
  };

describe('naming', () => {
  it('gives a fixed document a fixed name and number', () => {
    expect([...documentBytes(doc)]).toEqual([
      1, 6, 2, 0, 2, 128, 64, 255, 15, 128, 64, 128, 48, 1, 6, 128, 192, 1, 128, 32, 128, 32, 128,
      2, 0,
    ]);
    expect(nameOf(doc)).toEqual({ name: 'Far Glimpse', number: 79231, label: 'No. 79,231' });
    expect(nameOf({ version: 1, n: 6, cuts: [] })).toEqual({
      name: 'Lavender Parcel',
      number: 65618,
      label: 'No. 65,618',
    });
  });

  it('gives a fixed document fixed picks, the second apart from the first', () => {
    expect([pickOf(doc, 3), pickOf(doc, 10, 'second')]).toEqual([2, 7]);
    expect(pickOf(doc, 10, 'second')).toBe(pickOf(doc, 10, 'second'));
    // Documents that share a first pick do not share the second: every pair of picks turns up.
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const other: FlakeDocument = {
        version: 1,
        n: 6,
        cuts: [
          {
            tool: 'scissors',
            closed: false,
            points: [
              [i / 1024, 0],
              [0.75, 0.125],
            ],
            keep: 0,
          },
        ],
      };
      seen.add(`${pickOf(other, 3)}-${pickOf(other, 10, 'second')}`);
    }
    expect(seen.size).toBe(30);
  });

  it('has a pinned row for every link fixture', () => {
    expect(Object.keys(PINNED)).toEqual(LINK_FIXTURES.map((f) => f.key));
  });

  it.each(LINK_FIXTURES.map((f) => [f.key, f.document] as const))(
    'keeps the id, the number and the picks of %s',
    (key, document) => {
      expect([
        documentId(document),
        nameOf(document).number,
        pickOf(document, 3),
        pickOf(document, 10, 'second'),
      ]).toEqual(PINNED[key]);
    },
  );
});

/** What the tests of the draw ask for; the numbers of the first two rows are the ones promised. */
const DRAWN = {
  /** Seeded documents, how many of their names must differ, and the most one name may recur. */
  seeded: { documents: 5000, different: 3500, most: 5 },
  /** Flakes sharing one leaning, and how many of their names must differ. */
  sharing: { flakes: 200, different: 150 },
  /** Words a pool must have in each place. */
  poolWords: 12,
  /** How far a share of the draws may lie from the table's, as a part of all draws. */
  shareSlack: 0.03,
  /** A cut's place moves by this many grid steps from one flake to the next. */
  step: 37,
} as const;

/** One step of the document's grid. */
const GRID = 1 / 16384;

const snip = (i: number): CutSource =>
  quantise({
    tool: 'scissors',
    closed: false,
    points: [
      [0.25 + i * GRID, 0],
      [0.75, 0.125],
    ],
    keep: 0,
  });

const stamped = (stamp: StampId, i: number): CutSource =>
  quantise({
    tool: 'stamp',
    placement: { stamp, x: 0.25 + i * GRID, y: 0.125, size: 0.125, stretch: 1, rotation: 0 },
    keep: 0,
  });

const patterned = (motif: Motif, i: number): CutSource =>
  quantise({
    tool: 'pattern',
    spec: {
      motif,
      density: 0.5,
      angle: 0,
      patches: [{ shape: 'circle', x: 0.25 + i * GRID, y: 0.125, size: 0.125 }],
    },
    keep: 0,
  });

const worn = (style: DecorStyle, i: number, stamp?: StampId): CutSource =>
  quantise({
    tool: 'decor',
    spec: {
      style,
      where: DECOR_STYLE[style].places[0]!,
      amount: 0.5,
      depth: DECOR_STYLE[style].depth[0],
      ...(stamp ? { stamp } : {}),
      patches: [{ shape: 'circle', x: 0.25 + i * GRID, y: 0.125, size: 0.125 }],
    },
    keep: 0,
  });

/** A decoration with no words: it fills a cut list without giving the name anything to lean on. */
const WORDLESS: DecorStyle = 'rays';
const filler = (count: number, i: number): CutSource[] =>
  Array.from({ length: count }, (_, k) => worn(WORDLESS, i * DRAWN.step + k));

const sheet = (
  n: SymmetryOrder,
  cuts: CutSource[],
  shape: StartingShape = 'plain',
): FlakeDocument => {
  const first = shapeSource(n, shape);
  return { version: 1, n, cuts: first ? [first, ...cuts] : cuts };
};

interface Kind {
  key: string;
  /** The pool the kind leans toward; null for a kind with no words. */
  pool: NamePoolKey | null;
  weight: number;
  /** The i-th flake that has this kind and nothing else to lean on. */
  make: (i: number) => FlakeDocument;
}

const { chosen, given } = NAMING.weights;
const few = Math.min(2, NAMING.few);

const KINDS: Kind[] = [
  ...STAMP_IDS.map((id): Kind => ({
    key: `stamp ${id}`,
    pool: NAME_POOL_OF.stamp[id],
    weight: chosen,
    make: (i) => sheet(6, [...filler(4, i), stamped(id, i * DRAWN.step)]),
  })),
  ...MOTIFS.map((motif): Kind => ({
    key: `motif ${motif}`,
    pool: NAME_POOL_OF.motif[motif],
    weight: chosen,
    make: (i) => sheet(6, [...filler(4, i), patterned(motif, i * DRAWN.step)]),
  })),
  ...DECOR_STYLES.map((style): Kind => {
    const to = NAME_POOL_OF.style[style];
    return {
      key: `style ${style}`,
      pool: to === 'stamp' ? NAME_POOL_OF.stamp.heart : to,
      weight: chosen,
      make: (i) =>
        sheet(6, [
          ...filler(4, i),
          worn(style, i * DRAWN.step, to === 'stamp' ? 'heart' : undefined),
        ]),
    };
  }),
  {
    key: 'scissors alone',
    pool: NAME_POOL_OF.scissors,
    weight: chosen,
    make: (i) =>
      sheet(
        6,
        Array.from({ length: 5 }, (_, k) => snip(i * DRAWN.step + k)),
      ),
  },
  { key: 'few cuts', pool: NAME_POOL_OF.few, weight: given, make: (i) => sheet(6, filler(few, i)) },
  {
    key: 'many cuts',
    pool: NAME_POOL_OF.many,
    weight: given,
    make: (i) => sheet(6, filler(NAMING.many, i)),
  },
  ...([3, 4, 5, 6, 8, 12] as const).map((n): Kind => ({
    key: `${n} points`,
    pool: NAME_POOL_OF.order[n],
    weight: given,
    make: (i) => sheet(n, filler(5, i)),
  })),
  ...(['plain', 'round', 'pointed'] as const).map((shape): Kind => ({
    key: `${shape} sheet`,
    pool: NAME_POOL_OF.shape[shape],
    weight: given,
    make: (i) => sheet(6, filler(5, i), shape),
  })),
];

/** The name of the first flake of every kind. */
const FIRST_NAMES: Record<string, string> = {
  'stamp circle': 'Polka Candle',
  'stamp diamond': 'Peppermint Facet',
  'stamp triangle': 'Regatta Marquee',
  'stamp hexagon': 'Sunlit Clover',
  'stamp star5': 'Cosmic Attic',
  'stamp star6': 'Astral Twilight',
  'stamp heart': 'Merry Mitten',
  'stamp drop': 'Splashing Heron',
  'stamp moon': 'Lunar Tide',
  'stamp leaf': 'Steady Lace',
  'stamp tree': 'Midnight Sapling',
  'stamp chevron': 'Sleepy Fletching',
  'motif dots': 'Early Freckle',
  'motif honeycomb': 'Pewter Bumblebee',
  'motif dashes': 'Velveteen Selvage',
  'motif chevrons': 'Tweed Rowan',
  'motif diamonds': 'Snowbound Cottage',
  'motif stars': 'Sleepy Galaxy',
  'motif spirals': 'Coiled Hare',
  'motif ripples': 'Rippling Lane',
  'style beads': 'Tender Aurora',
  'style scallops': 'Midwinter Parasol',
  'style echo': 'Copper Berry',
  'style graded': 'Rosy Haze',
  'style pinking': 'Peaceful Shears',
  'style fringe': 'Waltzing Curtain',
  'style picots': 'Arctic Handkerchief',
  'style eyelets': 'Gentle Bootlace',
  'style stitches': 'Dainty Purl',
  'style teardrops': 'Dancing Halo',
  'style leaves': 'Faithful Toffee',
  'style ladder': 'Attic Beanstalk',
  'style stamps': 'Smitten Posy',
  'style rings': 'Lantern Aspen',
  'style rays': 'Evening Compass',
  'scissors alone': 'Arctic Otter',
  'few cuts': 'Glass Wreath',
  'many cuts': 'Peppermint Path',
  '3 points': 'Midnight Stocking',
  '4 points': 'Windswept Signpost',
  '5 points': 'Glacial Blossom',
  '6 points': 'Hushed Stocking',
  '8 points': 'Waterwheel Frost',
  '12 points': 'Candle Pine',
  'plain sheet': 'Hushed Stocking',
  'round sheet': 'Lingering Platter',
  'pointed sheet': 'Alpine Obelisk',
};

/** The words a pool hints at and so must not hold, as any part of a word. */
const LITERAL: Record<NamePoolKey, readonly string[]> = {
  spots: ['circle', 'dot'],
  diamond: ['diamond'],
  triangle: ['triangle'],
  comb: ['hexagon', 'honey', 'comb'],
  star: ['star'],
  heart: ['heart'],
  drop: ['drop', 'tear'],
  moon: ['moon'],
  leaf: ['leaf', 'leaves'],
  tree: ['tree'],
  chevron: ['chevron'],
  dashes: ['dash'],
  spirals: ['spiral'],
  ripples: ['ripple'],
  beads: ['bead', 'ring'],
  scallops: ['scallop'],
  echo: ['echo'],
  graded: ['grade', 'fill'],
  scissors: ['scissor', 'cut'],
  few: ['few'],
  many: ['many'],
  four: ['four'],
  five: ['five'],
  eight: ['eight'],
  twelve: ['twelve', 'twelfth', 'dozen'],
  round: ['round'],
  pointed: ['point'],
  pinked: ['pink'],
  fringed: ['fring'],
  picots: ['picot'],
  eyelets: ['eyelet'],
  stitches: ['stitch'],
  ladder: ['ladder'],
};

/** A small seeded random source (mulberry32), the same numbers for the same seed. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How a seeded document is dealt: the usual order half the time, one to `cuts` cuts of any tool. */
const DEALT = {
  usual: 0.5,
  plain: 0.6,
  cuts: 18,
  /** Up to these shares of the cuts are scissors, stamps and patterns; the rest decorations. */
  scissors: 0.4,
  stamp: 0.7,
  pattern: 0.85,
  /** A place is dealt among this many grid steps. */
  places: 8000,
} as const;

function dealt(seed: number): FlakeDocument {
  const random = seeded(seed);
  const among = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const n = random() < DEALT.usual ? 6 : among(OFFERED_ORDERS);
  const shape = random() < DEALT.plain ? 'plain' : among(['round', 'pointed'] as const);
  const count = 1 + Math.floor(random() * DEALT.cuts);
  const cuts = Array.from({ length: count }, (): CutSource => {
    const tool = random();
    const place = Math.floor(random() * DEALT.places);
    if (tool < DEALT.scissors) return snip(place);
    if (tool < DEALT.stamp) return stamped(among(STAMP_IDS), place);
    if (tool < DEALT.pattern) return patterned(among(MOTIFS), place);
    return worn(among(DECOR_STYLES), place, among(STAMP_IDS));
  });
  return sheet(n, cuts, shape);
}

const tally = (names: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
};

/** The text of the two modules a name is drawn by. */
const SOURCES = import.meta.glob<string>(['./naming.ts', './names.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const POOL_KEYS = Object.keys(NAME_POOLS) as NamePoolKey[];
const LEANING = KINDS.filter((kind) => kind.pool !== null);

describe('the word lists', () => {
  const lists: [string, readonly string[]][] = [
    ['adjectives', NAME_WORDS.adjectives],
    ['nouns', NAME_WORDS.nouns],
    ...POOL_KEYS.flatMap((key): [string, readonly string[]][] => [
      [`${key} adjectives`, NAME_POOLS[key].adjectives],
      [`${key} nouns`, NAME_POOLS[key].nouns],
    ]),
  ];

  it.each(lists)('has in its %s no word twice, each one capitalized word', (_, list) => {
    expect(new Set(list).size).toBe(list.length);
    for (const word of list) expect(word).toMatch(/^[A-Z][a-z]{2,12}$/);
  });

  it.each(POOL_KEYS)('has enough words in the %s pool, none of them the thing itself', (key) => {
    const { adjectives, nouns } = NAME_POOLS[key];
    expect(adjectives.length).toBeGreaterThanOrEqual(DRAWN.poolWords);
    expect(nouns.length).toBeGreaterThanOrEqual(DRAWN.poolWords);
    for (const word of [...adjectives, ...nouns]) {
      for (const literal of LITERAL[key]) expect(word.toLowerCase()).not.toContain(literal);
    }
    // A name that leans twice on one pool never says one word twice.
    expect(adjectives.filter((word) => nouns.includes(word))).toEqual([]);
  });

  it('has a kind leaning toward every pool', () => {
    expect(new Set(LEANING.map((kind) => kind.pool))).toEqual(new Set(POOL_KEYS));
  });
});

/** The pools a flake leans toward when these cuts are made among wordless ones. */
const pools = (cuts: CutSource[]): NamePoolKey[] =>
  leaningsOf(sheet(6, [...filler(4, 0), ...cuts])).map((l) => l.pool);

describe('the name draw', () => {
  it('reads nothing from the paper', () => {
    const sources = Object.values(SOURCES);
    expect(sources).toHaveLength(2);
    for (const source of sources) {
      expect(source.length).toBeGreaterThan(0);
      expect(source).not.toMatch(/from '\.\/paper\.ts'/);
      expect(source).not.toMatch(/replayDocument|applyCut|traitsOf/);
    }
  });

  it.each(KINDS.map((kind) => [kind.key, kind] as const))(
    'finds what a flake with %s leans toward, and gives it a fixed name',
    (key, kind) => {
      const first = kind.make(0);
      expect(leaningsOf(first)).toEqual(
        kind.pool ? [{ pool: kind.pool, weight: kind.weight }] : [],
      );
      expect(nameOf(first).name).toBe(FIRST_NAMES[key]);
    },
  );

  it('gives a name to every kind, and no more', () => {
    expect(Object.keys(FIRST_NAMES)).toEqual(KINDS.map((kind) => kind.key));
  });

  it('takes the stamp and the motif used most, the earlier in its list on a tie', () => {
    expect(pools([stamped('moon', 1), stamped('heart', 2), stamped('moon', 3)])).toEqual(['moon']);
    expect(pools([stamped('moon', 1), stamped('heart', 2)])).toEqual(['heart']);
    expect(pools([patterned('ripples', 1), patterned('spirals', 2)])).toEqual(['spirals']);
    // Close shapes share a pool, and a pool is a leaning once.
    expect(pools([stamped('star5', 1), patterned('stars', 2), worn('stamps', 3, 'star6')])).toEqual(
      ['star'],
    );
    // Every decoration worn is a leaning, in the order of the style list.
    expect(pools([worn('scallops', 1), worn('beads', 2), worn('stamps', 3, 'tree')])).toEqual([
      'beads',
      'scallops',
      'tree',
    ]);
  });

  it('counts the cuts after the starting shape, and gives an uncut sheet only its own leanings', () => {
    expect(leaningsOf({ version: 1, n: 6, cuts: [] })).toEqual([]);
    expect(leaningsOf(sheet(8, [], 'round')).map((l) => l.pool)).toEqual(['eight', 'round']);
    // The starting shape is a scissors cut, and not one of the person's.
    expect(leaningsOf(sheet(6, [stamped('heart', 1)], 'pointed')).map((l) => l.pool)).toEqual([
      'heart',
      'few',
      'pointed',
    ]);
    expect(leaningsOf(sheet(6, filler(NAMING.few, 0))).map((l) => l.pool)).toEqual(['few']);
    expect(leaningsOf(sheet(6, filler(NAMING.few + 1, 0)))).toEqual([]);
    expect(leaningsOf(sheet(6, filler(NAMING.many - 1, 0)))).toEqual([]);
  });

  it(
    `gives ${DRAWN.seeded.documents} seeded documents names that seldom repeat`,
    { timeout: DRAWN_TIMEOUT_MS },
    () => {
      const names = Array.from({ length: DRAWN.seeded.documents }, (_, seed) =>
        nameOf(dealt(seed)),
      );
      const counts = tally(names.map((named) => named.name));
      expect(counts.size).toBeGreaterThanOrEqual(DRAWN.seeded.different);
      expect(Math.max(...counts.values())).toBeLessThanOrEqual(DRAWN.seeded.most);
      for (const named of names) expect(named.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    },
  );

  it.each(LEANING.map((kind) => [kind.key, kind] as const))(
    `gives ${DRAWN.sharing.flakes} flakes with %s names of their own, leaning as often as the table says`,
    (_, kind) => {
      const flakes = Array.from({ length: DRAWN.sharing.flakes }, (_flake, i) => kind.make(i));
      expect(new Set(flakes.map(documentId)).size).toBe(flakes.length);
      const draws = flakes.map(drawName);
      const names = new Set(draws.map((d) => `${d.adjective} ${d.noun}`));
      expect(names.size).toBeGreaterThanOrEqual(DRAWN.sharing.different);
      for (const d of draws) {
        expect(d.adjective).not.toBe(d.noun);
        expect(d.adjective.slice(0, NAMING.root)).not.toBe(d.noun.slice(0, NAMING.root));
        // A word leans toward this flake's one pool or comes from the main lists.
        expect([null, kind.pool]).toContain(d.adjectiveFrom);
        expect([null, kind.pool]).toContain(d.nounFrom);
        const pool = NAME_POOLS[kind.pool!];
        expect(d.adjectiveFrom ? pool.adjectives : NAME_WORDS.adjectives).toContain(d.adjective);
        expect(d.nounFrom ? pool.nouns : NAME_WORDS.nouns).toContain(d.noun);
      }
    },
  );

  it('leans with no word, one word and both as often as the table says', () => {
    const draws = LEANING.flatMap((kind) =>
      Array.from({ length: DRAWN.sharing.flakes }, (_, i) => drawName(kind.make(i))),
    );
    const leans = (d: (typeof draws)[number]): number =>
      (d.adjectiveFrom ? 1 : 0) + (d.nounFrom ? 1 : 0);
    const share = (count: number): number =>
      draws.filter((d) => leans(d) === count).length / draws.length;
    const { of, plain, one } = NAMING.shares;
    expect(Math.abs(share(0) - plain / of)).toBeLessThan(DRAWN.shareSlack);
    expect(Math.abs(share(1) - one / of)).toBeLessThan(DRAWN.shareSlack);
    expect(Math.abs(share(2) - (of - plain - one) / of)).toBeLessThan(DRAWN.shareSlack);
    // With one word leaning, it is the adjective about as often as the noun.
    const single = draws.filter((d) => leans(d) === 1);
    const adjectives = single.filter((d) => d.adjectiveFrom).length / single.length;
    expect(Math.abs(adjectives - 0.5)).toBeLessThan(DRAWN.shareSlack);
  });

  it('weighs what a person chose three times what the sheet came with, and leans both words apart', () => {
    // A heart stamp among wordless cuts on a four-point sheet: two leanings, one of each weight.
    const draws = Array.from({ length: DRAWN.seeded.documents }, (_, i) =>
      drawName(sheet(4, [...filler(4, i), stamped('heart', i * DRAWN.step)])),
    );
    const single = draws.filter((d) => !d.adjectiveFrom !== !d.nounFrom);
    const hearts = single.filter((d) => (d.adjectiveFrom ?? d.nounFrom) === 'heart').length;
    expect(Math.abs(hearts / single.length - chosen / (chosen + given))).toBeLessThan(
      DRAWN.shareSlack,
    );
    const both = draws.filter((d) => d.adjectiveFrom && d.nounFrom);
    expect(both.length).toBeGreaterThan(0);
    for (const d of both) expect(d.adjectiveFrom).not.toBe(d.nounFrom);
  });
});
