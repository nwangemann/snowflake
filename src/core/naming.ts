// Name and number: every flake gets a gentle two-word name and a number, read
// from its codec bytes, so the same flake has the same name on every device.
//
// FNV-1a 32-bit over the uncompressed bytes, with two seeds for the number, the id and the
// picks, and a third for the name. The number is 1 + h2 % 99999.
//
// The name is two words. Often one of them has something to do with how the flake was made:
// the stamp or the motif it used most, a decoration it wears, scissors alone, few cuts or many,
// its points, its starting shape. Each of these leans toward a pool of words (`names.ts`). One
// name in four takes both words from the main lists; six in ten take one word, the adjective or
// the noun, from the pool of one leaning; the rest take both words from pools, of two different
// leanings when the flake has two. A flake with no leaning takes both words from the main lists.
// Among several leanings the ones a person chose (a stamp, a motif, a decoration, scissors alone)
// weigh three times the ones the sheet came with or the count gave. When the two words
// share a root ("Candlelit Candle"), the next noun in its list is taken.
//
// A leaning is read from the document's cut list alone, in whole numbers: never from the paper.
// What a cut leaves depends on geometry, and a value beside a threshold could fall either way on
// another device, which would give one link two names.
//
// Every choice is drawn, in a fixed order, from the third hash stirred once more for each draw.
// THE ORDER OF THE DRAWS, THE `NAMING` TABLE AND THE WORD LISTS ARE A FILE FORMAT, frozen at the
// first publication: a change to any of them renames flakes people have saved and shared.
//
// A flake also carries picks among a few things (`pickOf`): the first from the first hash, the
// second from the second, so the two do not go together. The id, the number and the picks do not
// depend on the name's draw.

import { documentBytes } from './codec.ts';
import { DECOR_STYLES } from './decor.ts';
import type { FlakeDocument } from './document.ts';
import { NAME_POOLS, NAME_POOL_OF, NAME_WORDS, type NamePoolKey } from './names.ts';
import { MOTIFS, type Motif } from './patterns.ts';
import { startingShape } from './shapes.ts';
import { STAMP_IDS, type StampId } from './stamps.ts';

export const NAMING = {
  /** The two FNV-1a seeds of the id, the number and the picks. */
  seeds: [0x811c9dc5, 0x01000193] as const,
  prime: 0x01000193,
  /** Numbers run from 1 to this. */
  numbers: 99999,
  /** A pick among a few things uses the hash shifted down this far. */
  pickShift: 16,
  /**
   * The name's own source of choices: a third FNV-1a seed, the step added before each draw, and
   * the shifts and multipliers that stir the sum into the value a choice is taken from.
   */
  draw: {
    seed: 0x9747b28c,
    step: 0x9e3779b9,
    shifts: [16, 13, 16] as const,
    mixers: [0x85ebca6b, 0xc2b2ae35] as const,
  },
  /** Of `of` names with a leaning: `plain` take no pool word, `one` take one, the rest two. */
  shares: { of: 100, plain: 25, one: 60 },
  /** How much a leaning weighs when the draw picks among several. */
  weights: {
    /** What the person chose: a stamp, a motif, a decoration, scissors alone. */
    chosen: 3,
    /** What came with the sheet or the count: few or many cuts, the points, the shape. */
    given: 1,
  },
  /** Few cuts is this many or fewer (and at least one); many is `many` or more. */
  few: 3,
  many: 14,
  /**
   * A name never says one thing twice: where its two words begin with the same letters, this many,
   * the next noun in the list is taken.
   */
  root: 4,
} as const;

/** FNV-1a, 32 bits, from `seed`. */
export function fnv1a(bytes: Uint8Array, seed: number): number {
  let h = seed >>> 0;
  for (const b of bytes) h = Math.imul(h ^ b, NAMING.prime) >>> 0;
  return h;
}

/** What a document's bytes come to: a hash from each of `NAMING.seeds`, one for the draw, the length. */
interface Marks {
  first: number;
  second: number;
  drawn: number;
  length: number;
}

/**
 * The marks of the documents asked about, each read once: a page asks for the id and the name of the
 * same one again and again, and a link can hold a million points. A document is never changed in place.
 */
const MARKS = new WeakMap<FlakeDocument, Marks>();

function marksOf(doc: FlakeDocument): Marks {
  const known = MARKS.get(doc);
  if (known) return known;
  const bytes = documentBytes(doc);
  const marks: Marks = {
    first: fnv1a(bytes, NAMING.seeds[0]),
    second: fnv1a(bytes, NAMING.seeds[1]),
    drawn: fnv1a(bytes, NAMING.draw.seed),
    length: bytes.length,
  };
  MARKS.set(doc, marks);
  return marks;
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
  const { first, second, length } = marksOf(doc);
  return [first, second, length].map((mark) => mark.toString(16)).join('-');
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
  return (marksOf(doc)[which] >>> NAMING.pickShift) % count;
}

/** Something about how a flake was made that its name may lean toward. */
export interface Leaning {
  /** The pool of words it leans toward. */
  pool: NamePoolKey;
  /** How much it weighs among the flake's leanings. */
  weight: number;
}

/** The one of `counts` met most often, the earlier in `order` on a tie; none when all are 0. */
function most<K extends string>(order: readonly K[], counts: ReadonlyMap<K, number>): K | null {
  let best: K | null = null;
  let top = 0;
  for (const kind of order) {
    const count = counts.get(kind) ?? 0;
    if (count > top) {
      best = kind;
      top = count;
    }
  }
  return best;
}

