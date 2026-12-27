// Saved snowflakes that the browser has dropped, put back. On a device that is full to the last byte
// Chromium can delete a site's whole database, also when this site was not the one writing. The page
// has read every record by then, so while it is open it can write them again.
//
// The same emptiness is what a visitor leaves who clears the site's data, and then nothing may come
// back. What tells the two apart (`isDropped`, with both looks of `find`):
// - This page has read a highest number above 0, and now there is neither a number nor a record.
//   Deleting every snowflake by hand leaves the number.
// - The marks of `MARKS` that were in localStorage then are there still, and nobody has set them anew:
//   clearing the site's data takes them as well. This page never sets one twice (`mark`), and one that
//   another page sets anew comes as an event that says there was none before.
// - It is so twice, `DROPPED.againMs` apart, so a clearing under way is not undone. A read that fails
//   is no answer.
//
// What was deleted in any tab stays deleted. Each tab tells the others of every record it takes away
// (`tell`), and a deletion and a putting back never run at once (`alone`, one Web Lock). A page kept
// for Back and Forward hears of nothing, so it forgets what it knew. A browser without either means to
// ask the other tabs is left as it is: nothing is put back there.
//
// Every write that makes a record goes through here (`isWhole`): the first new record would make a
// dropped database look like one in use.

import { DROPPED, DROPPED_CHANNEL, INTRO_SEEN_KEY, UNFOLDED_KEY } from './constants.ts';
import * as db from './db.ts';
import type { ShelfFlake } from './db.ts';

/** What was read; both null when storage gave no answer, or has lost what this page still holds. */
export interface ShelfRead {
  flakes: ShelfFlake[] | null;
  highest: number | null;
}

interface Known {
  flakes: readonly ShelfFlake[];
  highest: number;
  /** The marks that were there. */
  marks: readonly string[];
  /** `turn` as the reading began: a record told to be gone since then is not in it any more. */
  at: number;
}

/** What one tab tells the others: records that go, or a dropped database that is looked at or put back. */
interface Told {
  gone?: readonly string[];
  now?: 'look' | 'back' | 'done';
}

/** The marks of a visitor who has cut and unfolded: set once each, and never taken away by the app. */
const MARKS = [INTRO_SEEN_KEY, UNFOLDED_KEY];
/** Those this page has seen or set. */
const marked = new Set<string>();

/** The last whole reading; null when nothing may be put back. */
let known: Known | null = null;
let turn = 0;
/** For each record told to be gone, the turn it was told in. */
const gone = new Map<string, number>();
let channel: BroadcastChannel | null = null;
/** How often this page has learned that the site's data was cleared, or has gone away. */
let clears = 0;
/** The look at a database that seems dropped, while it runs. */
let finding: Promise<ShelfRead> | null = null;
/** True when another tab has begun to put its records back since this one's first look. */
let others = false;
/** What this tab knew as the other began. */
let before: Known | null = null;
/** How often putting back has failed in a row. */
let tries = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** What came of the last drop that was found. */
let outcome: 'back' | 'lost' | null = null;
let onBack = (): void => {};

/** Whether a first (a cut, an unfold) was marked; storage that fails counts as not yet. */
export function isMarked(key: string): boolean {
  try {
    if (localStorage.getItem(key) !== '1') return false;
    marked.add(key);
    return true;
  } catch {
    return false;
  }
}

