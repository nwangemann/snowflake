// Keeping flakes on the shelf: each of the visitor's own that has just been unfolded is drawn
// small by the stage and handed to the store, which keeps it on this device. A shelf picture
// never has the twin in it. A paper put away folded is drawn here instead: the folded wedge with its
// cuts, never the open flake. Any other that has no picture is drawn from its document.

import type { FlakeDocument } from '../core/document.ts';
import { currentPaper, hasUserCuts, type History } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { SNAPSHOT } from '../scene/layout.ts';
import type { ShelfFlake } from '../state/db.ts';
import { selectKeptMark, selectShownPaper, useStore, type Discarded } from '../state/store.ts';
import { SHELF } from './constants.ts';
import { pngBytesOf, type Snapshot } from './picture.ts';
import { drawFolded } from './shelfPicture.ts';
import { pictureQueue } from './shelfPictures.ts';

/** The flake alone on a clear ground, SHELF.thumb pixels square; null when it cannot be drawn. */
async function thumbnail(snapshot: Snapshot): Promise<ArrayBuffer | null> {
  const flake = snapshot(SHELF.render, SHELF.render, SNAPSHOT.thumbFill);
  if (!flake) return null;
  const canvas = document.createElement('canvas');
  canvas.width = SHELF.thumb;
  canvas.height = SHELF.thumb;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(flake, 0, 0, SHELF.thumb, SHELF.thumb);
  return pngBytesOf(canvas);
}

/** The picture of a folded paper that is at hand (`drawFolded`); null when it cannot be drawn. */
function foldedThumbnail(history: History): Promise<ArrayBuffer | null> {
  const canvas = document.createElement('canvas');
  canvas.width = SHELF.thumb;
  canvas.height = SHELF.thumb;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  drawFolded(ctx, history.plan, currentPaper(history));
  return pngBytesOf(canvas);
}

/** The paper with this id among those just replaced, which need no replay; null when it is not there. */
function replacedPaper(discarded: Discarded | null, id: string): History | null {
  for (let offer = discarded; offer; offer = offer.earlier) {
    if (documentId(offer.before.doc) === id) return offer.before;
  }
  return null;
}

/** Draws the picture of a paper that was just put away folded, and hands it to the store. */
async function pictureFolded(id: string, paper: History): Promise<void> {
  try {
    const thumb = await foldedThumbnail(paper);
    if (thumb) await useStore.getState().savePictures([{ id, folded: true, thumb }]);
  } catch {
    // A paper that cannot be drawn keeps its empty box.
  }
}

/** True while this record, as it was seen, is among the saved ones and has no picture. */
const lacksPicture = ({ id, folded }: ShelfFlake): boolean =>
  useStore
    .getState()
    .shelf?.some((flake) => flake.id === id && !flake.thumb && flake.folded === folded) ?? false;

/**
 * Keeps each flake as its reveal ends, without a picture, so a page closed a moment later has it. A
 * sheet with nothing cut but its starting shape, a flake opened from a link or from the shelf, and
 * one already on the shelf are left alone. The picture is drawn SHELF.pictureDelayMs after the
 * reveal ends, so it costs the reveal's last frame nothing; it is drawn at once instead
 * when the stage is about to show another paper (another order dialed, an earlier step of the
 * flake, a decoration tried, a new sheet), which is why this listens to the store before the
 * conductor does. A decoration kept on the open flake (Keep it) makes it a flake with one more
 * cut, which is kept in the same way, after the flake it carries on from.
 *
 * Handing over the picture offers the flake to storage a second time if it refused the first. When it
 * refuses that too, or has not answered SHELF.answerMs after the reveal, the store is told
 * (`noteFlake`).
 *
 * Every other saved one without a picture gets one too, SHELF.pictureDelayMs after it is seen on the
 * shelf, so the drawing shares no frame with the new sheet's arrival: a paper that was just put away
 * folded is drawn here, from the paper at hand, and all the others in a worker (`shelfPictures.ts`).
 * Each record is tried once a visit. Returns the stop function.
 */