/**
 * What a document's name may lean toward, in a fixed order, each pool once: the stamp used most,
 * the motif used most, every decoration worn (in the order of the style list), scissors alone,
 * few or many cuts, the points, the starting shape. Read from the cut list alone. The starting
 * shape is not counted among the cuts. How they are read is frozen as the draws are (ADR 0009).
 */
export function leaningsOf(doc: FlakeDocument): Leaning[] {
  const shape = startingShape(doc);
  const cuts = shape === 'plain' ? doc.cuts : doc.cuts.slice(1);
  const stamps = new Map<StampId, number>();
  const motifs = new Map<Motif, number>();
  const worn = new Set<NamePoolKey>();
  let byScissors = 0;
  for (const cut of cuts) {
    if (cut.tool === 'scissors') byScissors++;
    else if (cut.tool === 'stamp')
      stamps.set(cut.placement.stamp, (stamps.get(cut.placement.stamp) ?? 0) + 1);
    else if (cut.tool === 'pattern')
      motifs.set(cut.spec.motif, (motifs.get(cut.spec.motif) ?? 0) + 1);
  }
  // Decorations in the order of the style list, whatever order they were put on in.
  for (const style of DECOR_STYLES) {
    for (const cut of cuts) {
      if (cut.tool !== 'decor' || cut.spec.style !== style) continue;
      const to = NAME_POOL_OF.style[style];
      const key = to === 'stamp' ? NAME_POOL_OF.stamp[cut.spec.stamp ?? STAMP_IDS[0]] : to;
      if (key) worn.add(key);
    }
  }
  const stamp = most(STAMP_IDS, stamps);
  const motif = most(MOTIFS, motifs);
  const { chosen, given } = NAMING.weights;
  const found: [NamePoolKey | null, number][] = [
    [stamp && NAME_POOL_OF.stamp[stamp], chosen],
    [motif && NAME_POOL_OF.motif[motif], chosen],
    ...[...worn].map((key): [NamePoolKey, number] => [key, chosen]),
    [cuts.length > 0 && byScissors === cuts.length ? NAME_POOL_OF.scissors : null, chosen],
    [cuts.length > 0 && cuts.length <= NAMING.few ? NAME_POOL_OF.few : null, given],
    [cuts.length >= NAMING.many ? NAME_POOL_OF.many : null, given],
    [NAME_POOL_OF.order[doc.n] ?? null, given],
    [NAME_POOL_OF.shape[shape], given],
  ];
  const leanings: Leaning[] = [];
  for (const [key, weight] of found) {
    if (key && !leanings.some((l) => l.pool === key)) leanings.push({ pool: key, weight });
  }
  return leanings;
}

/** A source of choices from one hash: each call gives a whole number from 0 to `count` − 1. */
function chooser(drawn: number): (count: number) => number {
  const { step, shifts, mixers } = NAMING.draw;
  let state = drawn;
  return (count) => {
    state = (state + step) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> shifts[0]), mixers[0]);
    z = Math.imul(z ^ (z >>> shifts[1]), mixers[1]);
    z = (z ^ (z >>> shifts[2])) >>> 0;
    return z % count;
  };
}

/** One of `leanings` by weight; `choose` is asked once. */
function weighted(leanings: readonly Leaning[], choose: (count: number) => number): Leaning {
  let at = choose(leanings.reduce((sum, l) => sum + l.weight, 0));
  for (const leaning of leanings) {
    if (at < leaning.weight) return leaning;
    at -= leaning.weight;
  }
  return leanings.at(-1)!;
}

/** The two words of a name, and the pool each leaned toward: null for a word of the main lists. */
export interface NameDraw {
  adjective: string;
  noun: string;
  adjectiveFrom: NamePoolKey | null;
  nounFrom: NamePoolKey | null;
}

/** What two words of one root share: "Frosted" and "Frost", "Candlelit" and "Candle". */
const rootOf = (word: string): string => word.slice(0, NAMING.root);

/**
 * The two words of a document's name, and what each leaned toward. The order of the draws is file
 * format.
 */
export function drawName(doc: FlakeDocument): NameDraw {
  const choose = chooser(marksOf(doc).drawn);
  const leanings = leaningsOf(doc);
  let adjectiveFrom: NamePoolKey | null = null;
  let nounFrom: NamePoolKey | null = null;
  if (leanings.length > 0) {
    const { of, plain, one } = NAMING.shares;
    const share = choose(of);
    if (share >= plain + one) {
      // Both words lean: on two different leanings when there are two.
      const first = weighted(leanings, choose);
      const others = leanings.filter((l) => l !== first);
      adjectiveFrom = first.pool;
      nounFrom = others.length > 0 ? weighted(others, choose).pool : first.pool;
    } else if (share >= plain) {
      const { pool } = weighted(leanings, choose);
      if (choose(2) === 0) adjectiveFrom = pool;
      else nounFrom = pool;
    }
  }
  const adjectives = adjectiveFrom ? NAME_POOLS[adjectiveFrom].adjectives : NAME_WORDS.adjectives;
  const nouns: readonly string[] = nounFrom ? NAME_POOLS[nounFrom].nouns : NAME_WORDS.nouns;
  const adjective = adjectives[choose(adjectives.length)]!;
  let noun = choose(nouns.length);
  while (rootOf(nouns[noun]!) === rootOf(adjective)) noun = (noun + 1) % nouns.length;
  return { adjective, noun: nouns[noun]!, adjectiveFrom, nounFrom };
}

/** The name and number of a document. */
export function nameOf(doc: FlakeDocument): FlakeName {
  const { adjective, noun } = drawName(doc);
  const number = 1 + (marksOf(doc).second % NAMING.numbers);
  return { name: `${adjective} ${noun}`, number, label: `No. ${grouped(number)}` };
}
