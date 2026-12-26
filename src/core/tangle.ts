// How tangled a scissors line is: a count, from its points alone, of what makes a line dear to cut.
//
// A line's cost is not in its points but in how much of it lies close together. Where it crosses
// itself it leaves a small hole or island at each crossing, and the clean-up after a cut holds
// each of those against every other within its reach; where it only runs beside itself, the
// polygon library holds each stretch against its neighbors. So the plane is laid out in square
// cells about as wide as that reach, and two things are counted in every cell the line enters:
// the stretches of the line in it, and the crossings in it. Both are summed as squares, since the
// cost grows with pairs: `beside` and `crossed`.
//
// THE COUNT IS PART OF THE LINK FORMAT (`WORK.tangle` in `document.ts` weighs it), so it uses
// only sums, products, quotients and whole-number rounding, which every engine works alike.
//
// The count is its own guard: it stops as soon as the caller says the sums are too much, and no
// more pairs are ever tested than `beside` has counted.

import type { Vec2 } from './symmetry.ts';

export interface Tangle {
  /** The square of the crossings in a cell, summed over the cells. */
  crossed: number;
  /** The square of the stretches of line in a cell, summed over the cells. */
  beside: number;
}

/** No cell, or the end of a cell's list. */
const NONE = -1;
/** Slots a table of cells starts with, a power of two; it doubles when half of them are taken. */
const SLOTS = 256;

/**
 * The cells a line has entered, found by column and row. A long line enters many thousands of
 * them, so they are kept in flat arrays and not as objects.
 */
class Cells {
  /** Of each cell: the last entry of its list (an index into `lines`), its stretches, its crossings. */
  readonly last: number[] = [];
  readonly stretches: number[] = [];
  readonly crossings: number[] = [];
  /** The entries: a stretch by the index of its first point, and the entry before it in its cell. */
  readonly lines: number[] = [];
  readonly before: number[] = [];
  private readonly columns: number[] = [];
  private readonly rows: number[] = [];
  private slots = new Int32Array(SLOTS).fill(NONE);

  /** The slot a cell is in, or the free one it would take. */
  private slotOf(column: number, row: number): number {
    const mask = this.slots.length - 1;
    let mix = Math.imul(column, 0x9e3779b1) ^ Math.imul(row, 0x85ebca6b);
    mix = Math.imul(mix ^ (mix >>> 15), 0x2c1b3c6d);
    let slot = (mix ^ (mix >>> 13)) & mask;
    for (;;) {
      const cell = this.slots[slot]!;
      if (cell === NONE || (this.columns[cell] === column && this.rows[cell] === row)) return slot;
      slot = (slot + 1) & mask;
    }
  }

  /** The cell's index; a cell not entered before is added, empty. */
  at(column: number, row: number): number {
    const slot = this.slotOf(column, row);
    const found = this.slots[slot]!;
    if (found !== NONE) return found;
    const cell = this.last.push(NONE) - 1;
    this.stretches.push(0);
    this.crossings.push(0);
    this.columns.push(column);
    this.rows.push(row);
    this.slots[slot] = cell;
    if (this.last.length * 2 > this.slots.length) {
      this.slots = new Int32Array(this.slots.length * 2).fill(NONE);
      for (let i = 0; i <= cell; i++) this.slots[this.slotOf(this.columns[i]!, this.rows[i]!)] = i;
    }
    return cell;
  }
}

/** Added to a crossing's place before its cell is found: a quotient may fall just short of a line. */
const NUDGE = 2 ** -10;

/**
 * Counts the tangle of a line whose points are whole steps of the document's grid, in cells
 * `cell` steps wide. It stops early once `tooMuch` says so of the sums so far, which only grow,
 * and gives them as they then are.
 */
export function tangleOf(
  points: readonly Vec2[],
  closed: boolean,
  cell: number,
  tooMuch: (sum: Tangle) => boolean,
): Tangle {
  const cells = new Cells();
  const sum: Tangle = { crossed: 0, beside: 0 };
  const after = (i: number): Vec2 => points[i + 1 === points.length ? 0 : i + 1]!;

  /** Adds stretch `i` to a cell; false once there is no more room. */
  const enter = (i: number, column: number, row: number): boolean => {
    const here = cells.at(column, row);
    sum.beside += 2 * cells.stretches[here]! + 1;
    if (tooMuch(sum)) return false;
    const a = points[i]!;
    const b = after(i);
    const ax = b[0] - a[0];
    const ay = b[1] - a[1];
    for (let entry = cells.last[here]!; entry !== NONE; entry = cells.before[entry]!) {
      const j = cells.lines[entry]!;
      const c = points[j]!;
      const d = after(j);
      const cx = d[0] - c[0];
      const cy = d[1] - c[1];
      const turn = ax * cy - ay * cx;
      if (turn === 0) continue;
      // How far along each stretch they meet. A stretch holds its first point and not its last,
      // so a crossing at a corner counts once and two stretches that follow on do not cross.
      const t = ((c[0] - a[0]) * cy - (c[1] - a[1]) * cx) / turn;
      if (t < 0 || t >= 1) continue;
      const u = ((c[0] - a[0]) * ay - (c[1] - a[1]) * ax) / turn;
      if (u < 0 || u >= 1) continue;
      // Two stretches may share several cells: the crossing belongs to the one it lies in.
      if (Math.floor((a[0] + t * ax + NUDGE) / cell) !== column) continue;
      if (Math.floor((a[1] + t * ay + NUDGE) / cell) !== row) continue;
      sum.crossed += 2 * cells.crossings[here]! + 1;
      cells.crossings[here]!++;
      if (tooMuch(sum)) return false;
    }
    cells.before.push(cells.last[here]!);
    cells.last[here] = cells.lines.push(i) - 1;
    cells.stretches[here]!++;
    return true;
  };

  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i]!;
    const b = after(i);
    const first = Math.floor(Math.min(a[0], b[0]) / cell);
    const last = Math.floor(Math.max(a[0], b[0]) / cell);
    /** The line's height at `x`, held to its ends. */
    const at = (x: number): number =>
      a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0])));
    for (let column = first; column <= last; column++) {
      const from = first === last ? a[1] : at(column * cell);
      const to = first === last ? b[1] : at((column + 1) * cell);
      const top = Math.floor(Math.max(from, to) / cell);
      for (let row = Math.floor(Math.min(from, to) / cell); row <= top; row++)
        if (!enter(i, column, row)) return sum;
    }
  }
  return sum;
}
