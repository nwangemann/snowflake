import { describe, expect, it } from 'vitest';
import { documentBytes } from './codec.ts';
import { LINK_FIXTURES } from './codec.fixtures.ts';
import type { FlakeDocument } from './document.ts';
import { documentId, nameOf, pickOf } from './naming.ts';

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
  };

describe('naming', () => {
  it('gives a fixed document a fixed name and number', () => {
    expect([...documentBytes(doc)]).toEqual([
      1, 6, 2, 0, 2, 128, 64, 255, 15, 128, 64, 128, 48, 1, 6, 128, 192, 1, 128, 32, 128, 32, 128,
      2, 0,
    ]);
    expect(nameOf(doc)).toEqual({ name: 'Sleeping Fern', number: 79231, label: 'No. 79,231' });
    expect(nameOf({ version: 1, n: 6, cuts: [] })).toEqual({
      name: 'Hearth Lullaby',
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
