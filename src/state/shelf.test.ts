import { describe, expect, it } from 'vitest';
import type { CutSource } from '../core/document.ts';
import { commit, newHistory, undo, type History } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { toFlake, type ShelfFlake } from './db.ts';
import { keeping, ordinalOf, putAway, takenBack } from './shelf.ts';

const snip = (x: number): CutSource => ({
  tool: 'scissors',
  closed: false,
  points: [
    [x, -0.05],
    [x + 0.1, 0.1],
    [x + 0.15, -0.05],
  ],
  keep: 0,
});

/** A paper with a cut at each of these places. */
const paper = (...at: number[]): History => at.reduce((h, x) => commit(h, snip(x)), newHistory(6));

/** The record of an unfolded flake. */
const flake = (h: History, createdAt: number): ShelfFlake => ({
  id: documentId(h.doc),
  doc: h.doc,
  name: 'A name',
  number: 7,
  createdAt,
  thumb: null,
});

/** The record of a paper put away before it was unfolded. */
const folded = (h: History, createdAt: number): ShelfFlake => ({
  ...flake(h, createdAt),
  folded: true,
  redo: h.redo,
});

describe('a paper that is replaced', () => {
  it('is put away folded, with its undone cuts, when it has cuts and is not saved', () => {
    const before = undo(paper(0.2, 0.5, 0.7));
    const record = putAway(before, [flake(paper(0.3), 1)], 50);
    expect(record).toMatchObject({
      id: documentId(before.doc),
      doc: before.doc,
      folded: true,
      redo: before.redo,
      createdAt: 50,
      thumb: null,
    });
    expect(before.redo).toHaveLength(1);
  });

  it('is not put away without a cut of the visitor’s own', () => {
    expect(putAway(newHistory(6), [], 50)).toBeNull();
    expect(putAway(newHistory(8, 'round'), [], 50)).toBeNull();
    expect(putAway(undo(paper(0.2)), [], 50)).toBeNull();
  });

  it('is not put away a second time, nor when it is a saved flake', () => {
    const before = paper(0.2);
    expect(putAway(before, [flake(before, 1)], 50)).toBeNull();
    expect(putAway(before, [folded(before, 1)], 50)).toBeNull();
  });
});

describe('a paper that is back on the table', () => {
  it('takes its folded record with it', () => {
    const after = paper(0.2);
    expect(takenBack(after, [flake(paper(0.3), 2), folded(after, 1)])).toBe(documentId(after.doc));
  });

  it('leaves the record of an unfolded flake, and of any other paper', () => {
    const after = paper(0.2);
    expect(takenBack(after, [flake(after, 1)])).toBeNull();
    expect(takenBack(after, [folded(paper(0.3), 1)])).toBeNull();
    expect(takenBack(after, [])).toBeNull();
  });
});

describe('which of the visitor’s snowflakes one is', () => {
  it('counts unfolded flakes only', () => {
    const a = paper(0.2);
    const b = paper(0.3);
    const c = paper(0.4);
    const put = paper(0.5);
    const shelf = [folded(put, 5), flake(c, 4), folded(paper(0.6), 3), flake(b, 2), flake(a, 1)];
    expect(ordinalOf(a.doc, shelf, null)).toBe(1);
    expect(ordinalOf(b.doc, shelf, null)).toBe(2);
    expect(ordinalOf(c.doc, shelf, null)).toBe(3);
    // One not saved yet is the next, or takes the place of the one it carries on from.
    expect(ordinalOf(paper(0.7).doc, shelf, null)).toBe(4);
    expect(ordinalOf(paper(0.3, 0.7).doc, shelf, documentId(b.doc))).toBe(2);
    // A paper put away has not been unfolded: when it is, it is the next one.
    expect(ordinalOf(put.doc, shelf, null)).toBe(4);
  });
});

describe('a record read from storage', () => {
  it('keeps the folded mark and the undone cuts', () => {
    const h = undo(paper(0.2, 0.5));
    const read = toFlake(folded(h, 3));
    expect(read?.folded).toBe(true);
    expect(read?.redo).toEqual(h.redo);
  });

  it('reads as an unfolded flake without the mark', () => {
    const read = toFlake(flake(paper(0.2), 3));
    expect(read).not.toBeNull();
    expect(read && 'folded' in read).toBe(false);
    expect(read && 'redo' in read).toBe(false);
  });

  it('keeps a folded paper whose undone cuts cannot be read, without them', () => {
    const read = toFlake({ ...folded(paper(0.2), 3), redo: [{ tool: 'nothing' }] });
    expect(read?.folded).toBe(true);
    expect(read?.redo).toEqual([]);
  });
});

describe('keeping a flake whose record is already there', () => {
  const h = paper(0.2);
  const picture = new Blob(['picture']);

  it('writes the unfolded flake over a folded paper’s record', () => {
    const unfolded = { ...flake(h, 9), thumb: picture };
    const { put, outcome } = keeping(folded(h, 1), unfolded);
    expect(outcome).toBe('added');
    expect(put).toEqual(unfolded);
    expect(put && 'folded' in put).toBe(false);
    expect(put?.createdAt).toBe(9);
  });

  it('gives a folded record the picture it lacks, and keeps its mark', () => {
    const known = folded(undo(paper(0.2, 0.5)), 1);
    const { put, outcome } = keeping(known, { ...known, createdAt: 9, thumb: picture });
    expect(outcome).toBe('known');
    expect(put).toEqual({ ...known, thumb: picture });
  });

  it('leaves an unfolded flake as it is when a folded paper is kept', () => {
    const known = flake(h, 1);
    const { put, outcome } = keeping(known, { ...folded(h, 9), thumb: picture });
    expect(outcome).toBe('known');
    expect(put).toBeNull();
  });

  it('adds one that is not there', () => {
    const fresh = flake(h, 9);
    expect(keeping(null, fresh)).toEqual({ put: fresh, outcome: 'added' });
  });
});
