import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource } from '../core/document.ts';
import { commit, currentPaper, newHistory, type History } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import type { Region } from '../core/paper.ts';
import type { ShelfFlake } from '../state/db.ts';
import { selectShownPaper, useStore } from '../state/store.ts';
import { savePicture } from './picture.ts';
import { connectShelf, keepShown, ofFinished } from './shelf.ts';
import { borderCut } from './tryBorder.ts';

const s = () => useStore.getState();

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

/** A six-point flake of three cuts, just opened. */
function open(): History {
  const paper = [0.2, 0.4, 0.6].map(snip).reduce(commit, newHistory(6));
  useStore.setState({ history: paper, mode: 'revealing', origin: 'work' });
  return paper;
}

/** The papers the stage held when a picture was asked of it. */
let drawn: Region[] = [];
let held: Region | null = null;
const snapshot = (): null => {
  drawn.push(held!);
  return null;
};
let stops: (() => void)[] = [];

/** The ways an open flake is shown as something other than finished. */
const views: readonly (readonly [string, () => unknown])[] = [
  ['an earlier step', () => s().showStep(1)],
  ['a decoration being tried', () => s().tryOn(borderCut(s().history, 'beads', 'circle'))],
];

describe.each(views)('with %s on show', (_, look) => {
  beforeEach(() => {
    vi.useFakeTimers();
    useStore.setState(useStore.getInitialState(), true);
    drawn = [];
    // As in the app: the shelf hears of a change before the stage does.
    stops = [
      connectShelf(snapshot),
      useStore.subscribe((state) => {
        held = selectShownPaper(state);
      }),
    ];
  });
  afterEach(() => {
    for (const stop of stops) stop();
    vi.useRealTimers();
  });

  it('a saved picture is of the finished flake', async () => {
    const flake = open();
    s().setMode('present');
    look();
    expect(held).not.toBe(currentPaper(flake));
    drawn = [];
    await savePicture(ofFinished(snapshot), 'square', 'A name', 'No. 1');
    expect(drawn).toEqual([currentPaper(flake)]);
    expect(held).toBe(currentPaper(flake));
  });

  it('Save this one keeps a picture of the finished flake', async () => {
    const flake = open();
    s().setMode('present');
    look();
    drawn = [];
    await keepShown(ofFinished(snapshot), flake.doc);
    expect(drawn).toEqual([currentPaper(flake)]);
  });

  it("the shelf's picture, still to be drawn, is drawn before the view is shown", () => {
    const flake = open();
    s().setMode('present');
    expect(drawn).toEqual([]);
    look();
    expect(drawn).toEqual([currentPaper(flake)]);
    vi.runAllTimers();
    expect(drawn).toHaveLength(1);
  });
});

describe('a flake whose reveal has just ended', () => {
  const offers: (ArrayBuffer | null)[] = [];
  /** What storage answers to each offer; none at all when they run out. */
  let answers: boolean[];
  const { keepOnShelf } = useStore.getState();
  beforeEach(() => {
    vi.useFakeTimers();
    offers.length = 0;
    useStore.setState({
      refusedFlake: null,
      saveNews: null,
      keepOnShelf: (_, thumb) => {
        offers.push(thumb);
        const answer = answers.shift();
        return answer === undefined ? new Promise(() => {}) : Promise.resolve(answer);
      },
    });
    open();
    stops = [connectShelf(snapshot)];
  });
  afterEach(() => {
    for (const stop of stops) stop();
    vi.useRealTimers();
    useStore.setState({ keepOnShelf });
  });

  it('is saved at once, and again with its picture', async () => {
    answers = [true, true];
    s().setMode('present');
    await vi.advanceTimersByTimeAsync(0);
    expect(offers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(offers).toHaveLength(2);
    expect(s().refusedFlake).toBe(null);
  });

  it.each([
    ['refuses it twice', [false, false], true],
    ['takes it the second time', [false, true], false],
    ['takes it, but not its picture', [true, false], false],
    ['never answers', [], true],
  ])('is said not to be saved only if storage has not got it: it %s', async (_, given, said) => {
    answers = [...given];
    s().setMode('present');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s().refusedFlake !== null).toBe(said);
    expect(s().saveNews?.what).toBe(said ? 'flake' : undefined);
  });
});

describe('saved ones without a picture', () => {
  /** What the workers were sent. */
  let asked: unknown[];
  beforeEach(() => {
    vi.useFakeTimers();
    asked = [];
    vi.stubGlobal(
      'Worker',
      class extends EventTarget {
        constructor() {
          super();
          setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: {} })), 1);
        }
        postMessage(paper: unknown): void {
          asked.push(paper);
        }
        terminate(): void {}
      },
    );
    useStore.setState(useStore.getInitialState(), true);
    stops = [connectShelf(snapshot)];
  });
  afterEach(() => {
    for (const stop of stops) stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('are drawn from their documents, but for the one the stage has just unfolded', async () => {
    const { doc } = open();
    const { doc: other } = commit(newHistory(8), snip(0.3));
    const record = (document: typeof doc) =>
      ({ id: documentId(document), doc: document, createdAt: 1, thumb: null }) as ShelfFlake;
    const { refreshShelf } = s();
    useStore.setState({ refreshShelf: async () => {} });
    s().setMode('present');
    useStore.setState({ shelf: [record(doc), record(other)] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toEqual([{ doc: other, folded: false }]);
    useStore.setState({ refreshShelf });
  });
});
