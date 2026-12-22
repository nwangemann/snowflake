// The visitor's own snowfall: the newest pictures on the shelf drift down the backdrop when the
// page opens, and whenever a fresh sheet lies on the table, until the first cut. The backdrop
// driver draws them; this says which, and when.

import type { BackdropDriver } from '../scene/backdropDriver.ts';
import { THUMBS } from '../scene/backdrop.ts';
import { canRedo, canUndo, type History } from '../core/history.ts';
import type { ShelfFlake } from '../state/db.ts';
import { useStore } from '../state/store.ts';

/** A kept picture ready to draw; null when it cannot be read. */
const decode = (blob: Blob): Promise<ImageBitmap | null> =>
  createImageBitmap(blob).catch(() => null);

/** The newest flakes on the shelf that have a picture, at most THUMBS.count. */
const newest = (shelf: readonly ShelfFlake[] | null): { id: string; thumb: Blob }[] =>
  (shelf ?? []).flatMap(({ id, thumb }) => (thumb ? [{ id, thumb }] : [])).slice(0, THUMBS.count);

/** Feeds the shelf's newest pictures to the backdrop. Returns the stop function. */
export function connectSnowfall(driver: BackdropDriver): () => void {
  let live = true;
  let shown = '';
  /** The work as the page opened it: until it changes, the visitor has only just arrived. */
  let arrived: History | null = null;

  const showPictures = (shelf: readonly ShelfFlake[] | null) => {
    const flakes = newest(shelf);
    const ids = flakes.map((flake) => flake.id).join();
    if (ids === shown) return;
    shown = ids;
    void Promise.all(flakes.map((flake) => decode(flake.thumb))).then((decoded) => {
      const images = decoded.filter((image) => image !== null);
      if (live && ids === shown) driver.setThumbs(images);
      else for (const image of images) image.close();
    });
  };

  const follow = () => {
    const { mode, restored, origin, history, shelf } = useStore.getState();
    if (restored && origin === 'work') arrived ??= history;
    const untouched = history === arrived || !(canUndo(history) || canRedo(history));
    driver.setArrival(restored && mode === 'cutting' && untouched);
    showPictures(shelf);
  };

  follow();
  const stop = useStore.subscribe((state, prev) => {
    follow();
    if (state.history.plan !== prev.history.plan) driver.repaint();
  });
  return () => {
    live = false;
    stop();
  };
}
