// Keeping flakes on the shelf: each of the visitor's own that has just been unfolded is drawn
// small by the stage and handed to the store, which keeps it on this device.

import type { FlakeDocument } from '../core/document.ts';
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
 * Keeps each flake as its reveal ends. An uncut sheet, a flake opened from a link or from the
 * shelf, and one already on the shelf are left alone. Returns the stop function.
 */
export function connectShelf(snapshot: Snapshot): () => void {
  return useStore.subscribe((state, prev) => {
    if (state.mode !== 'present' || prev.mode !== 'revealing' || state.origin !== 'work') return;
    const { doc } = state.history;
    if (doc.cuts.length === 0) return;
    const id = documentId(doc);
    if (state.shelf?.some((flake) => flake.id === id && flake.thumb)) return;
    void thumbnail(snapshot)
      .catch(() => null)
      .then((thumb) => state.keepOnShelf(doc, thumb));
  });
}

/** Keeps the flake the stage shows open now, whose document is `doc`, on the shelf with its picture. */
export async function keepShown(snapshot: Snapshot, doc: FlakeDocument): Promise<void> {
  const thumb = await thumbnail(snapshot).catch(() => null);
  await useStore.getState().keepOnShelf(doc, thumb);
}

/** A date in the reader's own words, e.g. "21 December 2026", or "21 Dec 2026" for `short`. */
export const dateText = (time: number, month: 'long' | 'short' = 'long'): string =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month, year: 'numeric' });
