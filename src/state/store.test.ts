import { beforeEach, describe, expect, it } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, hasWork, historyFromDocument, newHistory, redo, undo } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { startingShape, userCuts } from '../core/shapes.ts';
import { selectRedoSteps, selectUndoSteps, useStore } from './store.ts';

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

/** How many steps the Undo control counts. */
const steps = () => selectUndoSteps(s());

describe('Undo on a sheet with a starting shape', () => {
  beforeEach(() => {
    useStore.setState(useStore.getInitialState(), true);
    useStore.setState({ restored: true });
  });

  it.each(['round', 'pointed'] as const)('leaves an untouched %s sheet as it is', (shape) => {
    s().setHistory(newHistory(6, shape));
    const sheet = s().history;
    expect(steps()).toBe(0);
    s().undo();
    expect(s().history).toBe(sheet);
    expect(startingShape(doc())).toBe(shape);
    expect(selectRedoSteps(s())).toBe(0);
  });

  it.each(['round', 'pointed'] as const)(
    'has no other piece to keep on an untouched %s sheet',
    (shape) => {
      s().setHistory(newHistory(6, shape));
      const sheet = s().history;
      s().keepOther();
      expect(s().history).toBe(sheet);
      expect(startingShape(doc())).toBe(shape);
    },
  );

  it('takes three presses for three cuts, and the fourth does nothing', () => {
    s().setHistory(newHistory(8, 'pointed'));
    const sheet = s().history;
    for (const x of [0.2, 0.4, 0.6]) s().commitCut(snip(x));
    for (const left of [2, 1, 0]) {
      expect(steps()).toBe(left + 1);
      s().undo();
      expect(userCuts(doc())).toBe(left);
    }
    expect(steps()).toBe(0);
    const shaped = s().history;
    s().undo();
    expect(s().history).toBe(shaped);
    expect(doc()).toEqual(sheet.doc);
    expect(startingShape(doc())).toBe('pointed');
    expect(selectRedoSteps(s())).toBe(3);
  });

  it('stops a hold at the shape: it goes on only while a step is left', () => {
    s().setHistory(newHistory(6, 'pointed'));
    for (const x of [0.2, 0.4, 0.6]) s().commitCut(snip(x));
    let presses = 0;
    while (steps() > 0) {
      s().undo();
      presses += 1;
    }
    expect(presses).toBe(3);
    expect(startingShape(doc())).toBe('pointed');
    expect(doc().cuts).toHaveLength(1);
  });

  it('still counts every cut on a plain sheet', () => {
    s().setHistory(newHistory(6));
    s().commitCut(snip(0.2));
    s().commitCut(snip(0.4));
    expect(steps()).toBe(2);
    s().undo();
    s().undo();
    expect(doc().cuts).toHaveLength(0);
    expect(steps()).toBe(0);
  });

  it("still brings back the paper a new sheet replaced, and then stops at that paper's shape", () => {
    s().setHistory(newHistory(6, 'round'));
    s().commitCut(snip(0.2));
    const work = doc();
    s().startNew(8, 'pointed');
    expect(userCuts(doc())).toBe(0);
    expect(steps()).toBe(1);
    s().undo();
    expect(doc()).toEqual(work);
    expect(steps()).toBe(1);
    s().undo();
    expect(steps()).toBe(0);
    s().undo();
    expect(startingShape(doc())).toBe('round');
    expect(doc().cuts).toHaveLength(1);
  });

  it('does nothing on a new shaped sheet once the offer of the old paper has gone', () => {
    s().setHistory(newHistory(6));
    s().commitCut(snip(0.2));
    s().startNew(6, 'round');
    s().dismissNew();
    const sheet = s().history;
    expect(steps()).toBe(0);
    s().undo();
    expect(s().history).toBe(sheet);
  });

  it('reads saved work whose shape had been undone, and Redo puts the shape back', () => {
    const shaped = newHistory(6, 'round');
    // As it was saved: no cuts, the shape among the undone ones.
    const old = historyFromDocument({ ...shaped.doc, cuts: [] }, [shaped.doc.cuts[0]!]);
    s().setHistory(old);
    expect(hasWork(s().history)).toBe(false);
    expect(startingShape(doc())).toBe('plain');
    expect(steps()).toBe(0);
    expect(selectRedoSteps(s())).toBe(1);
    s().undo();
    expect(s().history).toBe(old);
    s().redo();
    expect(doc()).toEqual(shaped.doc);
    expect(startingShape(doc())).toBe('round');
    expect(steps()).toBe(0);
    const back = s().history;
    s().undo();
    expect(s().history).toBe(back);
  });
});
