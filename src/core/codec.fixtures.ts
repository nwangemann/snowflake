// Link fixtures for the tests: share-link texts as the codec wrote them, each beside the
// document it decodes to. They stand for links already sent and snowflakes already saved, so
// a fixture is never edited or removed: a new kind of cut gets a new fixture, appended. The
// first ten were written before decorations existed and hold none; the rest wear them. From
// `ladder3` on, each was chosen because it moves when a number in the engine changes that moves
// none of the fixtures before it; `patch4` and `stroke5` do so at another number of points.
//
// Every number is written in whole steps of the grid a link stores (a length in 1/16384, an
// angle in 1/4096 of a turn, a stretch or density in 1/256), spelled out here so the documents
// do not move when a table in the code does. The `raw` text must come back byte for byte when
// its document is encoded again without compression. The `deflated` text is only ever decoded:
// a platform's deflate may write the same bytes another way.

import type { DecorStyle, FillLattice, Place } from './decor.ts';
import type { CutSource, FlakeDocument } from './document.ts';
import type { Motif, Patch } from './patterns.ts';
import type { StartingShape } from './shapes.ts';
import type { StampId } from './stamps.ts';
import type { Vec2 } from './symmetry.ts';

const length = (steps: number): number => steps / 16384 + 0;
const turn = (steps: number): number => (steps / 4096) * (Math.PI * 2);
const ratio = (steps: number): number => steps / 256 + 0;

/** A scissors cut from its points as x, y, x, y, … in length steps. */
function scissors(closed: boolean, keep: 0 | 1, flat: number[]): CutSource {
  const points: Vec2[] = [];
  for (let i = 0; i < flat.length; i += 2) points.push([length(flat[i]!), length(flat[i + 1]!)]);
  return { tool: 'scissors', closed, points, keep };
}

/** A stamp from x, y and size in length steps, stretch in ratio steps and rotation in turn steps. */
function stamp(
  id: StampId,
  x: number,
  y: number,
  size: number,
  stretch: number,
  rotation: number,
  keep: 0 | 1,
): CutSource {
  return {
    tool: 'stamp',
    placement: {
      stamp: id,
      x: length(x),
      y: length(y),
      size: length(size),
      stretch: ratio(stretch),
      rotation: turn(rotation),
    },
    keep,
  };
}

/** A pattern from density in ratio steps, angle in turn steps and patches as [shape, x, y, size]. */
function pattern(
  motif: Motif,
  density: number,
  angle: number,
  patches: [Patch['shape'], number, number, number][],
): CutSource {
  return {
    tool: 'pattern',
    spec: {
      motif,
      density: ratio(density),
      angle: turn(angle),
      patches: patches.map(([shape, x, y, size]) => ({
        shape,
        x: length(x),
        y: length(y),
        size: length(size),
      })),
    },
    keep: 0,
  };
}

/**
 * A decoration from its amount in ratio steps, its depth in length steps and the patches it is
 * kept to as [shape, x, y, size]; a fill on a lattice names it, a row of a stamp its stamp.
 */
function decor(
  style: DecorStyle,
  where: Place,
  amount: number,
  depth: number,
  patches: [Patch['shape'], number, number, number][] = [],
  lattice?: FillLattice,
  unit?: StampId,
): CutSource {
  return {
    tool: 'decor',
    spec: {
      style,
      where,
      amount: ratio(amount),
      depth: length(depth),
      ...(lattice ? { lattice } : {}),
      ...(unit ? { stamp: unit } : {}),
      patches: patches.map(([shape, x, y, size]) => ({
        shape,
        x: length(x),
        y: length(y),
        size: length(size),
      })),
    },
    keep: 0,
  };
}

export interface LinkFixture {
  key: string;
  /** What the document's sheet started as. */
  shape: StartingShape;
  document: FlakeDocument;
  /** The link text without compression. */
  raw: string;
  /** The link text deflated: decoded only. */
  deflated: string;
}

