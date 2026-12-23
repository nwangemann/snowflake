// Keeping flakes on the shelf: each of the visitor's own that has just been unfolded is drawn
// small by the stage and handed to the store, which keeps it on this device. A shelf picture
// never has the twin in it.

import type { FlakeDocument } from '../core/document.ts';
import { hasUserCuts, type History } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { SNAPSHOT } from '../scene/layout.ts';
import { useStore } from '../state/store.ts';
import { SHELF } from './constants.ts';
import { pngOf, type Snapshot } from './picture.ts';

/** The flake alone on a clear ground, SHELF.thumb pixels square; null when it cannot be drawn. */
async function thumbnail(snapshot: Snapshot): Promise<Blob | null> {
  const flake = snapshot(SHELF.render, SHELF.render, SNAPSHOT.thumbFill);
  if (!flake) return null;
  const canvas = document.createElement('canvas');
  canvas.width = SHELF.thumb;
  canvas.height = SHELF.thumb;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(flake, 0, 0, SHELF.thumb, SHELF.thumb);
  return pngOf(canvas);
}

/**
 * Keeps each flake once its reveal has ended. A sheet with nothing cut but its starting shape, a flake opened from a link or from
 * the shelf, and one already on the shelf are left alone. The picture is drawn SHELF.pictureDelayMs
 * after the reveal ends, so it costs the reveal's last frame nothing; it is drawn at once instead
 * when the stage is about to show another paper (another order dialled, a new sheet), which is
 * why this listens to the store before the conductor does. Returns the stop function.
 */
export function connectShelf(snapshot: Snapshot): () => void {
  let waiting: { history: History; timer: ReturnType<typeof setTimeout> } | null = null;
  const keep = (): void => {
    if (!waiting) return;
    const { history, timer } = waiting;
    clearTimeout(timer);
    waiting = null;
    void thumbnail(snapshot)
      .catch(() => null)
      .then((thumb) => useStore.getState().keepOnShelf(history.doc, thumb));
  };
  const unsubscribe = useStore.subscribe((state, prev) => {
    // The stage still shows the waiting flake's paper while this runs: draw it before it goes.
    if (waiting && (state.history !== waiting.history || state.variant !== null)) keep();
    if (state.mode !== 'present' || prev.mode !== 'revealing' || state.origin !== 'work') return;
    const { history } = state;
    if (!hasUserCuts(history)) return;
    const id = documentId(history.doc);
    // A folded record of this paper, left behind, is not the flake: its picture is of the wedge.
    if (state.shelf?.some((flake) => flake.id === id && flake.thumb && !flake.folded)) return;
    waiting = { history, timer: setTimeout(keep, SHELF.pictureDelayMs) };
  });
  return () => {
    unsubscribe();
    if (waiting) clearTimeout(waiting.timer);
    waiting = null;
  };
}

/**
 * Keeps the flake the stage shows open now, whose document is `doc`, on the shelf with its
 * picture, beside what is there: it takes no other flake's place.
 */
export async function keepShown(snapshot: Snapshot, doc: FlakeDocument): Promise<void> {
  const thumb = await thumbnail(snapshot).catch(() => null);
  await useStore.getState().keepBeside(doc, thumb);
}

/** A date in the reader's own words, e.g. "21 December 2026", or "21 Dec 2026" for `short`. */
export const dateText = (time: number, month: 'long' | 'short' = 'long'): string =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month, year: 'numeric' });
