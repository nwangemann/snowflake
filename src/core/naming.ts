// Name and number: every flake gets a gentle two-word name and a number, read
// from its codec bytes, so the same flake has the same name on every device.
//
// FNV-1a 32-bit over the uncompressed bytes, twice with two seeds. The
// adjective is ADJ[h1 % 48], the noun NOUN[(h1 >>> 8) % 48] and the number
// 1 + h2 % 99999. When the adjective and the noun come out the same word, the
// next noun in the list is taken. Both lists are a file format: changing one
// renames every flake.
//
// A flake also carries picks among a few things (`pickOf`): the first from the
// first hash, the second from the second, so the two do not go together.

import { documentBytes } from './codec.ts';
import type { FlakeDocument } from './document.ts';

export const NAMING = {
  /** The two FNV-1a seeds. */
  seeds: [0x811c9dc5, 0x01000193] as const,
  prime: 0x01000193,
  /** Numbers run from 1 to this. */
  numbers: 99999,
  /** The noun index uses the hash shifted down this far. */
  nounShift: 8,
  /** A pick among a few things uses the hash shifted down this far. */
  pickShift: 16,
} as const;

export const ADJ = [
  'Quiet',
  'Silver',
  'Frosted',
  'Midnight',
  'Gentle',
  'Northern',
  'Hollow',
  'Drifting',
  'Glass',
  'Woolen',
  'Starlit',
  'Early',
  'Hidden',
  'Pale',
  'Hushed',
  'Winter',
  'Evening',
  'Feathered',
  'Lantern',
  'Distant',
  'Sleeping',
  'Crystal',
  'Velvet',
  'Wandering',
  'First',
  'Lost',
  'Little',
  'Bright',
  'Still',
  'Paper',
  'Moonlit',
  'Dusky',
  'Tender',
  'Icy',
  'Soft',
  'Far',
  'Kind',
  'Slow',
  'Clear',
  'Snowy',
  'Amber',
  'Ember',
  'Hearth',
  'Candle',
  'Mitten',
  'Cedar',
  'Juniper',
  'Sleepy',
] as const;

export const NOUN = [
  'Lantern',
  'Star',
  'Feather',
  'Lace',
  'Window',
  'Sparrow',
  'Compass',
  'Ribbon',
  'Harbor',
  'Meadow',
  'Thistle',
  'Wreath',
  'Garland',
  'Comet',
  'Mirror',
  'Petal',
  'Crown',
  'Anchor',
  'Bell',
  'Fern',
  'Frost',
  'Glow',
  'Halo',
  'Kite',
  'Loom',
  'Mitten',
  'Nest',
  'Orbit',
  'Pine',
  'Quill',
  'River',
  'Sleigh',
  'Thimble',
  'Candle',
  'Violet',
  'Whisper',
  'Aurora',
  'Birch',
  'Cloud',
  'Dawn',
  'Ember',
  'Flurry',
  'Glacier',
  'Hearth',
  'Icicle',
  'Juniper',
  'Kettle',
  'Lullaby',
] as const;

/** FNV-1a, 32 bits, from `seed`. */
export function fnv1a(bytes: Uint8Array, seed: number): number {
  let h = seed >>> 0;
  for (const b of bytes) h = Math.imul(h ^ b, NAMING.prime) >>> 0;
  return h;
}

export interface FlakeName {
  /** "Quiet Lantern". */
  name: string;
  /** 1 to 99999. */
  number: number;
  /** "No. 48,213". */
  label: string;
}

/** Thousands grouped with commas, whatever the reader's locale. */
const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * A short text that stands for a document: both hashes and the byte length. The same cuts give
 * the same id everywhere; the shelf keeps one flake per id.
 */
export function documentId(doc: FlakeDocument): string {
  const bytes = documentBytes(doc);
  const [h1, h2] = NAMING.seeds.map((seed) => fnv1a(bytes, seed).toString(16));
  return `${h1}-${h2}-${bytes.length.toString(16)}`;
}

/**
 * Which of `count` things a document carries, 0 to count − 1: always the same one. The `second`
 * pick is read from the other hash, so it does not follow the first.
 */
export function pickOf(
  doc: FlakeDocument,
  count: number,
  which: 'first' | 'second' = 'first',
): number {
  const seed = NAMING.seeds[which === 'first' ? 0 : 1];
  return (fnv1a(documentBytes(doc), seed) >>> NAMING.pickShift) % count;
}

/** The name and number of a document. */
export function nameOf(doc: FlakeDocument): FlakeName {
  const bytes = documentBytes(doc);
  const h1 = fnv1a(bytes, NAMING.seeds[0]);
  const h2 = fnv1a(bytes, NAMING.seeds[1]);
  const adjective = ADJ[h1 % ADJ.length]!;
  let noun = (h1 >>> NAMING.nounShift) % NOUN.length;
  if (NOUN[noun] === adjective) noun = (noun + 1) % NOUN.length;
  const number = 1 + (h2 % NAMING.numbers);
  return { name: `${adjective} ${NOUN[noun]!}`, number, label: `No. ${grouped(number)}` };
}
