import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateDocument, type CutSource, type FlakeDocument } from '../core/document.ts';
import { documentId } from '../core/naming.ts';
import { readCopy, writeCopy } from './copyFile.ts';
import {
  memoryChannels,
  memoryDb,
  memoryLocks,
  memoryStorage,
  type MemoryDb,
} from './db.fixtures.ts';
import type { ShelfFlake, WorkRecord } from './db.ts';
import { asFolded } from './shelf.ts';

// Saved work under random use. A seeded visitor cuts, undoes, takes new sheets and takes them back,
// unfolds, brings saved papers to the table, deletes, opens copies of other devices and reloads,
// some of it while storage refuses and some of it with the page closed part way through a save.
// Whatever happens, a paper that left the table is found afterwards with every cut and undone cut
// it had, and no two snowflakes carry one number.
//
// A paper is owed from the moment it leaves the table (or its page goes) until the visitor changes
// it on a table again or deletes it; a paper of an opened copy is owed from then on.

/** What the test is made of. A failure names its seed and what the visitor did. */
const RANDOM = {
  /** Visitors, each with a seed of its own. */
  seeds: 40,
  /** Things each visitor does. */
  moves: 28,
  /** Where a cut may be: few places, so that papers meet papers like them. */
  places: [0.1, 0.22, 0.34, 0.46, 0.58, 0.7],
  /** How long the visitor waits after a move, in milliseconds: none, less than a save, or more. */
  waitsMs: [0, 30, 200, 400, 900],
  /** How long storage refuses, in milliseconds. */
  refusesMs: [150, 500, 1500, 4000],
  /** The steps of the database a page that is closed abruptly is still given. */
  lastSteps: [0, 1, 2, 3, 5, 8],
  /** Longer than every wait between two tries. */
  longMs: 60_000,
  /** One visitor on a quiet machine takes about 0.1 s. */
  timeoutMs: 120_000,
} as const;

/**
 * Which visitors: `VITE_RANDOM_WORK=<first seed>,<how many>` in the environment asks for others than
 * the usual ones, to see one failure again or to look further.
 */
const asked = ((): { from: number; seeds: number } => {
  const [from, seeds] = String(import.meta.env.VITE_RANDOM_WORK ?? '')
    .split(',')
    .map(Number);
  return from && from > 0
    ? { from, seeds: seeds && seeds > 0 ? seeds : 1 }
    : { from: 1, seeds: RANDOM.seeds };
})();

/** What the visitor does, and how often against the rest. */
const MOVES = [
  ['cut', 7],
  ['undo', 3],
  ['redo', 1],
  ['new', 3],
  ['undoNew', 1],
  ['unfold', 2],
  ['folded', 2],
  ['flake', 2],
  ['deleteFolded', 1],
  ['undoDelete', 1],
  ['reload', 2],
  ['close', 1],
  ['refuse', 2],
  ['copy', 1],
] as const;
type Move = (typeof MOVES)[number][0];

const snip = (x: number): CutSource => ({
  tool: 'scissors',
  closed: false,
  points: [
    [x, -0.05],
    [x + 0.05, 0.08],
    [x + 0.08, -0.05],
  ],
  keep: 0,
});

/** A paper as its steps, in the order they were cut: the cuts made, then the undone ones. */
type Steps = string[];
const stepsOf = ({ doc, redo }: Pick<WorkRecord, 'doc'> & { redo?: readonly CutSource[] }): Steps =>
  [String(doc.n), ...doc.cuts.map((c) => JSON.stringify(c))].concat(
    (redo ?? []).toReversed().map((c) => JSON.stringify(c)),
  );
const startsWith = (whole: Steps, part: Steps): boolean =>
  part.length <= whole.length && part.every((step, at) => whole[at] === step);

let db: MemoryDb;
let locks: ReturnType<typeof memoryLocks>;
let local: Map<string, string>;
let page: EventTarget;
let app: typeof import('./store.ts');
let close: () => void;
let crash: () => void;

