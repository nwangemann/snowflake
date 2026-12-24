// The kinds of cut that adorn: decorations (`decor.ts`) Surprise asks for on a sheet that is
// nearly finished. An edge treatment and a border along the rim, one of each at most; fills over
// the open paper, two at most; and beads or an echo round the windows nearest the target. Each is
// an ordinary decoration, styled from the sheet's palette, the same as if it were made by hand.
//
// A decoration's own rails leave less paper beside a unit than Surprise's guards ask for. So it is
// worked out on the whole sheet first, the units that stand a full bridge clear of everything are
// found, and when some do not it is kept to patches laid over those that do, as the "Just here"
// brush would. The guards then judge it like any other candidate; when one refuses it, the same
// decoration is offered again at a lower amount, and then in the next style (`Candidate.next`).

import { EDGE, bridgeBeside, clearance, type Outline } from '../calm.ts';
import { EPS } from '../constants.ts';
import {
  DECOR,
  DECOR_STYLE,
  decorate,
  type Decoration,
  laidOut,
  rowPlaces,
  type DecorSpec,
  type DecorStyle,
} from '../decor.ts';
import { QUANT, depthSteps, quantise } from '../document.ts';
import { hypot } from '../geom/vec.ts';
import { containsPoint, toRings } from '../paper.ts';
import { MOTIFS, PATTERN, type Patch } from '../patterns.ts';
import type { Vec2 } from '../symmetry.ts';
import type { Aim, Candidate } from './kinds.ts';
import { SURPRISE, between, type Random, type SurpriseKind } from './table.ts';

/** One hole of a decoration, by the middle of its box. */
interface Unit {
  at: Vec2;
  /** Half its box's diagonal: nothing of it lies farther from the middle. */
  reach: number;
  ring: readonly Vec2[];
}

function unitOf(ring: readonly Vec2[]): Unit {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of ring) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { at: [(x0 + x1) / 2, (y0 + y1) / 2], reach: hypot(x1 - x0, y1 - y0) / 2, ring };
}

const apart = (p: Vec2, q: Vec2): number => hypot(p[0] - q[0], p[1] - q[1]);

/** The distance from a point to a closed ring's line. */
function toRing(p: Vec2, ring: readonly Vec2[]): number {
  let least = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = dx * dx + dy * dy;
    const t = l > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    least = Math.min(least, hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  }
  return least;
}

/** The outline's points farthest from the centre: an edge treatment leaves them standing. */
function tipsOf(outline: Outline): Vec2[] {
  const { segments: s, count } = outline;
  let far = 0;
  for (let k = 0; k < count; k++) far = Math.max(far, hypot(s[k * 4]!, s[k * 4 + 1]!));
  const tips: Vec2[] = [];
  for (let k = 0; k < count; k++) {
    const p: Vec2 = [s[k * 4]!, s[k * 4 + 1]!];
    if (hypot(p[0], p[1]) >= far * (1 - SURPRISE.guards.drift)) tips.push(p);
  }
  return tips;
}

/**
 * At most `most` patches that cover the middles of the units in `keep` and of none in `drop`,
 * the one that covers most first. A unit to keep that stands too near one to drop for the smallest
 * patch, or that the last patch leaves over, is left out with it.
 */
function patchesOver(keep: readonly Unit[], drop: readonly Unit[], most: number): Patch[] {
  const slack = 2 / QUANT.length;
  const circles: { patch: Patch; over: number[] }[] = [];
  for (const unit of keep) {
    let size: number = PATTERN.maxPatch;
    for (const other of drop) size = Math.min(size, apart(unit.at, other.at) - slack);
    if (size < PATTERN.minPatch) continue;
    const over: number[] = [];
    let far = 0;
    for (const [k, other] of keep.entries()) {
      const d = apart(unit.at, other.at);
      if (d + slack > size) continue;
      over.push(k);
      far = Math.max(far, d);
    }
    // No larger than it takes to cover them.
    const held = Math.max(PATTERN.minPatch, Math.min(size, far + slack));
    circles.push({ patch: { shape: 'circle', x: unit.at[0], y: unit.at[1], size: held }, over });
  }
  const left = new Set(keep.keys());
  const patches: Patch[] = [];
  while (left.size > 0 && patches.length < most) {
    let best: (typeof circles)[number] | null = null;
    let gain = 0;
    for (const circle of circles) {
      const adds = circle.over.reduce((n, k) => n + Number(left.has(k)), 0);
      if (adds > gain) [best, gain] = [circle, adds];
    }
    if (!best) break;
    patches.push(best.patch);
    for (const k of best.over) left.delete(k);
  }
  return patches;
}