export function connectShelf(snapshot: Snapshot): () => void {
  interface Waiting {
    history: History;
    /** To its picture. */
    timer: ReturnType<typeof setTimeout>;
    /** Notes whether storage has the flake; called once for each time it was offered. */
    answered: (kept: boolean) => void;
  }
  let waiting: Waiting | null = null;
  /** The flakes unfolded here: the stage draws those. */
  const unfolded = new Set<string>();
  const pictures = pictureQueue({
    wanted: lacksPicture,
    save: (drawn) => useStore.getState().savePictures(drawn),
  });
  /** Each record tried, by its id and its date, which change when a folded paper is unfolded. */
  const tried = new Set<string>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (act: () => void): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      act();
    }, SHELF.pictureDelayMs);
    timers.add(timer);
  };
  const drawMissing = (shelf: readonly ShelfFlake[] | null, discarded: Discarded | null): void => {
    const others: ShelfFlake[] = [];
    for (const flake of shelf ?? []) {
      const key = `${flake.id} ${flake.createdAt}`;
      if (flake.thumb || tried.has(key) || (!flake.folded && unfolded.has(flake.id))) continue;
      tried.add(key);
      const known = flake.folded ? replacedPaper(discarded, flake.id) : null;
      if (known) later(() => void pictureFolded(flake.id, known));
      else others.push(flake);
    }
    if (others.length > 0) later(() => pictures.ask(others));
  };
  /** The saves begun, one after another: a flake that carries on finds the one before it saved. */
  let saving = Promise.resolve();
  const queue = (save: () => Promise<void>): void => {
    saving = saving.then(save, save);
  };
  const keep = (): void => {
    if (!waiting) return;
    const { history, timer, answered } = waiting;
    clearTimeout(timer);
    waiting = null;
    const drawn = thumbnail(snapshot).catch(() => null);
    queue(async () => {
      answered(await useStore.getState().keepOnShelf(history.doc, await drawn));
    });
  };
  drawMissing(useStore.getState().shelf, null);
  const unsubscribe = useStore.subscribe((state, prev) => {
    if (state.shelf !== prev.shelf) drawMissing(state.shelf, state.discarded);
    // The stage still shows the waiting flake's paper while this runs: draw it before it goes.
    if (waiting && selectShownPaper(state) !== currentPaper(waiting.history)) keep();
    const { history } = state;
    const opened = prev.mode === 'revealing';
    const keptOn = prev.mode === 'present' && prev.tried?.history === history;
    if (state.mode !== 'present' || state.origin !== 'work' || !(opened || keptOn)) return;
    if (!hasUserCuts(history)) return;
    const id = documentId(history.doc);
    // A folded record of this paper, left behind, is not the flake: its picture is of the wedge.
    if (state.shelf?.some((flake) => flake.id === id && flake.thumb && !flake.folded)) return;
    unfolded.add(id);
    const answer = setTimeout(() => {
      timers.delete(answer);
      useStore.getState().noteFlake(id, false);
    }, SHELF.answerMs);
    timers.add(answer);
    let offers = 0;
    let has = false;
    const answered = (kept: boolean): void => {
      offers += 1;
      has ||= kept;
      if (!has && offers < 2) return;
      clearTimeout(answer);
      timers.delete(answer);
      useStore.getState().noteFlake(id, has);
    };
    waiting = { history, timer: setTimeout(keep, SHELF.pictureDelayMs), answered };
    queue(async () => answered(await useStore.getState().keepOnShelf(history.doc, null)));
  });
  return () => {
    unsubscribe();
    if (waiting) clearTimeout(waiting.timer);
    waiting = null;
    pictures.stop();
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };
}

/**
 * A way to draw the open flake that always draws it finished: whatever view of it is on show is
 * ended first, since the stage draws the paper it holds. The card takes its pictures through this;
 * `connectShelf` needs none of it, drawing as it does before a view is shown.
 */
export const ofFinished =
  (snapshot: Snapshot): Snapshot =>
  (...asked) => {
    useStore.getState().showFinished();
    return snapshot(...asked);
  };

/**
 * Keeps the flake the stage shows open now, whose document is `doc`, on the shelf with its
 * picture, beside what is there: it takes no other flake's place. The picture is taken and the
 * flake it is an order of is read at the call, so that order may become the paper straight after.
 * True once storage has answered that it is saved; false when it refused.
 */
export async function keepShown(snapshot: Snapshot, doc: FlakeDocument): Promise<boolean> {
  const variantOf = selectKeptMark(useStore.getState());
  const thumb = await thumbnail(snapshot).catch(() => null);
  return useStore.getState().keepBeside(doc, thumb, variantOf);
}

/** A date in the reader's own words, e.g. "21 December 2026", or "21 Dec 2026" for `short`. */
export const dateText = (time: number, month: 'long' | 'short' = 'long'): string =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month, year: 'numeric' });
