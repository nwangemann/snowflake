// Golden papers: what each link fixture replays to, and what it is called.
//
// A failure here means a snowflake someone has saved, or a link someone has sent, would open
// as a different paper or under a different name. Stop and find the cause: a number in a core
// table (a stamp outline, a pattern's spacing or bridge, the kerf, the clean-up widths, a
// starting shape), the cutting or naming algorithm, the quantizing grid, or the clipping
// library. Do not update the table to make the test pass. The numbers change only when moving
// every existing snowflake is the intent, and then the old ones need a way to stay as they were.

import { describe, expect, it } from 'vitest';
import { LINK_FIXTURES } from './codec.fixtures.ts';
import { decode } from './codec.ts';
import { replayDocument, validateDocument, type CutSource } from './document.ts';
import { currentPaper, newHistory } from './history.ts';
import { documentId, nameOf } from './naming.ts';
import { regionArea, type GridPoint, type Region } from './paper.ts';
import { STARTING_SHAPES, type StartingShape } from './shapes.ts';
import { OFFERED_ORDERS } from './symmetry.ts';
import { warpDocument } from './warp.ts';

interface Golden {
  /** The paper's area as a share of the uncut sheet. */
  area: number;
  /** Rings in the paper, and points in all of them. */
  rings: number;
  points: number;
  /** `paperHash` of the paper. */
  hash: string;
  /** `documentId`, and the name and number from `nameOf`. */
  id: string;
  name: string;
  number: number;
}

