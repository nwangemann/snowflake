// Sets of decorations: two or three that belong together, put on with one tap. A set is only a
// way of asking. Each part is cut as an ordinary decoration, in the order of the table, on the
// paper the part before it left, and that is all a document ever holds: no set is named in it. So
// this table is not a file format, and a set can be changed without moving a snowflake that
// already wears it.
//
// Every part passes the guards of its own style (`decor.ts`). On top of those a part is left out
// when the set would take more than its share of the sheet with it, when it finds nothing to cut,
// when the sheet already wears that style at that place, and when it is an edge treatment on a
// sheet that has one. A set of which fewer than `DECOR_SET.least` parts are left is not worth its
// name, and is not offered on that sheet.

import { DECOR_STYLE, type DecorSpec, type DecorStyle, type Place } from './decor.ts';
import { QUANT, depthSteps, type CutSource } from './document.ts';
import { asOneStep, currentPaper, tryCut, type History, type TriedCut } from './history.ts';
import { regionArea, sheetRegion, type Region } from './paper.ts';
import type { StampId } from './stamps.ts';

/** One decoration of a set, and how it is asked for. */
export interface SetPart {
  readonly style: DecorStyle;
  readonly where: Place;
  /** Its amount with the set's at its least, at its usual place and at its most, each 0 to 1. */
  readonly amount: readonly [number, number, number];
  /** In paper units; none for a fill, which has no depth. */
  readonly depth?: number;
  /** The unit of a row of a stamp. */
  readonly stamp?: StampId;
}

export const DECOR_SET = {
  /** The most of the uncut sheet a whole set takes. */
  cap: 0.08,
  /** Parts a set must have left on a sheet to be offered there. */
  least: 2,
  /** Where a set's amount stands until it is moved. */
  usual: 0.5,
} as const;

/** The sets, in the order they are offered. */
export const DECOR_SETS = {
  /** A doily: a scalloped rim, eyelets following it, dots melting into the middle. */
  lace: [
    { style: 'scallops', where: 'rim', amount: [0, 0.35, 0.45], depth: 0.032 },
    { style: 'eyelets', where: 'rim', amount: [0, 0.4, 0.6], depth: 0.045 },
    { style: 'graded', where: 'open', amount: [0, 0.4, 0.5] },
  ],
  /** Window ice: a toothed rim, its echo, rays from the center. */
  frost: [
    { style: 'pinking', where: 'rim', amount: [0, 0.3, 0.45], depth: 0.028 },
    { style: 'echo', where: 'rim', amount: [0, 0.4, 0.6], depth: 0.03 },
    { style: 'rays', where: 'open', amount: [0, 0.5, 0.75] },
  ],
  /** A knitted band: a row of hearts between a plain rim and a line of stitches. */
  folk: [
    { style: 'stamps', where: 'rim', amount: [0.25, 0.75, 1], depth: 0.04, stamp: 'heart' },
    { style: 'stitches', where: 'rim', amount: [0, 0.5, 1], depth: 0.08 },
  ],
  /** A clear sky: a looped rim, a row of stars, circles of beads. */
  night: [
    { style: 'picots', where: 'rim', amount: [0, 0.5, 0.75], depth: 0.025 },
    { style: 'stamps', where: 'rim', amount: [0.25, 0.75, 1], depth: 0.045, stamp: 'star6' },
    { style: 'rings', where: 'open', amount: [0, 0.5, 0.75] },
  ],
  /**
   * Something growing: a grassy rim, drops round the windows, a vine inside the rim. The drops
   * come before the vine, whose leaves would be windows too.
   */
  garden: [
    { style: 'fringe', where: 'rim', amount: [0, 0.5, 1], depth: 0.03 },
    { style: 'teardrops', where: 'windows', amount: [0, 0.5, 1], depth: 0.03 },
    { style: 'leaves', where: 'rim', amount: [0, 0.5, 1], depth: 0.05 },
  ],
} as const satisfies Record<string, readonly SetPart[]>;

export type DecorSetId = keyof typeof DECOR_SETS;