/** A decoration's request as it would be stored. */
const storedAs = (spec: DecorSpec): DecorSpec => {
  const source = quantise({ tool: 'decor', spec, keep: 0 });
  return source.tool === 'decor' ? source.spec : spec;
};

/** Which units a kind keeps of a decoration laid out on the whole sheet. */
interface Choose {
  /** The fewest units that must stand clear, of `placed` places, for it to keep any. */
  least: (placed: number) => number;
  /** Those it keeps: `clear` are those that stand a full bridge clear among `units`, all laid. */
  pick: (clear: ReadonlySet<Unit>, units: readonly Unit[]) => readonly Unit[];
}

const areaOf = (rings: Iterable<readonly Vec2[]>): number => {
  let sum = 0;
  for (const ring of rings) sum += ringArea(ring);
  return sum;
};

/** True for a row whose places can be asked for ahead of the row itself. */
const isRow = (spec: DecorSpec): spec is DecorSpec & { readonly style: 'beads' | 'stamps' } =>
  spec.style === 'beads' || spec.style === 'stamps';

/**
 * How many units of a row could stand a full bridge clear, at most, told from where their middles
 * are: finding that too few can costs a small part of working the row out.
 */
function thoseThatMay(
  aim: Aim,
  spec: DecorSpec & { readonly style: 'beads' | 'stamps' },
): { may: number; placed: number } {
  const { bridge, touch } = SURPRISE.guards;
  const { at, core } = rowPlaces(aim.edges(), spec);
  const { outline } = aim.map;
  let may = 0;
  for (const p of at)
    if (
      clearance(outline, p, EDGE.cut | EDGE.rim) >= core + bridge - touch &&
      clearance(outline, p, EDGE.foldA | EDGE.foldB) >= core + bridge / 2 - touch &&
      (core <= 0 || containsPoint(aim.paper, p))
    )
      may++;
  return { may, placed: at.length };
}

/** Too little of a decoration fits: a lighter one of its style would take less still. */
const SLIGHT = 'slight';

/** A decoration laid out on the whole sheet. */
export interface Laid {
  readonly spec: DecorSpec;
  readonly made: Pick<Decoration, 'removal' | 'placed' | 'kept'>;
  readonly units: readonly Unit[];
  /** The units that stand a full bridge clear of everything. */
  readonly clear: ReadonlySet<Unit>;
}

/** Lays a decoration out on the whole sheet; null when fewer units stand clear than it needs. */
function layOut(aim: Aim, asked: DecorSpec, choose: Choose): Laid | null {
  const { bridge, touch } = SURPRISE.guards;
  const spec = storedAs(asked);
  if (isRow(spec)) {
    const { may, placed } = thoseThatMay(aim, spec);
    if (may < Math.max(1, choose.least(placed))) return null;
  }
  const made = laidOut(aim.plan, aim.paper, spec, aim.edges());
  const units = toRings(made.removal).map(unitOf);
  const edging = DECOR_STYLE[spec.style].shelf === 'edges';
  const tips = edging ? tipsOf(aim.map.outline) : [];
  const clear = new Set(
    units.filter(
      (unit) =>
        bridgeBeside(aim.map.outline, [unit.ring], touch, bridge) >= bridge &&
        !tips.some((tip) => apart(tip, unit.at) <= unit.reach) &&
        // A dot on the very center can leave a hair of paper along a fold inside itself.
        hypot(unit.at[0], unit.at[1]) > unit.reach,
    ),
  );
  if (clear.size < Math.max(1, choose.least(made.placed))) return null;
  return { spec, made, units, clear };
}