/** Marks a first. Not again when it has gone since: that says the visitor cleared the site's data. */
export function mark(key: string): void {
  if (marked.has(key)) return;
  try {
    localStorage.setItem(key, '1');
    marked.add(key);
  } catch {
    // Storage that fails only means the first-visit words may show again next visit.
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function say(message: Told): void {
  // A channel has no target origin: it reaches this site's own pages only.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  channel?.postMessage(message);
}

function note(ids: readonly string[]): void {
  turn += 1;
  for (const id of ids) gone.set(id, turn);
}

/** Tells every tab, this one too, that these records were taken away: they are not put back. */
export function tell(ids: readonly string[]): void {
  if (ids.length === 0) return;
  note(ids);
  say({ gone: ids });
}

const locks = (): LockManager | undefined => globalThis.navigator?.locks;

/** Runs `act` while no tab deletes a record or puts any back; at once where there are no locks. */
async function alone<T>(act: () => Promise<T>): Promise<T> {
  let begun: Promise<T> | null = null;
  const once = () => (begun ??= act());
  try {
    await locks()?.request(DROPPED_CHANNEL, once);
  } catch {
    // Refused, or `act` failed, which the caller hears below.
  }
  return once();
}

/** One reading of the records and the highest number; a whole one is what this page knows from then on. */
async function readOnce(): Promise<ShelfRead> {
  const at = turn;
  const [flakes, highest] = await Promise.all([db.loadFlakes(), db.loadHighest()]);
  if (flakes && highest && (!known || known.at <= at)) {
    const marks = MARKS.filter(isMarked);
    tries = 0;
    known = channel && locks() && marks.length > 0 ? { flakes, highest, marks, at } : null;
  }
  return { flakes, highest };
}

/** Nothing this page has read so far may be put back. */
function forget(): void {
  known = null;
  before = null;
  clears += 1;
}

const isEmpty = ({ flakes, highest }: ShelfRead): boolean => flakes?.length === 0 && highest === 0;

/**
 * Reads the saved ones, newest first. Where the browser has dropped them they are put back first, or,
 * when storage refuses, nothing is answered, and it is tried again after a while.
 */
export async function readShelf(asked = false): Promise<ShelfRead> {
  if (finding) return finding;
  const read = await readOnce();
  const failed = read.flakes === null || read.highest === null;
  if (!known || (!failed && !isEmpty(read))) return read;
  if (failed) {
    later();
    return read;
  }
  finding ??= find(known, read, asked).finally(() => (finding = null));
  return finding;
}

async function find(mine: Known, first: ShelfRead, asked: boolean): Promise<ShelfRead> {
  const stays = marksStay(mine);
  if (!stays()) return first;
  others = false;
  if (!asked) say({ now: 'look' });
  await wait(DROPPED.againMs);
  return putBack(mine, stays, () => others);
}

/** Whether nothing says that the visitor cleared the site's data since `mine` was read; if so it is forgotten. */
const marksStay = (mine: Known) => {
  const was = clears;
  return (): boolean => {
    if (clears === was && !mine.marks.every(isMarked)) forget();
    return clears === was;
  };
};

/**
 * The second look, and what is missing written again, with no other tab doing the same meanwhile.
 * `sure` when another tab has looked twice as well: it may know fewer of them than this one.
 */
const putBack = (mine: Known, stays: () => boolean, sure: () => boolean): Promise<ShelfRead> =>
  alone(async () => {
    // What was told by a tab that had its turn just before is heard by then.
    await wait(DROPPED.hearMs);
    const second = await readOnce();
    if (!stays()) return second;
    if (second.flakes === null || second.highest === null) return lost();
    if (!isEmpty(second) && !sure()) return second;
    const there = new Set(second.flakes.map(({ id }) => id));
    const missing = mine.flakes.filter(
      ({ id }) => !there.has(id) && (gone.get(id) ?? 0) <= mine.at,
    );
    if (missing.length === 0 && second.highest >= mine.highest) return second;
    const flakes = await Promise.all(missing.map(db.holdPicture));
    if (!stays()) return second;
    say({ now: 'back' });
    // Until all of it is read again this page knows these.
    known = mine;
    const copy = { flakes, table: null, highest: mine.highest, savedAt: 0 };
    const merged =
      (await db.mergeCopy(copy)) ??
      (await db.mergeCopy({ ...copy, flakes: flakes.map((flake) => ({ ...flake, thumb: null })) }));
    if (!merged) return lost();
    outcome = 'back';
    const read = await readOnce();
    say({ now: 'done' });
    setTimeout(onBack);
    return read;
  });

/** Storage would not take them back, or did not answer: this page still has them, and tries again. */
function lost(): ShelfRead {
  outcome = 'lost';
  later();
  return { flakes: null, highest: null };
}

function later(): void {
  const ms = DROPPED.laterMs[tries];
  if (timer !== undefined || ms === undefined) return;
  tries += 1;
  timer = setTimeout(() => {
    timer = undefined;
    void readShelf();
  }, ms);
}

/**
 * Whether a record may be written: false while the browser has dropped the others and they could not
 * be put back yet. It costs one short read, and none on a device without numbered snowflakes.
 */
export async function isWhole(): Promise<boolean> {
  if (!known) return true;
  const highest = (await db.loadHighest()) ?? (await db.loadHighest());
  return highest !== 0 || (await readShelf()).flakes !== null;
}

/** What came of a drop found since this was last asked; null when there was none. */
export function takeOutcome(): 'back' | 'lost' | null {
  const was = outcome;
  outcome = null;
  return was;
}

// The writes of `db.ts` that make a record or take one away for good, as the page may use them.

export const keepFlake: typeof db.keepFlake = async (...given) =>
  (await isWhole()) ? db.keepFlake(...given) : null;
export const keepAside: typeof db.keepAside = async (...given) =>
  (await isWhole()) && db.keepAside(...given);
export const restoreFlake: typeof db.restoreFlake = async (...given) =>
  (await isWhole()) && db.restoreFlake(...given);

/** Pictures drawn since the records were read are put back with them. */
export const savePictures: typeof db.savePictures = async (pictures) => {
  const saved = await db.savePictures(pictures);
  const drawn = new Map(pictures.filter(({ id }) => saved.includes(id)).map((p) => [p.id, p]));
  if (known && drawn.size > 0)
    known = {
      ...known,
      flakes: known.flakes.map((flake) => {
        const picture = !flake.thumb && drawn.get(flake.id);
        return picture && picture.folded === Boolean(flake.folded)
          ? { ...flake, thumb: picture.thumb }
          : flake;
      }),
    };
  return saved;
};

/** Told before, in case this page ends, and after, for a tab that read the record in between. */
const taking = <T>(id: string, act: () => Promise<T>): Promise<T> =>
  alone(async () => {
    tell([id]);
    const done = await act();
    tell([id]);
    return done;
  });
export const removeFlake: typeof db.removeFlake = (id) => taking(id, () => db.removeFlake(id));
export const removeFolded: typeof db.removeFolded = (id) => taking(id, () => db.removeFolded(id));

/** A page that finds nothing saved asks the others: one of them may know what was dropped. */
export const askOthers = (): void => say({ now: 'look' });

function heard({ data }: MessageEvent<Told>): void {
  if (data.gone) note(data.gone);
  // After a look of this tab's own: it may have been of an earlier drop.
  if (data.now === 'look') void Promise.resolve(finding).then(() => readShelf(true));
  if (data.now === 'back') {
    others = true;
    before = known;
  }
  if (data.now === 'done') void supply();
}

/** Another tab has put back what it knew: this one adds what only it knows. */
async function supply(): Promise<void> {
  const mine = before;
  before = null;
  // A look that is under way does that itself.
  if (mine && !finding) await putBack(mine, marksStay(mine), () => true);
  onBack();
}

function changedElsewhere({ key, oldValue, newValue }: StorageEvent): void {
  if (key === null || (MARKS.includes(key) && known?.marks.includes(key)))
    if (key === null || oldValue === null || newValue === null) forget();
}

/** Hears the other tabs from now on; `back` is called when dropped records were put back, by any tab. */
export function listen(back: () => void): void {
  onBack = back;
  try {
    channel ??= new BroadcastChannel(DROPPED_CHANNEL);
    channel.addEventListener('message', heard);
  } catch {
    // Then nothing is ever put back.
  }
  window.addEventListener('storage', changedElsewhere);
}

/** The page goes away, perhaps to be kept for Back: what others do from now on is not heard. */
export function stopListening(): void {
  forget();
  clearTimeout(timer);
  timer = undefined;
  channel?.close();
  channel = null;
  onBack = () => {};
  window.removeEventListener('storage', changedElsewhere);
}