export const DECOR_SET_IDS = Object.keys(DECOR_SETS) as DecorSetId[];

/** How a set is asked for. */
export interface SetAsk {
  /** 0 to 1; it moves every part together, each along its own three amounts. */
  amount?: number;
  /** The depth a part goes to on a sheet that wears `cuts`, in steps of the length grid. */
  depthOf?: (cuts: readonly CutSource[], spec: DecorSpec) => number;
}

/** A set worked out on a history: its parts as cuts made one after another, one step together. */
export interface Dressed extends TriedCut {
  set: DecorSetId;
  /** How many of its parts were cut. */
  parts: number;
}

/** True when enough of a set was left on the sheet for it to be offered there. */
export const isDressed = (d: Dressed): boolean => d.parts >= DECOR_SET.least;

/** The set a cut that is being tried was made as; null for a single cut. */
export const setOf = (tried: TriedCut | null): DecorSetId | null =>
  tried && 'set' in tried ? (tried as Dressed).set : null;

/** A part's amount with the set's at `amount`: straight between its three. */
function amountOf(part: SetPart, amount: number): number {
  const { usual } = DECOR_SET;
  const [least, own, most] = part.amount;
  return amount <= usual
    ? least + ((own - least) * amount) / usual
    : own + ((most - own) * (amount - usual)) / (1 - usual);
}

function specOf(part: SetPart, amount: number): DecorSpec {
  const [least, greatest] = depthSteps(part.style);
  const steps = Math.min(greatest, Math.max(least, Math.round((part.depth ?? 0) * QUANT.length)));
  return {
    style: part.style,
    where: part.where,
    amount: amountOf(part, amount),
    depth: steps / QUANT.length,
    ...(part.stamp !== undefined ? { stamp: part.stamp } : {}),
  };
}

/** True when the sheet that wears `cuts` has this decoration, or an edge treatment for this one. */
const worn = (cuts: readonly CutSource[], spec: DecorSpec): boolean =>
  cuts.some(
    (cut) =>
      cut.tool === 'decor' &&
      ((cut.spec.style === spec.style && cut.spec.where === spec.where) ||
        (DECOR_STYLE[cut.spec.style].shelf === 'edges' &&
          DECOR_STYLE[spec.style].shelf === 'edges')),
  );

/**
 * Works a set out on `h` a part at a time, giving what has been cut so far after each, so a caller
 * may stop between two or let the page have a turn. Nothing is committed.
 */
export function* dressing(h: History, set: DecorSetId, ask: SetAsk = {}): Generator<Dressed> {
  const sheet = regionArea(sheetRegion(h.plan));
  const whole = regionArea(currentPaper(h));
  const removal: Region = [];
  const fallen: Region[] = [];
  let now = h;
  let parts = 0;
  for (const part of DECOR_SETS[set] as readonly SetPart[]) {
    const asked = specOf(part, ask.amount ?? DECOR_SET.usual);
    if (!worn(h.doc.cuts, asked)) {
      const steps = ask.depthOf?.(now.doc.cuts, asked);
      const spec = steps === undefined ? asked : { ...asked, depth: steps / QUANT.length };
      const tried = tryCut(now, { tool: 'decor', spec, keep: 0 });
      const taken = (whole - regionArea(currentPaper(tried.history))) / sheet;
      if (tried.changed && taken <= DECOR_SET.cap) {
        now = tried.history;
        parts++;
        removal.push(...tried.removal);
        fallen.push(...tried.fallen);
      }
    }
    yield {
      set,
      parts,
      from: h,
      history: asOneStep(now, h.doc.cuts.length),
      removal: [...removal],
      changed: parts > 0,
      choices: 1,
      fallen: [...fallen],
    };
  }
}

/** Works a set out on `h`: the history it would make, every part on the paper the one before left. */
export function dress(h: History, set: DecorSetId, ask: SetAsk = {}): Dressed {
  let last: Dressed | undefined;
  for (const made of dressing(h, set, ask)) last = made;
  return last!;
}
