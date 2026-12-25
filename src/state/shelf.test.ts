import { describe, expect, it } from 'vitest';
import type { CutSource } from '../core/document.ts';
import { commit, newHistory, undo, type History } from '../core/history.ts';
import { documentId, nameOf } from '../core/naming.ts';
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
  it('is the number on its record, whatever else is saved', () => {
    const a = paper(0.2);
    const c = paper(0.4);
    const put = paper(0.5);
    const shelf = [folded(put, 5), { ...flake(c, 4), ordinal: 3 }, { ...flake(a, 1), ordinal: 1 }];
    expect(ordinalOf(a.doc, shelf, null, 3)).toBe(1);
    expect(ordinalOf(c.doc, shelf, null, 3)).toBe(3);
    // One not saved yet is the next, or takes the number of the one it carries on from.
    expect(ordinalOf(paper(0.7).doc, shelf, null, 3)).toBe(4);
    expect(ordinalOf(paper(0.2, 0.7).doc, shelf, documentId(a.doc), 3)).toBe(1);
    // A paper put away has not been unfolded: when it is, it is the next one.
    expect(ordinalOf(put.doc, shelf, null, 3)).toBe(4);
  });
});

describe('a record read from storage', () => {
  it('keeps the folded mark and the undone cuts', () => {
    const h = undo(paper(0.2, 0.5));
    const read = toFlake(folded(h, 3));
    expect(read?.folded).toBe(true);
    expect(read?.redo).toEqual(h.redo);
  });

  it('is named by its document, whatever name was stored', () => {
    const h = paper(0.2);
    const read = toFlake({ ...flake(h, 3), name: 'Quiet Lantern' });
    expect(nameOf(h.doc).name).not.toBe('Quiet Lantern');
    expect(read?.name).toBe(nameOf(h.doc).name);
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

describe('the picture of a stored record', () => {
  const stored = flake(paper(0.2), 3);

  it.each([
    ['bytes', new Uint8Array([1, 2, 3]).buffer],
    ['a Blob, as an earlier version stored it', new Blob(['picture'], { type: 'image/png' })],
  ])('is read when it is %s', (_, thumb) => {
    expect(toFlake({ ...stored, thumb })?.thumb).toBe(thumb);
  });

  it.each([
    ['missing', undefined],
    ['empty', new ArrayBuffer(0)],
    ['another kind of bytes', new Uint8Array([1, 2, 3])],
    ['something newer', { type: 'image/avif', bytes: new Uint8Array([1, 2, 3]).buffer }],
    ['text', 'data:image/png;base64,'],
  ])('is left out when it is %s, and the flake stays', (_, thumb) => {
    expect(toFlake({ ...stored, thumb })).toEqual({ ...stored, name: expect.any(String) });
  });
});

describe('keeping a flake whose record is already there', () => {
  const h = paper(0.2);
  const picture = new Uint8Array([1, 2, 3]).buffer;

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