const GOLDEN: Record<string, Golden> = {
  scissors: {
    area: 0.879570293204,
    rings: 2,
    points: 16,
    hash: '04e61d9d',
    id: '85e9ce63-b097dd29-3b',
    name: 'Candlelit Riddle',
    number: 72197,
  },
  stamp: {
    area: 0.789155126479,
    rings: 3,
    points: 117,
    hash: 'a4a39a92',
    id: '216e106d-b6d07c5f-86',
    name: 'Winter Scone',
    number: 47311,
  },
  pattern: {
    area: 0.510091194916,
    rings: 7,
    points: 87,
    hash: 'bb3cc465',
    id: '3546c101-29e0999f-23',
    name: 'Clear Pinnacle',
    number: 92273,
  },
  keep: {
    area: 0.124624737038,
    rings: 2,
    points: 9,
    hash: '52c03544',
    id: 'cdabb5d2-3f9c8770-2d',
    name: 'Sleeping Mote',
    number: 33569,
  },
  patches: {
    area: 0.92286777561,
    rings: 35,
    points: 995,
    hash: 'fdf84f0d',
    id: '9a5146bb-11aae3dd-3f',
    name: 'Flaxen Letter',
    number: 15090,
  },
  order5: {
    area: 0.502812735654,
    rings: 5,
    points: 60,
    hash: '955ca111',
    id: '98bff1c4-22f077aa-3f',
    name: 'Heather Telescope',
    number: 90480,
  },
  order12: {
    area: 0.886478334456,
    rings: 4,
    points: 67,
    hash: 'b2c61867',
    id: '747d6ad0-c1a4dea6-62',
    name: 'Ember Path',
    number: 40079,
  },
  order4: {
    area: 0.732125071012,
    rings: 11,
    points: 138,
    hash: '15d1d598',
    id: '9341db7d-189ec91b-34',
    name: 'Verdant Toffee',
    number: 63486,
  },
  stamps: {
    area: 0.87514970923,
    rings: 13,
    points: 318,
    hash: '019c1ef0',
    id: '64cdb362-3faab500-97',
    name: 'Borrowed Fern',
    number: 62746,
  },
  motifs: {
    area: 0.917479411676,
    rings: 29,
    points: 460,
    hash: '1f7b94fd',
    id: 'e0ae321f-d881e5a9-75',
    name: 'Sprinkled Marzipan',
    number: 27918,
  },
  beads: {
    area: 0.882502597936,
    rings: 36,
    points: 489,
    hash: '708f774e',
    id: '77358450-eb756e9e-37',
    name: 'Lustrous Thistle',
    number: 81294,
  },
  scallops: {
    area: 0.787506306596,
    rings: 17,
    points: 327,
    hash: '7f7576a5',
    id: '41562236-2c61646c-82',
    name: 'Juniper Tidepool',
    number: 87650,
  },
  echo: {
    area: 0.474961818907,
    rings: 32,
    points: 404,
    hash: '886f1b3e',
    id: '4f98397-1c80dc21-48',
    name: 'Faithful Breeze',
    number: 11792,
  },
  graded: {
    area: 0.9156851516,
    rings: 20,
    points: 470,
    hash: 'c36ada5c',
    id: '8dfc83df-2664590d-4e',
    name: 'Abbey Postcard',
    number: 17047,
  },
  fill4: {
    area: 0.777738864542,
    rings: 36,
    points: 537,
    hash: 'ed835cb0',
    id: 'abbaefc0-b277da0a-2f',
    name: 'Sparkly Dusk',
    number: 28993,
  },
  stack8: {
    area: 0.832471556542,
    rings: 55,
    points: 866,
    hash: '20faccce',
    id: '9ab668c-5cf1a49e-83',
    name: 'Blithe Willow',
    number: 55784,
  },
  pinked6: {
    area: 0.876879330112,
    rings: 47,
    points: 401,
    hash: '900cc338',
    id: '469ee0a-2fac2d70-31',
    name: 'Glass Memory',
    number: 20975,
  },
  fringed5: {
    area: 0.888435329751,
    rings: 42,
    points: 1094,
    hash: 'e9bb181b',
    id: 'e8e60582-22f5b7bc-35',
    name: 'Kind Crown',
    number: 34566,
  },
  picots4: {
    area: 0.834481929176,
    rings: 74,
    points: 2254,
    hash: 'b88bd9ee',
    id: 'f26af5dd-d0184247-47',
    name: 'Buttoned Trinket',
    number: 85672,
  },
  rows12: {
    area: 0.920777957856,
    rings: 21,
    points: 653,
    hash: '60a627fe',
    id: 'f5331707-2eceff59-35',
    name: 'Nacreous Nightingale',
    number: 25575,
  },
  lace6: {
    area: 0.911836618762,
    rings: 41,
    points: 840,
    hash: 'cbb4d5eb',
    id: 'd024a960-d76a204e-24',
    name: 'Hilltop Haze',
    number: 92667,
  },
  frost5: {
    area: 0.918625686927,
    rings: 18,
    points: 630,
    hash: 'b87033b7',
    id: 'a7d1dda9-8f2c97f7-24',
    name: 'Waking Swatch',
    number: 88396,
  },
  folk8: {
    area: 0.943082930373,
    rings: 16,
    points: 403,
    hash: '8ef8057d',
    id: 'df9fe1b5-cdfcad4f-20',
    name: 'Blushing Purl',
    number: 23279,
  },
  night4: {
    area: 0.906178471676,
    rings: 26,
    points: 515,
    hash: '531a22f9',
    id: '375dcd29-ad3b05d7-27',
    name: 'Midwinter Dimple',
    number: 55551,
  },
  garden12: {
    area: 0.923994164848,
    rings: 13,
    points: 277,
    hash: '589c1a48',
    id: 'fab2092f-3a316279-27',
    name: 'Shawled Chimney',
    number: 24765,
  },
  ladder3: {
    area: 0.98671293868,
    rings: 19,
    points: 77,
    hash: 'cb24d5fd',
    id: '9e88f93e-97277660-17',
    name: 'Little Snowfall',
    number: 71184,
  },
  picots3: {
    area: 0.942161134905,
    rings: 1,
    points: 232,
    hash: '145982fb',
    id: '12b59913-3526a98d-16',
    name: 'Unadorned Secret',
    number: 35139,
  },
  pinked12: {
    area: 0.291514398844,
    rings: 1,
    points: 13,
    hash: 'aa00bb82',
    id: '5f2ba425-3ea2140f-3b',
    name: 'Pleated Mitten',
    number: 19868,
  },
  pinked8: {
    area: 0.881036295543,
    rings: 1,
    points: 65,
    hash: '55275e72',
    id: 'e2ee9d05-edd3d973-5f',
    name: 'Sweet Parcel',
    number: 23857,
  },
  picots6: {
    area: 0.847948867431,
    rings: 2,
    points: 201,
    hash: 'd8009b0f',
    id: 'd380628d-6e69313b-2b',
    name: 'Bannered Northwind',
    number: 6168,
  },
  scallops6: {
    area: 0.91974689283,
    rings: 1,
    points: 151,
    hash: 'aad99b47',
    id: '2ad979ea-21d8464-29',
    name: 'Fireside Wisp',
    number: 89223,
  },
  teardrops6: {
    area: 0.796778907779,
    rings: 26,
    points: 469,
    hash: '02ce1709',
    id: '57642284-d3936f16-2b',
    name: 'Modest Vesper',
    number: 90303,
  },
  eyelets5: {
    area: 0.544509841391,
    rings: 12,
    points: 158,
    hash: '39a4573b',
    id: '8c3eadd8-7c9bf26a-1d',
    name: 'Homeward Swan',
    number: 15829,
  },
  stitches12: {
    area: 0.466716335736,
    rings: 15,
    points: 217,
    hash: 'c7e4ebb5',
    id: '897c5e01-7d73b787-5b',
    name: 'Blithe Brook',
    number: 56671,
  },
  moons4: {
    area: 0.794536721388,
    rings: 56,
    points: 2544,
    hash: '92c2d45f',
    id: '4ce32fc7-415a7d91-49',
    name: 'Forest Quadrille',
    number: 60390,
  },
  moons5: {
    area: 0.758554230653,
    rings: 41,
    points: 2625,
    hash: '33923a1e',
    id: 'c6ce91af-adc60cdd-4b',
    name: 'Firelit Campion',
    number: 66944,
  },
  pinked5: {
    area: 0.490927742758,
    rings: 1,
    points: 49,
    hash: '0b8ff527',
    id: '7180c8fd-fa04d583-7e',
    name: 'Pillowy Breeze',
    number: 62750,
  },
  hexagons6: {
    area: 0.923496105729,
    rings: 27,
    points: 192,
    hash: '568e7a90',
    id: 'bc463bec-9d345fee-49',
    name: 'Velvet Banner',
    number: 81717,
  },
  diamonds3: {
    area: 0.926427428609,
    rings: 40,
    points: 208,
    hash: '19dd765c',
    id: '37432ace-ca3b8790-4c',
    name: 'Snug Hare',
    number: 32890,
  },
  patch4: {
    area: 0.99413063332,
    rings: 5,
    points: 59,
    hash: '5edfb2b5',
    id: '5cfb726-808019a0-13',
    name: 'Evening Lace',
    number: 376,
  },
  stroke5: {
    area: 0.86099861299,
    rings: 1,
    points: 11,
    hash: '31e2610e',
    id: '8e9c8eef-1680f225-19',
    name: 'Hushed Notion',
    number: 53125,
  },
};