export const LINK_FIXTURES: readonly LinkFixture[] = [
  {
    // Scissors only, on the plain sheet: a notch from a fold edge, a closed hole and a corner off the rim.
    key: 'scissors',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        scissors(false, 0, [9011, -492, 9503, 1147, 10486, 1638, 11469, -492]),
        scissors(true, 0, [4915, 655, 6881, 819, 6554, 2130, 5407, 1966]),
        scissors(false, 0, [14746, -328, 13763, 983, 15237, 1638, 16712, 1311]),
      ],
    },
    raw: 'rAQYDAATmjAHXB9gHzhmuD9YHrg-jIQgE5kyeCtweyAKNBb4U9RHHAgAEtOYBjwWtD74UhBeeCoYXjQU',
    deflated:
      'zATsAxP8BBgMABOaMAdcH2AfOGa4P1geuD6MhCATmTJ4K3B7IAo0FvhT1EccCAAS05gGPBa0PvhSEF54KhheNBQ',
  },
  {
    // Stamps only, on the round sheet.
    key: 'stamp',
    shape: 'round',
    document: {
      version: 1,
      n: 6,
      cuts: [
        scissors(
          true,
          0,
          [
            14171, -709, 14187, -218, 14186, 274, 14168, 765, 14133, 1255, 14081, 1744, 14013, 2231,
            13927, 2715, 13824, 3195, 13705, 3672, 13570, 4145, 13418, 4612, 13251, 5074, 13067,
            5530, 12867, 5980, 12653, 6422, 12423, 6856, 12178, 7282, 11918, 7700, 15138, 9780,
            18000, -901,
          ],
        ),
        stamp('heart', 8192, 2130, 2294, 256, 0, 0),
        stamp('star6', 11796, 3277, 1966, 320, 100, 0),
        stamp('moon', 4915, 0, 1638, 192, 3000, 0),
        stamp('tree', 13435, 328, 2621, 256, 1024, 0),
      ],
    },
    raw: 'rAQYFCBW23QGJCyDWBwHYByPWB0XUB2fSB4cBzgerAcgHzQHAB-0BugeNArIHrwKmB80CnAfvApAHjwOEB6sD9AbLA-QG6QPUBocExAaoMsAg3CzxpgEBBoCAAaQh7COAAgABBai4AZoz3B7AAmQBCOZMAMwZwAG4FwEK9tEBkAX6KIACgAg',
    deflated:
      'zAYYAef8BBgUIFbbdAYkLINYHAdgHI9YHRdQHZ9IHhwHOB6sByAfNAcAH7QG6B40CsgevAqYHzQKcB-8CkAePA4QHqwP0BssD5AbpA9QGhwTEBqgywCDcLPGmAQEGgIABpCHsI4ACAAEFqLgBmjPcHsACZAEI5kwAzBnAAbgXAQr20QGQBfoogAKACA',
  },
  {
    // One pattern of one patch, on the pointed sheet.
    key: 'pattern',
    shape: 'pointed',
    document: {
      version: 1,
      n: 6,
      cuts: [
        scissors(true, 0, [16384, 0, 18022, 0, 14630, 10524, 5999, 4210]),
        pattern('dots', 128, 0, [['circle', 7373, 1966, 1802]]),
      ],
    },
    raw: 'rAQYCCASAgAIAzBkA_zS4pAHthgHTYgIAgAEAAQCac9welBw',
    deflated: 'zY2Rj4mBpaGBiOCPJ8N9kxxLGt22Ml5OYGBoYGRgZZhXfkZsiAwA',
  },
  {
    // Cuts that keep the other piece: a stroke and a stamp with `keep: 1`, then a small stamp.
    key: 'keep',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        scissors(false, 1, [9830, -492, 10158, 2458, 9503, 4096, 9830, 6554]),
        stamp('hexagon', 5734, 1638, 1638, 704, 1024, 1),
        stamp('diamond', 3277, 819, 655, 256, 0, 0),
      ],
    },
    raw: 'rAQYDBATMmQHXB5AFjC6dCswZjgW0JgUDzFnMGcwZwAWACAEBmjPmDJ4KgAIA',
    deflated: 'zY2RjZmE5M5PxOvsE1h69uVxnJPtYt6ixMp-JPCN5RvIAawMHI-Ms42c887gamBgA',
  },
  {
    // Two patterns of several patches each, round and square.
    key: 'patches',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        pattern('ripples', 192, 300, [
          ['circle', 6554, 1638, 1475],
          ['square', 9830, 2294, 1638],
          ['circle', 12780, 4096, 1966],
          ['square', 13926, 983, 819],
        ]),
        pattern('honeycomb', 256, 4000, [
          ['circle', 4096, 983, 1311],
          ['circle', 11469, 819, 983],
        ]),
      ],
    },
    raw: 'rAQYCAgfAAawCBAC0ZswZhhcBzJkB7CPMGQDYxwGAQNweAczZAa4P5gwCAYACoB8CAIBArg--FACaswHmDK4P',
    deflated:
      'zAT8AwP8BBgICB8ABrAIEALRmzBmGFwHMmQHsI8wZANjHAYBA3B4BzNkBrg_mDAIBgAKgHwIAgECuD74UAJqzAeYMrg8',
  },
  {
    // Order 5, pointed, with every tool.
    key: 'order5',
    shape: 'pointed',
    document: {
      version: 1,
      n: 5,
      cuts: [
        scissors(true, 0, [16384, 0, 18022, 0, 13450, 11996, 5140, 4595]),
        scissors(false, 0, [8192, -328, 8520, 1638, 9830, -328]),
        stamp('star5', 4915, 1638, 1966, 256, 200, 0),
        pattern('chevrons', 128, 512, [['square', 5898, 2294, 3277]]),
      ],
    },
    raw: 'rAQUECASAgAIAzBkAt0e4uwHrgQHRcwADgIABjwWQBdwevBTbHgEE5kzMGdwegALIAQIDgAGABAEBlFzsI5oz',
    deflated:
      'zAT8AwP8BBQQIBICAAgDMGQC3R7i7AeuBAdFzAAOAgAGPBZAF3B68FNseAQTmTMwZ3B6AAsgBAgOAAYAEAQGUXOwjmjM',
  },
  {
    // Order 12, round, with every tool.
    key: 'order12',
    shape: 'round',
    document: {
      version: 1,
      n: 12,
      cuts: [
        scissors(
          true,
          0,
          [
            15806, -791, 15823, -271, 15824, 250, 15807, 770, 15773, 1289, 15722, 1807, 15654, 2323,
            15569, 2837, 15468, 3347, 15349, 3854, 15214, 4357, 15063, 4855, 17153, 5529, 18000,
            -901,
          ],
        ),
        stamp('drop', 9830, 1311, 1638, 256, 1024, 0),
        scissors(true, 0, [12780, 819, 14746, 1311, 13435, 2621]),
        pattern('diamonds', 128, 0, [['circle', 5734, 737, 1475]]),
      ],
    },
    raw: 'rAQwECA789gGtDCKQCAKSCCGQCEOOCGWMCIcBiAipAYQIyQH8B-0B9geNAu4HrQLkB9QgxAqeDbtkAQfMmQG-FMwZgAKACAgD2McB5gzcHtgHvRS8FAIEgAEAAQDMWcILhhc',
    deflated:
      'zAWIAnf8BDAQIDvz2Aa0MIpAIApIIIZAIQ44IZYwIhwGICKkBhAjJAfwH7QH2B40C7getAuQH1CDECp4Nu2QBB8yZAb4UzBmAAoAICAPYxwHmDNwe2Ae9FLwUAgSAAQABAMxZwguGFw',
  },
  {
    // Order 4, plain, with every tool.
    key: 'order4',
    shape: 'plain',
    document: {
      version: 1,
      n: 4,
      cuts: [
        stamp('leaf', 9830, 4915, 4915, 128, 600, 0),
        scissors(false, 0, [4915, -328, 5734, 2458, 3277, 4915]),
        pattern('stars', 154, 128, [
          ['square', 12288, 3277, 2458],
          ['circle', 7373, 4915, 1638],
        ]),
      ],
    },
    raw: 'rAQQDAQnMmQHmTOZMgAHYBAAD5kyPBeYMxCuxJrImAgWaAYABAgGAwAGaM7QmAJpz5kzMGQ',
    deflated: 'zATQAy_8BBAMBCcyZAeZM5kyAAdgEAAPmTI8F5gzEK7EmsiYCBZoBgAECAYDAAZoztCYAmnPmTMwZ',
  },
  {
    // Every stamp once, on the plain sheet.
    key: 'stamps',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        stamp('circle', 3277, 819, 1147, 256, 0, 0),
        stamp('diamond', 4915, 819, 1147, 384, 256, 0),
        stamp('triangle', 6554, 819, 1147, 256, 512, 0),
        stamp('hexagon', 8192, 819, 1147, 192, 100, 0),
        stamp('star5', 9830, 819, 1147, 256, 2048, 0),
        stamp('star6', 11469, 819, 1147, 320, 0, 0),
        stamp('heart', 13107, 819, 1147, 256, 3072, 0),
        stamp('drop', 14746, 819, 1147, 256, 700, 0),
        stamp('moon', 6554, 2621, 1147, 256, 1500, 0),
        stamp('leaf', 8192, 2621, 1147, 512, 3900, 0),
        stamp('tree', 9830, 2621, 1147, 256, 0, 0),
        stamp('chevron', 11796, 2621, 1147, 256, 1024, 0),
      ],
    },
    raw: 'rAQYMAQCaM-YM9hGAAgABAeZM5gz2EYADgAIBArRm5gz2EYACgAQBA4CAAeYM9hHAAWQBBMyZAeYM9hGAAoAQAQWaswHmDPYRwAIAAQbmzAHmDPYRgAKAGAEHtOYB5gz2EYACvAUBCLRm-ij2EYAC3AsBCYCAAfoo9hGABLweAQrMmQH6KPYRgAIAAQuouAH6KPYRgAKACA',
    deflated:
      'zY2TjYWSYZfyM55tgAxMDI-MzHzCTuYGJkWlLGkS4gYWRuaGBEcQ5wJjCyHJmJiNUQoCRddZmiAQTAyPbszMwCQlG9i3PoJw9rIwcW9J-aYDYd7gZORsaGMEclj1yjFxnZkI4TAyM3Ct2QNkNHAA',
  },
  {
    // Every motif once, each through one patch, at order 4.
    key: 'motifs',
    shape: 'plain',
    document: {
      version: 1,
      n: 4,
      cuts: [
        pattern('dots', 128, 0, [['circle', 4096, 1638, 1311]]),
        pattern('honeycomb', 192, 200, [['square', 7045, 1638, 1311]]),
        pattern('dashes', 64, 400, [['circle', 9994, 1638, 1311]]),
        pattern('chevrons', 256, 600, [['square', 12943, 1638, 1311]]),
        pattern('diamonds', 0, 800, [['circle', 6226, 4424, 1311]]),
        pattern('stars', 128, 1000, [['square', 9011, 4424, 1311]]),
        pattern('spirals', 160, 1200, [['circle', 11796, 3277, 983]]),
        pattern('ripples', 224, 1400, [['square', 8192, 6881, 983]]),
      ],
    },
    raw: 'rAQQIAgCAAQABAIBAzBm-FAIBwAHIAQEBim7MGb4UAgJAkAMBAJScAcwZvhQCA4AC2AQBAZ7KAcwZvhQCBACgBgEApGGQRb4UAgWAAegHAQHmjAGQRb4UAgagAbAJAQCouAGaM64PAgfgAfgKAQGAgAHCa64P',
    deflated:
      'zY2ThYGJoYGRgZGhwOCO5T4SJ8QDjCUZGxq48MI_JYQIzI8OUOYxgHnMD0w0WRsZ5pyBcFoYFbIwMSxInuO4TYWJtYHzBzsj4rIcRzGVbwLiBk5FhxQ7GWcbr-JnYHzD-4GJkbGhgPJS9jh8A',
  },
  {
    // Beads on the plain sheet: a row inside the rim, then a sparser one round the window.
    key: 'beads',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        scissors(true, 0, [4915, 655, 6881, 819, 6554, 2130, 5407, 1966]),
        scissors(false, 0, [9011, -492, 9503, 1147, 10486, 1638, 11469, -492]),
        decor('beads', 'rim', 128, 819),
        decor('beads', 'windows', 77, 573),
      ],
    },
    raw: 'rAQYECATmTJ4K3B7IAo0FvhT1EccCAATmjAHXB9gHzhmuD9YHrg-jIQMAAIABswYAAwABTb0EAA',
    deflated: 'zATcAyP8BBgQIBOZMngrcHsgCjQW-FPURxwIABOaMAdcH2AfOGa4P1geuD6MhAwAAgAGzBgADAAFNvQQA',
  },
  {
    // Scallops on the round sheet, then beads round every edge, kept to a round and a square patch.
    key: 'scallops',
    shape: 'round',
    document: {
      version: 1,
      n: 6,
      cuts: [
        scissors(
          true,
          0,
          [
            14171, -709, 14187, -218, 14186, 274, 14168, 765, 14133, 1255, 14081, 1744, 14013, 2231,
            13927, 2715, 13824, 3195, 13705, 3672, 13570, 4145, 13418, 4612, 13251, 5074, 13067,
            5530, 12867, 5980, 12653, 6422, 12423, 6856, 12178, 7282, 11918, 7700, 15138, 9780,
            18000, -901,
          ],
        ),
        stamp('heart', 8192, 2130, 2294, 256, 0, 0),
        decor('scallops', 'rim', 128, 573),
        decor('beads', 'all', 201, 1100, [
          ['circle', 9830, 2458, 3277],
          ['square', 12288, 1638, 1638],
        ]),
      ],
    },
    raw: 'rAQYECBW23QGJCyDWBwHYByPWB0XUB2fSB4cBzgerAcgHzQHAB-0BugeNArIHrwKmB80CnAfvApAHjwOEB6sD9AbLA-QG6QPUBocExAaoMsAg3CzxpgEBBoCAAaQh7COAAgADAQCAAb0EAAMAAskBzAgCAMyZAbQmmjMBgMABzBnMGQ',
    deflated:
      'zAYIAff8BBgQIFbbdAYkLINYHAdgHI9YHRdQHZ9IHhwHOB6sByAfNAcAH7QG6B40CsgevAqYHzQKcB-8CkAePA4QHqwP0BssD5AbpA9QGhwTEBqgywCDcLPGmAQEGgIABpCHsI4ACAAMBAIABvQQAAwACyQHMCAIAzJkBtCaaMwGAwAHMGcwZ',
  },
  {
    // Echo at order 5 on the pointed sheet: round every edge at its least depth, inside the rim
    // at its greatest and fullest, and round the window.
    key: 'echo',
    shape: 'pointed',
    document: {
      version: 1,
      n: 5,
      cuts: [
        scissors(true, 0, [16384, 0, 18022, 0, 13450, 11996, 5140, 4595]),
        scissors(false, 0, [8192, -328, 8520, 1638, 9830, -328]),
        stamp('star5', 4915, 1638, 1966, 256, 200, 0),
        decor('echo', 'all', 179, 492),
        decor('echo', 'rim', 255, 1474),
        decor('echo', 'windows', 91, 800),
      ],
    },
    raw: 'rAQUGCASAgAIAzBkAt0e4uwHrgQHRcwADgIABjwWQBdwevBTbHgEE5kzMGdwegALIAQMCArMB7AMAAwIA_wHCCwADAgFboAYA',
    deflated:
      'zAUgAt_8BBQYIBICAAgDMGQC3R7i7AeuBAdFzAAOAgAGPBZAF3B68FNseAQTmTMwZ3B6AAsgBAwICswHsAwADAgD_AcILAAMCAVugBgA',
  },
  {
    // Graded fill at order 12 on the round sheet, on the honeycomb.
    key: 'graded',
    shape: 'round',
    document: {
      version: 1,
      n: 12,
      cuts: [
        scissors(
          true,
          0,
          [
            15806, -791, 15823, -271, 15824, 250, 15807, 770, 15773, 1289, 15722, 1807, 15654, 2323,
            15569, 2837, 15468, 3347, 15349, 3854, 15214, 4357, 15063, 4855, 17153, 5529, 18000,
            -901,
          ],
        ),
        stamp('drop', 9830, 1311, 1638, 256, 1024, 0),
        decor('graded', 'open', 128, 0, [], 'honeycomb'),
      ],
    },
    raw: 'rAQwDCA789gGtDCKQCAKSCCGQCEOOCGWMCIcBiAipAYQIyQH8B-0B9geNAu4HrQLkB9QgxAqeDbtkAQfMmQG-FMwZgAKACAMDA4ABAAAA',
    deflated:
      'zAU4Asf8BDAMIDvz2Aa0MIpAIApIIIZAIQ44IZYwIhwGICKkBhAjJAfwH7QH2B40C7getAuQH1CDECp4Nu2QBB8yZAb4UzBmAAoAIAwMDgAEAAAA',
  },
  {
    // Order 4: a fill on the square lattice kept to two patches, at an odd amount, then beads.
    key: 'fill4',
    shape: 'plain',
    document: {
      version: 1,
      n: 4,
      cuts: [
        scissors(false, 0, [4915, -328, 5734, 2458, 3277, 4915]),
        decor(
          'graded',
          'open',
          91,
          0,
          [
            ['circle', 9830, 4915, 4000],
            ['square', 6554, 1638, 2000],
          ],
          'dots',
        ),
        decor('beads', 'rim', 165, 492),
      ],
    },
    raw: 'rAQQDAAPmTI8F5gzEK7EmsiYDAwNbAAECAMyZAeZMwD4BtGbMGaAfAwAApQHsAwA',
    deflated: 'zY2RhZmB-5tPP-ozniPZGtU1qzMzM0QyMTAxnZjI-8zlgx7gl7YzkAnlmBoaljG-YGQA',
  },
  {
    // Order 8, a paper of several cuts wearing every style, one inside the other.
    key: 'stack8',
    shape: 'plain',
    document: {
      version: 1,
      n: 8,
      cuts: [
        scissors(true, 0, [8192, 819, 9830, 983, 9503, 2458, 8356, 2130]),
        stamp('moon', 5734, 1147, 1311, 256, 700, 0),
        stamp('diamond', 12780, 3604, 1475, 320, 1500, 0),
        scissors(false, 0, [11469, -492, 11960, 983, 12943, -492]),
        pattern('stars', 154, 128, [
          ['circle', 3604, 655, 1147],
          ['square', 11141, 2949, 983],
          ['circle', 6881, 1966, 819],
        ]),
        decor('beads', 'rim', 128, 819),
        decor('echo', 'rim', 128, 1229),
        decor('scallops', 'rim', 128, 573),
        decor('beads', 'windows', 201, 573),
        decor('graded', 'open', 128, 0, [], 'honeycomb'),
      ],
    },
    raw: 'rAQgKCASAgAHmDMwZyAKNBYYX9RGPBQEIzFn2Eb4UgAK8BQEB2McBqDiGF8AC3AsAA5qzAdcH1geGF64PhRcCBZoBgAEDAKg4ngr2EQGKrgGKLq4PAMJr3B7mDAMAAIABswYAAwIAgAHNCQADAQCAAb0EAAMAAckBvQQAAwMDgAEAAAA',
    deflated:
      'zY-Tg4mBpaGB8xnNG8gRTL2ub-FfBflZGjjOR3wT3iTQw7WFlZLxxnHGFRZv4AaY73AzMszYzXme_xt4mvo6_VZyJdRZjAyMzwwqLeVzfBBm71jF26a3jZziUfUfuGQ8zA0MD42Y2BmYmhgbGs5wMzIwMDYx7WRiYGRhPgmlm5gZGBgYGAA',
  },
  {
    // Order 6: a pinked rim, eyelets inside it, stitches round the window, a ring of beads.
    key: 'pinked6',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        scissors(true, 0, [9830, 1638, 11469, 1638, 11469, 3277, 9830, 3277]),
        decor('pinking', 'rim', 128, 492),
        decor('eyelets', 'rim', 128, 900),
        decor('stitches', 'windows', 179, 573),
        decor('rings', 'open', 91, 0),
      ],
    },
    raw: 'rAQYFCATMmQHMGc4ZAADOGc0ZAAMEAIAB7AMAAwcAgAGEBwADCAGzAb0EAAMNA1sAAA',
    deflated: 'zY2Rj5WA5M5PxjOQ5SQaGc5JnJRmYWRgaGN8wMzCzMzQwtrAzMHMwbmbcy8LAzMsczcAAAA',
  },
  {
    // Order 5: a fringe, teardrops round every edge, leaves kept to a patch deeper in, rays.
    key: 'fringed5',
    shape: 'plain',
    document: {
      version: 1,
      n: 5,
      cuts: [
        stamp('circle', 8192, 2458, 1638, 256, 0, 0),
        decor('fringe', 'rim', 91, 655),
        decor('teardrops', 'all', 128, 819),
        decor('leaves', 'rim', 201, 1474, [['circle', 11469, 3277, 6000]]),
        decor('rays', 'open', 128, 0),
      ],
    },
    raw: 'rAQUFAQCAgAG0JswZgAIAAwUAW48FAAMJAoABswYAAwoAyQHCCwEAmrMBmjPgXQMOA4ABAAA',
    deflated: 'zY2RlZWRoaGDconZGsoGJgZmVIbqflYGZk6mBcTMbAzMXw0nGQ9yMDLM2M84yfhDLzMfcwMjAAAA',
  },
  {
    // Order 4: picots, a ladder, two rows of stamps (one of them the first stamp of the list,
    // one round the window), three rings of beads and rays kept to a patch.
    key: 'picots4',
    shape: 'plain',
    document: {
      version: 1,
      n: 4,
      cuts: [
        scissors(true, 0, [6554, 1638, 8192, 1638, 8192, 3277, 6554, 3277]),
        decor('picots', 'rim', 128, 410),
        decor('ladder', 'rim', 128, 819),
        decor('stamps', 'rim', 128, 1400, [], undefined, 'heart'),
        decor('stamps', 'windows', 60, 655, [], undefined, 'circle'),
        decor('rings', 'open', 255, 0),
        decor('rays', 'open', 37, 0, [['square', 4915, 2458, 4915]]),
      ],
    },
    raw: 'rAQQHCAS0ZswZzBkAAM4ZyxkAAwYAgAGaAwADCwCAAbMGAAMMAIAB-AoGAAMMATyPBQAAAw0D_wEAAAMOAyUAAQHmTLQm5kw',
    deflated:
      'zY2Rh52DZknZG8owkA8M5ydOSDMxsDA2Ms5gZmLkZGhg3szEw8zA0MP7gAjEYbfpZGRiYeZn_MzIwMPMxqzIwMj7z2aL2zAcA',
  },
  {
    // Order 12: borders and fills at their fullest and least, where a wedge is narrowest.
    key: 'rows12',
    shape: 'plain',
    document: {
      version: 1,
      n: 12,
      cuts: [
        stamp('diamond', 9011, 1147, 1311, 256, 0, 0),
        decor('stitches', 'rim', 255, 492),
        decor('eyelets', 'all', 0, 1000),
        decor('stamps', 'rim', 255, 1474, [], undefined, 'moon'),
        decor('rings', 'open', 128, 0),
        decor('rays', 'open', 255, 0),
      ],
    },
    raw: 'rAQwGAQHmjAH2Eb4UgAIAAwgA_wHsAwADBwIA6AcAAwwA_wHCCwgAAw0DgAEAAAMOA_8BAAA',
    deflated: 'zY-RhY2R81sP4TXCfSAMTAzMHw3_GN8wMzOxMDC_YGZh5GP4zHuLmYGDmZW5gZGBg5mP-z8jAAAA',
  },
  {
    // Order 6: a window, then the parts of the set "lace" as the app first put it on.
    key: 'lace6',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        stamp('circle', 8192, 1638, 1311, 256, 0, 0),
        decor('scallops', 'rim', 90, 524),
        decor('eyelets', 'rim', 102, 737),
        decor('graded', 'open', 102, 0, [], 'honeycomb'),
      ],
    },
    raw: 'rAQYEAQCAgAHMGb4UgAIAAwEAWowEAAMHAGbhBQADAwNmAAAA',
    deflated: 'zY2RjYWRoaGA8I7lPpIGJgZmRIaqHhYGZnSHtISsDMzNzGgMDAwA',
  },
  {
    // Order 5: a window, then the parts of the set "frost" as the app first put it on.
    key: 'frost5',
    shape: 'plain',
    document: {
      version: 1,
      n: 5,
      cuts: [
        stamp('circle', 8192, 1638, 1311, 256, 0, 0),
        decor('pinking', 'rim', 77, 459),
        decor('echo', 'rim', 102, 492),
        decor('rays', 'open', 128, 0),
      ],
    },
    raw: 'rAQUEAQCAgAHMGb4UgAIAAwQATcsDAAMCAGbsAwADDgOAAQAA',
    deflated: 'zY2RlYWRoaGA8I7lPpIGJgZmFwfc0MwMzE0PaG2YGZj7mBkYGBgA',
  },
  {
    // Order 8: a window, then the parts of the set "folk" as the app first put it on.
    key: 'folk8',
    shape: 'plain',
    document: {
      version: 1,
      n: 8,
      cuts: [
        stamp('circle', 8192, 1638, 1311, 256, 0, 0),
        decor('stamps', 'rim', 192, 655, [], undefined, 'heart'),
        decor('stitches', 'rim', 128, 1311),
      ],
    },
    raw: 'rAQgDAQCAgAHMGb4UgAIAAwwAwAGPBQYAAwgAgAGfCgA',
    deflated: 'zY-RgZmRoaGA8I7lPpIGJgZmH4QBjPysbAzMHQwPjfC4GAA',
  },
  {
    // Order 4: a window, then the parts of the set "night" as the app first put it on.
    key: 'night4',
    shape: 'plain',
    document: {
      version: 1,
      n: 4,
      cuts: [
        stamp('circle', 8192, 1638, 1311, 256, 0, 0),
        decor('picots', 'rim', 128, 410),
        decor('stamps', 'rim', 192, 737, [], undefined, 'star6'),
        decor('rings', 'open', 128, 0),
      ],
    },
    raw: 'rAQQEAQCAgAHMGb4UgAIAAwYAgAGaAwADDADAAeEFBQADDQOAAQAA',
    deflated: 'zY2RhYWRoaGA8I7lPpIGJgZmNoYFxFjMDMw_DAcaHrKwMzLzMDYwMDAA',
  },
  {
    // Order 12: a window, then the parts of the set "garden" as the app first put it on.
    key: 'garden12',
    shape: 'plain',
    document: {
      version: 1,
      n: 12,
      cuts: [
        stamp('circle', 8192, 1638, 1311, 256, 0, 0),
        decor('fringe', 'rim', 128, 492),
        decor('teardrops', 'windows', 128, 492),
        decor('leaves', 'rim', 128, 819),
      ],
    },
    raw: 'rAQwEAQCAgAHMGb4UgAIAAwUAgAHsAwADCQGAAewDAAMKAIABswYA',
    deflated: 'zY-RhYWRoaGA8I7lPpIGJgZmVoYHxDTMDMycjhOZiaGDczMYAAA',
  },
  {
    // Order 3, whose sheet is a hexagon: a ladder round a window, its rungs a bridge apart.
    key: 'ladder3',
    shape: 'plain',
    document: {
      version: 1,
      n: 3,
      cuts: [
        stamp('chevron', 6561, 8446, 1625, 338, 3041, 0),
        decor('ladder', 'windows', 102, 492),
      ],
    },
    raw: 'rAQMCAQvCZvyDAbIZ0gLhFwMLAWbsAwA',
    deflated: 'zY2RmYuQ-lPanmXGT5CWmh-LM3Ixpb5gZAA',
  },
  {
    // Order 3: picots on a rim that turns toward the paper beside a fold, where the unit the first
    // one meets is its own mirror image.
    key: 'picots3',
    shape: 'plain',
    document: {
      version: 1,
      n: 3,
      cuts: [stamp('diamond', 7674, 380, 3871, 274, 3711, 0), decor('picots', 'rim', 102, 328)],
    },
    raw: 'rAQMCAQH0d_gFvjySAv8cAwYAZsgCAA',
    deflated: 'zY2RmYmT8Uv6DdZ_NJKb_MsxsDGknmBgA',
  },
  {
    // Order 12: a pinked rim on a narrow paper, where a bite's reach meets other edges; before it, a
    // stamp that misses the paper and must leave it as it was.
    key: 'pinked12',
    shape: 'pointed',
    document: {
      version: 1,
      n: 12,
      cuts: [
        scissors(true, 0, [16384, 0, 18022, 0, 16856, 6379, 7619, 2475]),
        stamp('drop', 11982, 2894, 1702, 274, 3997, 0),
        scissors(false, 0, [6530, 1190, 5160, 2802, 10027, -1432, 6530, 1190]),
        decor('pinking', 'rim', 0, 983),
      ],
    },
    raw: 'rAQwECASAgAIAzBkAmxLWY6mQAf88AQecuwGcLcwakgKdHwAEhGbMErMVmBmGTJNC0Tb8KAMEAADXBwA',
    deflated:
      'zATsAxP8BDAQIBICAAgDMGQCbEtZjqZAB_zwBB5y7AZwtzBqSAp0fAASEZswSsxWYGYZMk0LRNvwoAwQAANcHAA',
  },
  {
    // Order 8: pinking at its fullest, for the circles a bite is covered with to be tried.
    key: 'pinked8',
    shape: 'round',
    document: {
      version: 1,
      n: 8,
      cuts: [
        scissors(
          true,
          0,
          [
            15118, -757, 15135, -260, 15135, 238, 15119, 734, 15087, 1231, 15038, 1725, 14973, 2218,
            14892, 2709, 14795, 3196, 14683, 3681, 14554, 4161, 14409, 4637, 14249, 5107, 14074,
            5572, 13883, 6032, 13678, 6484, 16285, 7720, 18000, -901,
          ],
        ),
        stamp('heart', 11002, 3948, 2222, 221, 2159, 0),
        decor('pinking', 'rim', 256, 656),
      ],
    },
    raw: 'rAQgDCBKc7AHpCyLiBwDkBx_gBz_iB2HcB4EB2gehAdYHwQHOB98BygeBAsAHoQK4B78CrAfdAqIH_QKYB5kDiAfeKKgT5hrZhgEBBvSrAdg93CLdAe8QAwQAgAKQBQA',
    deflated:
      'zAV8AoP8BCAMIEpzsAekLIuIHAOQHH-AHP-IHYdwHgQHaB6EB1gfBAc4H3wHKB4ECwAehArgHvwKsB90Cogf9ApgHmQOIB94oqBPmGtmGAQEG9KsB2D3cIt0B7xADBACAApAFAA',
  },
  {
    // Order 6: picots at their fullest, on a rim that turns toward the paper: some are left out.
    key: 'picots6',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        stamp('triangle', 11007, 1981, 3099, 308, 2347, 0),
        scissors(false, 0, [13313, 5606, 9481, 5778, 8735, 7605, 13313, 5606]),
        decor('picots', 'rim', 256, 328),
      ],
    },
    raw: 'rAQYDAQL-qwH6HrYwtAKrEgAEgtABzFfvO9gC0wvGHMRHnR8DBgCAAsgCAA',
    deflated: 'zASsA1P8BBgMBAv6rAfoetjC0AqsSAASC0AHMV-872ALTC8YcxEedHwMGAIACyAIA',
  },
  {
    // Order 6: scallops at their fullest, held clear of their own mirror images at a fold.
    key: 'scallops6',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        stamp('tree', 4633, 61, 2286, 269, 1483, 0),
        scissors(false, 0, [10137, 4132, 7154, 6160, 12011, 1499, 10137, 4132]),
        decor('scallops', 'rim', 256, 328),
      ],
    },
    raw: 'rAQYDAQqySHrcI40CywsABLKeAchAzS7YH_JL6UijHZIpAwEAgALIAgA',
    deflated: 'zY2RjZuTa5FF1R7mX6TQ3A8umeYwnHM7q3ZD_5P3SY7HsJE1mRoYGphNMDAA',
  },
  {
    // Order 6: teardrops round the windows at their fullest, so at their least gap.
    key: 'teardrops6',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        stamp('drop', 9233, 2421, 3312, 167, 1875, 0),
        scissors(false, 0, [10459, 599, 7673, 748, 12644, 5413, 10459, 599]),
        decor('teardrops', 'windows', 256, 492),
      ],
    },
    raw: 'rAQYDAQeikAHqJeAzpwHTDgAEtqMBrgnDK6oC1k3ySJEim0sDCQGAAuwDAA',
    deflated: 'zASsA1P8BBgMBB6KQAeol4DOnAdMOAAS2owGuCcMrqgLWTfJIkSKbSwMJAYAC7AMA',
  },
  {
    // Order 5: eyelets round every edge at their least amount, so at their greatest gap.
    key: 'eyelets5',
    shape: 'pointed',
    document: {
      version: 1,
      n: 5,
      cuts: [
        scissors(true, 0, [16384, 0, 18022, 0, 13450, 11996, 5140, 4595]),
        decor('eyelets', 'all', 0, 1474),
      ],
    },
    raw: 'rAQUCCASAgAIAzBkAt0e4uwHrgQHRcwMHAgDCCwA',
    deflated: 'zY2Rl4mBpaGBiOCPJsN19x27G142MF4uZ2ZkYDnEzAAA',
  },
  {
    // Order 12: a pattern, stitches near their fullest, a graded fill, and a stamp across them all.
    key: 'stitches12',
    shape: 'pointed',
    document: {
      version: 1,
      n: 12,
      cuts: [
        scissors(true, 0, [16384, 0, 18022, 0, 16856, 6379, 7619, 2475]),
        scissors(false, 0, [7043, 867, 11911, 4105, 9977, 3597, 7043, 867]),
        pattern('stars', 217, 231, [
          ['circle', 8561, 2202, 1686],
          ['square', 12006, 2269, 2592],
        ]),
        decor('stitches', 'all', 172, 571),
        decor('graded', 'open', 191, 0, [], 'honeycomb'),
        stamp('leaf', 10244, 232, 3018, 185, 2896, 0),
      ],
    },
    raw: 'rAQwGCASAgAIAzBkAmxLWY6mQAf88AASGbsYNiEzMMpse9wfrLdMqAgXZAecBAgDihQG0IqwaAcy7AbojwCgDCAKsAbsEAAMDA78BAAAAAQmIoAHQA5QvuQHQFg',
    deflated:
      'zAVsApP8BDAYIBICAAgDMGQCbEtZjqZAB_zwABIZuxg2ITMwymx73B-st0yoCBdkB5wECAOKFAbQirBoBzLsBuiPAKAMIAqwBuwQAAwMDvwEAAAABCYigAdADlC-5AdAW',
  },
  {
    // Dense, order 4: rows of moons inside the rim and round the windows, then two rows of beads round
    // the windows there are by then.
    key: 'moons4',
    shape: 'plain',
    document: {
      version: 1,
      n: 4,
      cuts: [
        stamp('chevron', 13298, 1035, 3770, 352, 3281, 0),
        stamp('tree', 8990, 7881, 3215, 285, 1674, 0),
        stamp('tree', 5548, 1498, 3998, 236, 2101, 0),
        decor('stamps', 'rim', 118, 1112, [], undefined, 'moon'),
        decor('stamps', 'windows', 159, 933, [], undefined, 'moon'),
        decor('beads', 'windows', 151, 677),
        decor('beads', 'windows', 27, 807),
      ],
    },
    raw: 'rAQQHAQvkzwGWEPQ64ALRGQEKvIwBknueMp0Cig0BCthWtBe8PuwBtRADDAB22AgIAAMMAZ8BpQcIAAMAAZcBpQUAAwABG6cGAA',
    deflated:
      'zY2RhZ-R-cp5xmsAXqwdMFyUZufb0ME6qnmc0l6mLl5HrRtgW8T12bxi3CjDzMJTd4OBgYOZhnM-4lJ2DgZmBcTrjUlYQLb2cjQEA',
  },
  {
    // Dense, order 5: rows of moons at all three places, then an echo round the windows there are by
    // then.
    key: 'moons5',
    shape: 'plain',
    document: {
      version: 1,
      n: 5,
      cuts: [
        stamp('drop', 5281, 1123, 3150, 156, 630, 0),
        stamp('diamond', 12813, 3771, 4069, 216, 1027, 0),
        stamp('heart', 6533, 540, 3800, 356, 3484, 0),
        decor('stamps', 'rim', 134, 730, [], undefined, 'moon'),
        decor('stamps', 'windows', 216, 800, [], undefined, 'moon'),
        decor('stamps', 'all', 214, 1435, [], undefined, 'moon'),
        decor('echo', 'windows', 189, 1313),
      ],
    },
    raw: 'rAQUHAQfCUsYRnDGcAfYEAQGayAH2Oso_2AGDCAEGima4CLA75AKcGwMMAIYB2gUIAAMMAdgBoAYIAAMMAtYBmwsIAAMCAb0BoQoA',
    deflated:
      'zY2RlZ2Q_FHRMcI7hHMZvLIyMs04wfrM6ZX-DsZmDka0rbQfHBusnTHOkmXkY2hhvsXIwMPMw3mBcwAZiMF1jnM3NwcDMxLiXcSEXAwA',
  },
  {
    // Order 5, cut free of both folds, so the sheet opens into ten loose pieces: a pinked rim, whose
    // line closes on itself.
    key: 'pinked5',
    shape: 'round',
    document: {
      version: 1,
      n: 5,
      cuts: [
        scissors(
          true,
          0,
          [
            13238, -662, 13253, -203, 13252, 257, 13236, 716, 13203, 1175, 13154, 1632, 13090, 2087,
            13009, 2539, 12914, 2989, 12802, 3435, 12675, 3877, 12533, 4314, 12376, 4746, 12204,
            5172, 12017, 5592, 11816, 6006, 11601, 6412, 11372, 6810, 11129, 7200, 10872, 7582,
            10603, 7954, 10321, 8317, 14033, 11309, 18000, -901,
          ],
        ),
        scissors(false, 1, [-1638, 890, 19661, 890]),
        scissors(false, 0, [-803, -1683, 16429, 10837]),
        decor('pinking', 'rim', 105, 719),
      ],
    },
    raw: 'rAQUECBjszgGrCh6WBwGYBx-WB0GWB2GSB3-OB6EBiAe9AYQH3wH8Bv0B9AabAuoGuQLgBtcC1Ab1AsgGkQO8Bq0DrAbJA5wG5QOMBoEE_AWZBOgFswTWBYA64C7-PeO-AQQCyxn0DebMAgAAAsUMpRqgjQLQwwEDBABpzwUA',
    deflated:
      'zAX4Agf8BBQQIGOzOAasKHpYHAZgHH5YHQZYHYZIHf44HoQGIB70BhAffAfwG_QH0BpsC6ga5AuAG1wLUBvUCyAaRA7wGrQOsBskDnAblA4wGgQT8BZkE6AWzBNYFgDrgLv49474BBALLGfQN5swCAAACxQylGqCNAtDDAQMEAGnPBQA',
  },
  {
    // Order 6: a row of a stamp at its least amount on a paper with so many edges that it takes too
    // much even so, and is thinned.
    key: 'hexagons6',
    shape: 'plain',
    document: {
      version: 1,
      n: 6,
      cuts: [
        stamp('moon', 3398, 29, 1245, 161, 2956, 0),
        stamp('triangle', 14213, 3127, 1401, 304, 1439, 0),
        stamp('triangle', 5911, 1364, 955, 311, 221, 0),
        stamp('triangle', 10435, 2773, 1177, 387, 2569, 0),
        stamp('triangle', 9991, 358, 1010, 302, 1086, 0),
        decor('stamps', 'all', 0, 688, [], undefined, 'hexagon'),
      ],
    },
    raw: 'rAQYGAQiMNTq6E6EBjBcBAoreAe4w8hWwAp8LAQKuXKgV9g63At0BAQKGowGqK7ISgwOJFAECjpwBzAXkD64CvggDDAIAsAUDAA',
    deflated:
      'zAUkAtv8BBgYBCIw1OroToQGMFwECit4B7jDyFbACnwsBAq5cqBX2DrcC3QEBAoajAaorshKDA4kUAQKOnAHMBeQPrgK-CAMMAgCwBQMA',
  },
  {
    // Order 3: a row of a stamp round windows that stand high in the widest wedge there is.
    key: 'diamonds3',
    shape: 'plain',
    document: {
      version: 1,
      n: 3,
      cuts: [
        stamp('triangle', 9104, 10168, 1420, 231, 2117, 0),
        stamp('hexagon', 7537, 4290, 1182, 316, 3028, 0),
        stamp('tree', 10799, 2441, 1329, 182, 629, 0),
        stamp('hexagon', 9711, 1051, 1855, 252, 1592, 0),
        stamp('circle', 11318, 7584, 1664, 354, 3739, 0),
        decor('stamps', 'windows', 26, 608, [], undefined, 'diamond'),
      ],
    },
    raw: 'rAQMGAQKgjgHwngGYFucBxRABA-J1hEO8ErwC1BcBCt6oAZIm4hS2AfUEAQPelwG2EP4c_AG4DAEA7LABwHaAGuICmx0DDAEa4AQBAA',
    deflated:
      'zAUwAs_8BAwYBAqCOAfCeAZgW5wHFEAED4nWEQ7wSvALUFwEK3qgBkibiFLYB9QQBA96XAbYQ_hz8AbgMAQDssAHAdoAa4gKbHQMMARrgBAEA',
  },
  {
    // Order 4: beads kept to one small patch by the rim. At 12 points a patch this small is held at the
    // least size there is.
    key: 'patch4',
    shape: 'plain',
    document: {
      version: 1,
      n: 4,
      cuts: [decor('beads', 'rim', 128, 819, [['circle', 12239, 3064, 1800]])],
    },
    raw: 'rAQQBAwAAgAGzBgEAnr8B8C-QHA',
    deflated: 'zY2RhZGZgaGDczMbIMG8_4wf9CTIA',
  },
  {
    // Order 5: one stroke that starts and ends more than a wedge past the fold edges, where a point is
    // turned back before it is bent, with steps too short to be divided and one just over a whole number.
    key: 'stroke5',
    shape: 'plain',
    document: {
      version: 1,
      n: 5,
      cuts: [scissors(false, 0, [4915, -4915, 4915, 3286, 5000, 3400, 5100, 3520, 1638, 8192])],
    },
    raw: 'rAQUBAAXmTOVMAJKAAaoB5AHIAfABizaASQ',
    deflated: 'zY2RlZGB95vPUh2FSA-MqxieMJxg_MHabNXgCAA',
  },
];
