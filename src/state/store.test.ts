import { beforeEach, describe, expect, it } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, historyFromDocument, newHistory, redo, undo } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { useStore } from './store.ts';

const s = () => useStore.getState();
const doc = () => s().history.doc;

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

/** A saved flake with one cut, told apart by where the cut is. */
function saved(x: number): FlakeDocument {
  s().setHistory(newHistory(6));
  s().commitCut(snip(x));
  return doc();
}

/** Opens a saved flake from the menu and chooses Keep cutting. */
async function keepCutting(flake: FlakeDocument): Promise<void> {
  await s().openFlake(documentId(flake));
  expect(s().mode).toBe('present');
  s().keepCutting();
  s().foldedBack();
  expect(doc()).toEqual(flake);
}

/** Leaves a cut pending, as a stamp dropped and not yet confirmed is: `settle` commits it, once. */
function pend(x: number): void {
  s().setSettle(() => {
    s().setSettle(() => {});
    s().commitCut(snip(x));
  });
}

/** A document with one more cut on it. */
const withCut = (flake: FlakeDocument, x: number): FlakeDocument =>
  commit(historyFromDocument(flake), snip(x)).doc;

/** The ways back: the message's own Undo, and the step the Undo button and its keys take. */
const ways = [
  ['the message', () => s().undoNew()],
  ['the Undo button and keys', () => s().undo()],
] as const;

describe.each(ways)('a paper that was replaced comes back by %s', (_, back) => {
  let first: FlakeDocument;
  let second: FlakeDocument;
  let work: FlakeDocument;

  beforeEach(() => {
    useStore.setState(useStore.getInitialState(), true);
    first = saved(0.3);
    second = saved(0.5);
    s().setHistory(newHistory(6));
    s().commitCut(snip(0.2));
    s().commitCut(snip(0.7));
    work = doc();
    useStore.setState({
      restored: true,
      shelf: [first, second].map((d) => ({
        id: documentId(d),
        doc: d,
        name: '',
        number: 0,
        createdAt: 0,
        thumb: null,
      })),
    });
  });

  /** Steps back through these papers in turn, after which nothing more is offered. */
  const expectBack = (...papers: FlakeDocument[]) => {
    for (const paper of papers) {
      expect(s().discarded?.after).toBe(s().history);
      back();
      expect(doc()).toEqual(paper);
    }
    expect(s().discarded).toBeNull();
  };

  it('after a new sheet', () => {
    s().startNew(8);
    expectBack(work);
  });

  it('after Keep cutting', async () => {
    await keepCutting(first);
    expectBack(work);
  });

  it('after Keep cutting, then a new sheet', async () => {
    await keepCutting(first);
    s().startNew(8);
    expectBack(first, work);
  });

  it('after Keep cutting, then New snowflake on the open flake', async () => {
    await keepCutting(first);
    s().unfold();
    s().setMode('present');
    s().newSnowflake();
    s().foldedBack();
    expectBack(first, work);
  });

  it('after Keep cutting twice', async () => {
    await keepCutting(first);
    await keepCutting(second);
    expectBack(first, work);
  });

  it('after a new sheet, then Keep cutting', async () => {
    s().startNew(8);
    await keepCutting(first);
    expectBack(work);
  });

  it('after three in a row, whatever their order', async () => {
    await keepCutting(first);
    s().startNew(8);
    await keepCutting(second);
    expectBack(first, work);

    await keepCutting(first);
    await keepCutting(second);
    s().startNew(12);
    expectBack(second, first, work);

    s().startNew(8);
    await keepCutting(first);
    s().startNew(12, 'round');
    expectBack(first, work);
  });

  it('after several new sheets with nothing cut on them', async () => {
    await keepCutting(first);
    s().startNew(8);
    s().startNew(12);
    s().startNew(4, 'pointed');
    expectBack(first, work);
  });

  it('after looking at a saved flake in between', async () => {
    await keepCutting(first);
    s().startNew(8);
    await s().openFlake(documentId(second));
    s().closeFlake();
    s().foldedBack();
    expectBack(first, work);
  });

  it('after Keep cutting, then a new sheet with a cut still pending', async () => {
    await keepCutting(first);
    pend(0.6);
    s().startNew(8);
    expectBack(withCut(first, 0.6), work);
  });

  it('after Keep cutting, then an unfold with a cut still pending', async () => {
    await keepCutting(first);
    pend(0.6);
    s().unfold();
    s().setMode('present');
    s().keepCutting();
    s().foldedBack();
    expect(doc()).toEqual(withCut(first, 0.6));
    expectBack(work);
  });

  it('after Keep cutting, then a saved flake looked at with a cut still pending', async () => {
    await keepCutting(first);
    pend(0.6);
    await s().openFlake(documentId(second));
    s().closeFlake();
    s().foldedBack();
    expect(doc()).toEqual(withCut(first, 0.6));
    expectBack(work);
  });

  it('after Keep cutting twice with a cut still pending between them', async () => {
    await keepCutting(first);
    pend(0.6);
    await keepCutting(second);
    expectBack(withCut(first, 0.6), work);
  });

  it('with its undone cuts', async () => {
    s().setHistory(undo(undo(s().history)));
    await keepCutting(first);
    s().startNew(8);
    back();
    back();
    expect(redo(redo(s().history)).doc).toEqual(work);
  });
});