/**
 * Every sheet a snowflake can begin as: the id of its document, how many points its outline has as
 * a cut (none for the plain sheet, which has no cut) and the `paperHash` of its paper. A sheet is
 * known as round or pointed only by that outline, so one that moves turns every round or pointed
 * sheet already saved into a plain one with a cut in it.
 */
const SHEETS: Record<number, Record<StartingShape, readonly [string, number, string]>> = {
  4: {
    plain: ['73c05ac8-793ba222-3', 0, '6bea6b07'],
    round: ['9cb8bf36-ed1cc488-75', 29, 'e7e92a3f'],
    pointed: ['97adda34-c8411cca-16', 4, '5e2315bc'],
  },
  5: {
    plain: ['99c2d531-9f3e1c8b-3', 0, 'deb05f1e'],
    round: ['65c081fc-91c7569e-61', 24, 'dc0d950a'],
    pointed: ['c5721f8-c556e38e-16', 4, '4dbc55d9'],
  },
  6: {
    plain: ['bfc54f9a-2d36ad50-3', 0, '1daee6e1'],
    round: ['5c0c4c93-406ccc19-56', 21, '418e807f'],
    pointed: ['66dd3c2d-c6c16663-16', 4, '4e5f8881'],
  },
  8: {
    plain: ['dbb67124-41595f0e-3', 0, '649acdc2'],
    round: ['c9a8787a-8d506f20-4a', 18, '3dc1100f'],
    pointed: ['e02a574b-d415eb1-16', 4, '761af7ee'],
  },
  12: {
    plain: ['43ac8780-a94f756a-3', 0, 'ce2f75ab'],
    round: ['6d2dc874-18561d9a-39', 14, '9d96c413'],
    pointed: ['c1acdcef-e188d7d1-15', 4, 'b969bf80'],
  },
};

/**
 * A few of the papers at every other number of points that is offered, as the points dial shows
 * them: the name, the id and the `paperHash` each has there. A visitor can keep or send what the
 * dial shows, and the same snowflake must be shown the same way again. The least sizes in
 * `FORMAT_LIMITS` are among what decides it: a lower one is safe for what opens, and fails here.
 */
