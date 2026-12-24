// Golden papers: what each link fixture replays to, and what it is called.
//
// A failure here means a snowflake someone has saved, or a link someone has sent, would open
// as a different paper or under a different name. Stop and find the cause: a number in a core
// table (a stamp outline, a pattern's spacing or bridge, the kerf, the clean-up widths, a
// starting shape), the cutting or naming algorithm, the quantising grid, or the clipping
// library. Do not update the table to make the test pass. The numbers change only when moving
// every existing snowflake is the intent, and then the old ones need a way to stay as they were.

import { describe, expect, it } from 'vitest';
import { LINK_FIXTURES } from './codec.fixtures.ts';
import { decode } from './codec.ts';
import { replayDocument } from './document.ts';
import { documentId, nameOf } from './naming.ts';
import { regionArea, type GridPoint, type Region } from './paper.ts';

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
    name: 'Winter Crumpet',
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
    name: 'Shimmering Dusk',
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
    name: 'Nacreous Trinket',
    number: 85672,
  },
  rows12: {
    area: 0.920777957856,
    rings: 21,
    points: 653,
    hash: '60a627fe',
    id: 'f5331707-2eceff59-35',
    name: 'Nacreous Mandala',
    number: 25575,
  },
  lace6: {
    area: 0.911836618762,
    rings: 41,
    points: 840,
    hash: 'cbb4d5eb',
    id: 'd024a960-d76a204e-24',
    name: 'Hilltop Marble',
    number: 92667,
  },
  frost5: {
    area: 0.918625686927,
    rings: 18,
    points: 630,
    hash: 'b87033b7',
    id: 'a7d1dda9-8f2c97f7-24',
    name: 'Waking Refrain',
    number: 88396,
  },
  folk8: {
    area: 0.943082930373,
    rings: 16,
    points: 403,
    hash: '8ef8057d',
    id: 'df9fe1b5-cdfcad4f-20',
    name: 'Humble Turnstile',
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
    name: 'Pressed Chimney',
    number: 24765,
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
});