/** One decoration as a candidate, kept to the units that stand clear and `choose` wants. */
function candidateOf(
  aim: Aim,
  kind: SurpriseKind,
  asked: DecorSpec,
  choose: Choose,
): Candidate | typeof SLIGHT | null {
  // The same request comes back at another target: it is laid out once a choice.
  const key = JSON.stringify(asked);
  let laid = aim.laid.get(key);
  if (laid === undefined) {
    laid = layOut(aim, asked, choose);
    aim.laid.set(key, laid);
  }
  if (!laid) return null;
  const { units, clear } = laid;
  const keep = choose.pick(clear, units);
  if (keep.length === 0) return null;
  const least = aim.least * aim.sheetArea;
  if (areaOf(keep.map((unit) => unit.ring)) < least) return SLIGHT;
  let { spec, made } = laid;
  if (keep.length < units.length) {
    const kept = new Set(keep);
    const drop = units.filter((unit) => !kept.has(unit));
    const patches = patchesOver(keep, drop, SURPRISE.adorn.patches);
    if (patches.length === 0) return null;
    spec = storedAs({ ...asked, patches });
    made = laidOut(aim.plan, aim.paper, spec, aim.edges());
    if (areaOf(toRings(made.removal)) < least) return SLIGHT;
  }
  return {
    cut: {
      source: { tool: 'decor', spec, keep: 0 },
      guide: toRings(made.removal),
      closed: true,
      kind,
      target: aim.target,
    },
    removal: made.removal,
    // `decorate` tries the whole decoration on a copy of the paper: only for the one that wins.
    confirm: () => decorate(aim.plan, aim.paper, spec, DECOR, aim.edges()),
    use: Math.min(1, made.kept / Math.max(1, made.placed)),
  };
}

/** Requests in turn. Told that the last one came to too little, it goes on to the next style. */
type Requests = Generator<DecorSpec, void, boolean>;

/**
 * The first of these requests that comes to a candidate; the rest follow as its `next`. Out of
 * time with another cut to offer, it looks no further.
 */
function firstOf(
  aim: Aim,
  kind: SurpriseKind,
  requests: Requests,
  choose: Choose,
): Candidate | null {
  let slight = false;
  while (!aim.enough()) {
    const request = requests.next(slight);
    if (request.done) return null;
    const made = candidateOf(aim, kind, request.value, choose);
    slight = made === SLIGHT;
    if (made && made !== SLIGHT)
      return { ...made, next: () => firstOf(aim, kind, requests, choose) };
  }
  return null;
}

/** Each style in turn, from the amount drawn down to none, `ease` lower each time. */
function* eased(
  styles: readonly Omit<DecorSpec, 'amount'>[],
  amount: number,
  ease: number,
): Requests {
  for (const style of styles) {
    let slight = false;
    for (let a = amount; a > EPS && !slight; a -= ease) slight = yield { ...style, amount: a };
    if (!slight) yield { ...style, amount: 0 };
  }
}

/** A depth drawn from the shallow part of a style's range that Surprise uses, as a stored step. */
function depthOf(style: DecorStyle, range: readonly [number, number], random: Random): number {
  const [least, greatest] = depthSteps(style);
  const step = Math.round(between(random, range) * QUANT.length);
  return Math.min(greatest, Math.max(least, step)) / QUANT.length;
}

/** The list from `at` on, then its beginning. */
const from = <T>(list: readonly T[], at: number): T[] => {
  const k = at % list.length;
  return [...list.slice(k), ...list.slice(0, k)];
};

/** Enough of the row's places hold a unit for it to read as a row. */
const mostly: Choose = {
  least: (placed) => placed * SURPRISE.adorn.whole,
  pick: (clear) => [...clear],
};

/** A fill has no row to keep whole: it goes wherever there is room for it. */
const wherever: Choose = { least: () => 1, pick: (clear) => [...clear] };

/** True the first time a choice asks for this: a decoration of the sheet is the same at any target. */
function firstAsked(aim: Aim, what: string): boolean {
  if (aim.asked.has(what)) return false;
  aim.asked.add(what);
  return true;
}

const shelfOf = (spec: DecorSpec): string => DECOR_STYLE[spec.style].shelf;

/** True for a border that runs along the rim, whether or not it goes round the windows too. */
const onRim = (spec: DecorSpec): boolean => shelfOf(spec) === 'borders' && spec.where !== 'windows';

/**
 * Rows round windows follow every one of them, the holes of an earlier row among them, and an
 * edge treatment is tried on a copy of the paper: past a number of windows either costs more than
 * a tap may.
 */
const fewWindows = (aim: Aim): boolean => aim.edges().windows.length <= SURPRISE.adorn.windows;

/** The one edge treatment comes before the rim's border: beside a border no unit of it fits. */
export const edgingFits = (aim: Aim): boolean =>
  !aim.asked.has('edging') &&
  !aim.style.worn.some((spec) => shelfOf(spec) === 'edges' || onRim(spec)) &&
  fewWindows(aim);

export function edgingCandidate(aim: Aim, random: Random): Candidate | null {
  if (!firstAsked(aim, 'edging')) return null;
  const { edge: style, edgeAmount, edgeDepth } = SURPRISE.adorn;
  const depth = depthOf(style, edgeDepth, random);
  // Working one out is most of what a tap costs, so it is asked for at one amount.
  const amount = between(random, edgeAmount);
  const made = candidateOf(aim, 'edging', { style, where: 'rim', depth, amount }, mostly);
  return made === SLIGHT ? null : made;
}