const WARPED: Record<string, Record<number, readonly [string, string, string]>> = {
  // Every tool on the widest wedge: everything shrinks, and a long stroke is divided and bent.
  order4: {
    5: ['Maypole Breeze', '918d183a-17edde00-7c', '2487e658'],
    6: ['Wishing Sorrel', '75f9ad80-e356964a-7d', '5c6249e7'],
    8: ['Firelit Galaxy', 'a201fa3a-d28b144c-7d', 'd21fa42f'],
    12: ['Pressed Oriel', '21a7d28c-be6859d6-72', 'db909bac'],
  },
  // A stamp so small that at 8 and 12 points it is held at the least size a stamp may have.
  keep: {
    4: ['Sparkling Crumb', 'ab7c6252-aafd6e88-81', '497a01fa'],
    5: ['Dulcet Nest', 'befc397-78da7e3d-70', '3f53f6b4'],
    8: ['Icy Kettle', 'af596f16-cfb9966c-7a', '37e31a7e'],
    12: ['Bright Berry', '7441b84d-c036c483-7b', '54b673d0'],
  },
  // Every pattern, whose patches at 12 points are held at the least size a patch may have.
  motifs: {
    5: ['Silken Aurora', 'ae4bab23-80828e95-75', '2fbc3fbe'],
    6: ['Hushed Snowball', '8b83e9ff-1a535141-76', '27cf46c3'],
    8: ['Speckled Toboggan', '6330eca8-dcbc4ba-77', '5113eabe'],
    12: ['Juniper Bubble', '95d38aeb-acc17cf1-77', '3239f2f9'],
  },
  // The same for the patch a decoration is kept to.
  patch4: {
    5: ['Heirloom Shore', 'c06896be-468ed480-13', '02720946'],
    6: ['Unhurried Wisp', '8aecbab4-4721ddf6-13', '51bb4f7e'],
    8: ['Still Brook', 'b633d985-cef18167-13', '97ec43b5'],
    12: ['Glacial Lane', 'fd559538-af3d6726-13', 'e99c7d12'],
  },
  // A pointed sheet: it stays a true star, and the cuts are bent between the two slanted rims.
  order5: {
    4: ['Lavender Nova', '32c25852-8e164b84-70', '65848a43'],
    6: ['Merry Stripe', '4f8e6ec3-195da629-72', '76775ed6'],
    8: ['Cedar Polaris', 'ed204ba4-337549b2-6c', '0e5d77d0'],
    12: ['Calendar Daybreak', '750c747e-91dde934-6b', 'cb00e3d7'],
  },
  // A round sheet: it stays a disc, and stamps by its edge keep their bearing to the center.
  stamp: {
    4: ['Charted Hymn', '4ac8a65a-a02bba70-a5', 'e26f561c'],
    5: ['Waking Nebula', '90e541f5-a185c5eb-91', 'b2ad48bf'],
    8: ['Snug Octet', '335ae3c3-b6776e89-7b', '2c9e9400'],
    12: ['Midwinter Meadow', '26f9711-c3c60dbb-6a', 'a09d3a84'],
  },
  // A round sheet on the narrowest wedge: every other is wider, so nothing grows.
  order12: {
    4: ['Dainty Glacier', 'e757082f-7c600691-dd', '63c8b8b6'],
    5: ['Pale Lighthouse', '6f4cf34e-45f617d4-c7', 'eddf22f9'],
    6: ['Pillowy Shimmer', '867ba936-d14f410c-ba', '3531d59e'],
    8: ['Falling Rivulet', 'a8cf015c-6632b1de-af', '39844bea'],
  },
  // A decorated paper: the decorations are worked out again on the paper as it is there.
  scallops: {
    4: ['Cherished Thimble', '7c40d7e5-dcd48ba3-9f', '00c7c6ff'],
    5: ['Flowering Doorstep', 'df4efb7-eff10d7d-8c', '902c9471'],
    8: ['Pearled Flounce', '6e09c517-e35846b1-77', '8c76ce4b'],
    12: ['Lamplit Hare', '77877a2c-1e8a95f2-66', 'f40703af'],
  },
  // A stroke from beyond the wedge: how a line is divided and how its far ends are turned back.
  stroke5: {
    4: ['Nimble Inkling', 'bb4dadb7-eddd9e25-bb', '0e6b5a5d'],
    6: ['Dainty Willow', 'bef467cb-45244efd-b2', '6ac97356'],
    8: ['Whittled Arbor', '6de42b11-411321e3-c0', '4d72a7bc'],
    12: ['Snowbound Crown', 'bf5790af-b64f7809-af', '63065f1b'],
  },
};

/** How near a replayed area must come to its golden share of the sheet. */
const AREA_TOLERANCE = 1e-9;

const before = (a: GridPoint, b: GridPoint): number => a.x - b.x || a.y - b.y;

/**
 * A paper's rings in an order of their own: each ring turned to start at its lowest point (by x,
 * then y), the rings sorted point by point. The direction of each ring is kept. Two regions that
 * differ only in where a ring starts or in which ring comes first hash alike.
 */