const s = () => app.useStore.getState();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const table = (): WorkRecord => ({ doc: s().history.doc, redo: [...s().history.redo] });

async function open(): Promise<void> {
  page = new EventTarget();
  const tab = locks.tab();
  ({ crash } = tab);
  vi.stubGlobal('navigator', tab.navigator);
  vi.stubGlobal(
    'window',
    Object.assign(page, {
      location: { hash: '', pathname: '/', search: '' },
      history: { replaceState: () => {} },
    }),
  );
  vi.resetModules();
  app = await import('./store.ts');
  close = app.connectAutosave();
  await wait(2500);
}

/** The page goes, and `steps` more steps of its database are taken. */
async function leave(steps: number): Promise<void> {
  page.dispatchEvent(new Event('pagehide'));
  db.closesAt = db.steps + steps;
  await wait(100);
  close();
  crash();
  db.reopen();
}

/** Until the table can be cut again: a snowflake on show is folded back. */
async function settle(): Promise<void> {
  for (let tries = 0; tries < 20 && (s().mode !== 'cutting' || !s().ready); tries++) {
    if (s().mode === 'folding') s().foldedBack();
    else if (s().mode === 'present') s().closeFlake();
    else await wait(200);
  }
}

/** The saved snowflakes, or the folded papers, as the menu has them. */
async function shelf(folded: boolean): Promise<ShelfFlake[]> {
  await s().refreshShelf();
  return (s().shelf ?? []).filter((flake) => Boolean(flake.folded) === folded);
}

/** Everything that is stored as papers: the saved ones, the table and what was put aside. */
function held(): Steps[] {
  const flakes = [...db.stores.flakes.values()] as ShelfFlake[];
  const work = ['current', 'rescue', 'rescue-2', 'rescue-3']
    .map((key) => db.stores.work.get(key) as WorkRecord | undefined)
    .filter((record) => record !== undefined);
  return [...flakes, ...work].map(stepsOf);
}

/** A paper of one to three cuts. */
const somePaper = (roll: (n: number) => number): FlakeDocument =>
  validateDocument({
    version: 1,
    n: 6,
    cuts: Array.from({ length: 1 + roll(3) }, () => snip(RANDOM.places[roll(6)]!)),
  })!;

/** A snowflake as a release before numbers stored it: it gets its number when the page opens. */
function unnumbered(roll: (n: number) => number): ShelfFlake {
  const doc = somePaper(roll);
  return { id: documentId(doc), doc, name: '', number: 0, createdAt: roll(1000), thumb: null };
}

/** A device of somebody else, as a copy of it reads here. */
function copyOf(roll: (n: number) => number): ReturnType<typeof readCopy> {
  const undone = (): CutSource[] =>
    Array.from({ length: roll(3) }, () => snip(RANDOM.places[roll(6)]!));
  const flakes = new Map<string, ShelfFlake>();
  let highest = 0;
  for (let i = 0; i < 4; i++) {
    const doc = somePaper(roll);
    const base = {
      id: documentId(doc),
      doc,
      name: '',
      number: 0,
      createdAt: roll(1000),
      thumb: null,
    };
    flakes.set(
      base.id,
      roll(2) === 0
        ? { ...base, folded: true, redo: undone() }
        : { ...base, ordinal: (highest += 1 + roll(2)) },
    );
  }
  const text = writeCopy(
    {
      flakes: [...flakes.values()],
      table: roll(3) > 0 ? { doc: somePaper(roll), redo: undone() } : undefined,
      highest,
      aside: [],
    },
    5000,
  );
  return readCopy(text!);
}

interface Outcome {
  lost: string[];
  twice: number[];
  notes: number;
  log: string;
}