export const borderFits = (aim: Aim): boolean =>
  !aim.asked.has('border') && !aim.style.worn.some(onRim);

/** A row of one of the sheet's stamps along the rim; of beads for a circle, or if no stamp fits. */
export function borderCandidate(aim: Aim, random: Random): Candidate | null {
  if (!firstAsked(aim, 'border')) return null;
  const depth = depthOf('beads', SURPRISE.adorn.borderDepth, random);
  const where = 'rim' as const;
  const { stamps } = aim.style.palette;
  const rows = stamps
    .filter((stamp) => stamp !== 'circle')
    .map((stamp) => ({ style: 'stamps' as const, where, depth, stamp }));
  const beads = { style: 'beads' as const, where, depth };
  const styles = stamps[0] === 'circle' ? [beads, ...rows] : [...rows, beads];
  const { amount, ease } = SURPRISE.adorn;
  return firstOf(aim, 'border', eased(styles, between(random, amount), ease), mostly);
}

const fillsWorn = (aim: Aim): DecorStyle[] =>
  aim.style.worn.filter((spec) => shelfOf(spec) === 'fills').map((spec) => spec.style);

export const fillFits = (aim: Aim): boolean =>
  !aim.asked.has('fill') && fillsWorn(aim).length < SURPRISE.adorn.fills.most;

/** A fill the sheet does not wear yet, over its open paper. Its motif says which goes first. */
export function fillCandidate(aim: Aim, random: Random): Candidate | null {
  if (!firstAsked(aim, 'fill')) return null;
  const { motif } = aim.style.palette;
  const worn = fillsWorn(aim);
  const styles = from(SURPRISE.adorn.fills.styles, MOTIFS.indexOf(motif))
    .filter((style) => !worn.includes(style))
    .map((style) => ({
      style,
      where: 'open' as const,
      depth: 0,
      ...(style === 'graded'
        ? { lattice: motif === 'dots' ? ('dots' as const) : ('honeycomb' as const) }
        : {}),
    }));
  const { amount, ease } = SURPRISE.adorn;
  return firstOf(aim, 'fill', eased(styles, between(random, amount), ease), wherever);
}

export const haloFits = (aim: Aim): boolean => aim.edges().windows.length > 0 && fewWindows(aim);

/**
 * Beads or an echo round the windows nearest the target, as many of them as the stage's share
 * holds. A window that most of its row would not fit round is passed over.
 */
export const haloCandidate =
  (kind: 'beading' | 'echo') =>
  (aim: Aim, random: Random): Candidate | null => {
    const windows = toRings(aim.edges().windows)
      .map((ring) => ({ ring, far: toRing(aim.target, ring) }))
      .toSorted((p, q) => p.far - q.far);
    if (windows.length === 0 || !firstAsked(aim, `${kind} ${windows[0]!.ring[0]!.join()}`))
      return null;
    const style = kind === 'echo' ? 'echo' : 'beads';
    const { ease, whole, row: least } = SURPRISE.adorn;
    // Drawn once a choice, so a row laid out for one target serves the next.
    let drawn = aim.drawn.get(kind);
    if (!drawn) {
      const { haloDepth, amount } = SURPRISE.adorn;
      drawn = { depth: depthOf(style, haloDepth, random), amount: between(random, amount) };
      aim.drawn.set(kind, drawn);
    }
    const spec = { style, where: 'windows', depth: drawn.depth } as const;
    const pick: Choose['pick'] = (clear, units) => {
      const rows = windows.map((): Unit[] => []);
      for (const unit of units) {
        let near = 0;
        let nearest = Infinity;
        for (const [k, { ring }] of windows.entries()) {
          const d = toRing(unit.at, ring);
          if (d < nearest) [near, nearest] = [k, d];
        }
        rows[near]!.push(unit);
      }
      const kept: Unit[] = [];
      let taken = 0;
      for (const all of rows) {
        const row = all.filter((unit) => clear.has(unit));
        if (row.length < Math.max(least, all.length * whole)) continue;
        const area = areaOf(row.map((unit) => unit.ring)) / aim.sheetArea;
        if (taken + area > aim.share[1]) continue;
        taken += area;
        kept.push(...row);
      }
      return kept;
    };
    return firstOf(aim, kind, eased([spec], drawn.amount, ease), {
      least: () => least,
      pick,
    });
  };

function ringArea(ring: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += (ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1]) / 2;
  return Math.abs(sum);
}