function settled(region: Region): Region {
  const rings = region.map((ring) => {
    let first = 0;
    ring.forEach((p, i) => {
      if (before(p, ring[first]!) < 0) first = i;
    });
    return ring.map((_, i) => ring[(first + i) % ring.length]!);
  });
  return rings.toSorted((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const d = before(a[i]!, b[i]!);
      if (d !== 0) return d;
    }
    return a.length - b.length;
  });
}

/** FNV-1a, 32 bits, over every ring's point count and its points on the paper's integer grid. */
function paperHash(region: Region): string {
  let h = 0x811c9dc5;
  const put = (v: number): void => {
    for (let k = 0; k < 4; k++) h = Math.imul(h ^ ((v >> (k * 8)) & 255), 0x01000193) >>> 0;
  };
  for (const ring of settled(region)) {
    put(ring.length);
    for (const p of ring) {
      put(p.x);
      put(p.y);
    }
  }
  return h.toString(16).padStart(8, '0');
}

describe('golden papers', () => {
  it('has a golden paper for every link fixture', () => {
    expect(Object.keys(GOLDEN)).toEqual(LINK_FIXTURES.map((f) => f.key));
  });

  it.each(LINK_FIXTURES.map((f) => [f.key, f] as const))(
    'replays %s to the same paper',
    (key, fixture) => {
      const golden = GOLDEN[key]!;
      const { papers } = replayDocument(fixture.document);
      expect(papers).toHaveLength(fixture.document.cuts.length + 1);
      const paper = papers.at(-1)!;
      const share = regionArea(paper) / regionArea(papers[0]!);
      expect(Math.abs(share - golden.area)).toBeLessThan(AREA_TOLERANCE);
      expect(paper).toHaveLength(golden.rings);
      expect(paper.reduce((sum, ring) => sum + ring.length, 0)).toBe(golden.points);
      expect(paperHash(paper)).toBe(golden.hash);
    },
    20_000,
  );

  it.each(LINK_FIXTURES.map((f) => [f.key, f] as const))(
    'replays the link text of %s to the same paper',
    async (key, fixture) => {
      for (const text of [fixture.raw, fixture.deflated]) {
        const document = await decode(text);
        expect(document).not.toBeNull();
        expect(paperHash(replayDocument(document!).papers.at(-1)!)).toBe(GOLDEN[key]!.hash);
      }
    },
    20_000,
  );

  it.each(LINK_FIXTURES.map((f) => [f.key, f] as const))(
    'gives %s the same id, name and number',
    (key, fixture) => {
      const golden = GOLDEN[key]!;
      const named = nameOf(fixture.document);
      expect(documentId(fixture.document)).toBe(golden.id);
      expect(named.name).toBe(golden.name);
      expect(named.number).toBe(golden.number);
    },
  );

  it('begins every sheet with the same outline, at every order that is offered', () => {
    for (const n of OFFERED_ORDERS) {
      for (const shape of STARTING_SHAPES) {
        const h = newHistory(n, shape);
        const [cut] = h.doc.cuts;
        const points = cut?.tool === 'scissors' ? cut.points.length : 0;
        expect([documentId(h.doc), points, paperHash(currentPaper(h))], `${n} ${shape}`).toEqual(
          SHEETS[n]![shape],
        );
      }
    }
  });

  it('reads a decoration that leaves out its lattice, stamp or patches as it always has', () => {
    // Saved work may lack them: honeycomb, the first stamp and the whole sheet are meant.
    let left = 0;
    for (const { key, document } of LINK_FIXTURES) {
      const cuts = document.cuts.map((source): CutSource => {
        if (source.tool !== 'decor') return source;
        const spec = { ...source.spec };
        if (spec.lattice === 'honeycomb') delete spec.lattice;
        if (spec.stamp === 'circle') delete spec.stamp;
        if (spec.patches?.length === 0) delete spec.patches;
        left += Object.keys(source.spec).length - Object.keys(spec).length;
        return { ...source, spec };
      });
      expect(validateDocument({ ...document, cuts }), key).toEqual(document);
    }
    expect(left).toBeGreaterThan(20);
  });

  it.each(Object.keys(WARPED))(
    'shows %s at every other number of points as it always has',
    (key) => {
      const { document } = LINK_FIXTURES.find((f) => f.key === key)!;
      const shown = OFFERED_ORDERS.filter((n) => n !== document.n).map((n) => {
        const warped = warpDocument(document, n)!;
        const paper = replayDocument(warped).papers.at(-1)!;
        return [n, [nameOf(warped).name, documentId(warped), paperHash(paper)]];
      });
      expect(Object.fromEntries(shown)).toEqual(WARPED[key]);
    },
    20_000,
  );
});