/** One visitor, from an empty browser to the end. */
async function visit(seed: number): Promise<Outcome> {
  let state = seed * 7919 + 1;
  const roll = (n: number): number =>
    Math.floor(((state = (state * 48271) % 2147483647) / 2147483647) * n);
  for (let i = 0; i < 3; i++) roll(2);
  const weight = MOVES.reduce((sum, [, share]) => sum + share, 0);
  const pick = (): Move => {
    let at = roll(weight);
    for (const [move, share] of MOVES) if ((at -= share) < 0) return move;
    return 'cut';
  };

  /** The papers that are owed, by their steps joined, with the move they were last on a table at. */
  const owed = new Map<string, { id: string; steps: Steps; since: string }>();
  const log: string[] = [];
  /** True once the visitor has changed the paper on the table since it came there. */
  let touched = false;

  const owe = (paper: WorkRecord, since: string): void => {
    if (paper.doc.cuts.length + paper.redo.length === 0) return;
    const steps = stepsOf(paper);
    owed.set(steps.join(), { id: documentId(paper.doc), steps, since });
  };
  /** The paper on the table is about to leave it, or its page is about to go. */
  const leaving = (since: string): void => {
    // A sheet with undone cuts only is not put away: it has no cut of the visitor's own.
    if (touched && table().doc.cuts.length > 0) owe(table(), since);
  };
  /** The visitor chose to change this paper, or to delete it: what it was is not owed. */
  const release = (paper: Steps): void => {
    for (const [key, { steps }] of owed) if (startsWith(paper, steps)) owed.delete(key);
  };
  const touch = (): void => {
    if (!touched) release(stepsOf(table()));
    touched = true;
    // A document is kept once: a sheet cut into the very paper that was put away is that paper,
    // and changing it changes the one there is.
    const id = documentId(table().doc);
    for (const [key, paper] of owed) if (paper.id === id) owed.delete(key);
  };

  // What an earlier release left: a few snowflakes without a number.
  for (let i = roll(4); i > 0; i--) {
    const flake = unnumbered(roll);
    db.stores.flakes.set(flake.id, flake);
    owe({ doc: flake.doc, redo: [] }, 'the start');
  }
  await open();
  for (let k = 0; k < RANDOM.moves; k++) {
    await settle();
    const move = pick();
    const place = RANDOM.places[roll(RANDOM.places.length)]!;
    const waitMs = RANDOM.waitsMs[roll(RANDOM.waitsMs.length)]!;
    const at = `${k} ${move}`;
    log.push(`${move}${move === 'cut' ? place : ''}~${waitMs}`);

    if (move === 'cut') {
      touch();
      s().commitCut(snip(place));
    } else if (move === 'undo' || move === 'redo') {
      const { doc, redo } = table();
      if (doc.cuts.length + redo.length > 0) {
        touch();
        s().dismissNew();
        s()[move]();
      }
    } else if (move === 'new') {
      leaving(at);
      s().startNew();
      if (roll(2) === 0) s().dismissNew();
      touched = false;
    } else if (move === 'undoNew') {
      const before = s().history;
      leaving(at);
      s().undoNew();
      if (s().history !== before) touched = false;
    } else if (move === 'unfold') {
      if (s().history.doc.cuts.length > 0) await s().keepOnShelf(s().history.doc, null);
    } else if (move === 'folded') {
      const papers = await shelf(true);
      if (papers.length > 0) {
        const before = s().history;
        leaving(at);
        await s().openFlake(papers[roll(papers.length)]!.id);
        if (s().history !== before) touched = false;
      }
    } else if (move === 'flake') {
      const flakes = await shelf(false);
      if (flakes.length > 0) {
        const flake = flakes[roll(flakes.length)]!;
        await s().openFlake(flake.id);
        if (s().mode === 'present') {
          const then = roll(4);
          if (then < 2) {
            leaving(at);
            s().keepCutting();
            touched = false;
          } else if (then === 2) {
            if (await s().deleteFlake()) release(stepsOf(flake));
          } else s().closeFlake();
        }
      }
    } else if (move === 'deleteFolded') {
      const papers = await shelf(true);
      if (papers.length > 0) {
        const paper = papers[roll(papers.length)]!;
        if ((await s().deleteFolded(paper.id)) && s().deleted?.id === paper.id)
          release(stepsOf(paper));
      }
    } else if (move === 'undoDelete') {
      await s().undoDelete();
    } else if (move === 'reload' || move === 'close') {
      leaving(at);
      // A reload gives the page time to save; a close may come at any step of the database.
      const steps = move === 'reload' ? Infinity : RANDOM.lastSteps[roll(RANDOM.lastSteps.length)]!;
      log.push(`(${steps})`);
      await leave(steps);
      await open();
      touched = false;
    } else if (move === 'refuse') {
      const only = roll(2) === 0 ? 'flakes' : null;
      const forMs = RANDOM.refusesMs[roll(RANDOM.refusesMs.length)]!;
      log.push(`(${only ?? 'all'} ${forMs})`);
      db.refuses = (kind, store) => kind === 'put' && (only === null || store === only);
      setTimeout(() => (db.refuses = () => false), forMs);
    } else {
      const copy = copyOf(roll);
      db.refuses = () => false;
      // A copy's paper that the table holds as undone cuts only counts as here already, and such
      // a sheet is not put away when another takes its place. The table is the one that is stored,
      // which a moment after a change is still the one before.
      const undone = [table(), db.stores.work.get('current') as WorkRecord | undefined].map(
        (work) => (work?.doc.cuts.length === 0 ? asFolded(work, 0)?.id : undefined),
      );
      const merged = copy.is === 'copy' ? await s().mergeCopy(copy) : null;
      if (copy.is === 'copy' && merged && merged.refused === 0) {
        const papers = [...copy.flakes, ...(copy.table ? [copy.table] : [])];
        for (const paper of papers)
          if (!undone.includes(asFolded({ doc: paper.doc, redo: paper.redo ?? [] }, 0)?.id))
            owe({ doc: paper.doc, redo: paper.redo ?? [] }, at);
      }
    }
    if (waitMs > 0) await wait(waitMs);
  }

  // The visitor goes for good, in no hurry, and comes back twice so that whatever a page left
  // behind for the next one has been taken in.
  await settle();
  db.refuses = () => false;
  await wait(RANDOM.longMs);
  leaving('end');
  await leave(Infinity);
  for (let i = 0; i < 2; i++) {
    await open();
    await wait(RANDOM.longMs);
    await leave(Infinity);
  }

  const have = held();
  const lost = [...owed.values()]
    .filter(({ steps }) => !have.some((whole) => startsWith(whole, steps)))
    .map(({ steps, since }) => `since ${since}: ${steps.length - 1} steps`);
  const numbers = ([...db.stores.flakes.values()] as ShelfFlake[]).flatMap(
    (flake) => flake.ordinal ?? [],
  );
  const twice = numbers.filter((number, at) => numbers.indexOf(number) !== at);
  const notes = [...local.keys()].filter((key) => key.startsWith('snowflake.unsaved.')).length;
  return { lost, twice, notes, log: log.join(' ') };
}

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  locks = memoryLocks();
  local = new Map();
  close = () => {};
  crash = () => {};
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal('localStorage', memoryStorage(local));
  vi.stubGlobal('document', { visibilityState: 'hidden' });
  vi.stubGlobal('BroadcastChannel', memoryChannels());
});

afterEach(async () => {
  await wait(RANDOM.longMs);
  close();
  crash();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saved work under random use', () => {
  it(
    'loses no paper and no undone cut, and gives no number twice',
    async () => {
      const faults: (Outcome & { seed: number })[] = [];
      const seeds = Array.from({ length: asked.seeds }, (_, at) => at + asked.from);
      for (const seed of seeds) {
        db = memoryDb();
        locks = memoryLocks();
        local = new Map();
        vi.stubGlobal('indexedDB', db.indexedDB);
        vi.stubGlobal('localStorage', memoryStorage(local));
        const outcome = await visit(seed);
        if (outcome.lost.length + outcome.twice.length + outcome.notes > 0)
          faults.push({ seed, ...outcome });
      }
      expect(faults).toEqual([]);
    },
    RANDOM.timeoutMs,
  );
});
