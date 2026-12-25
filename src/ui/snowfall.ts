// The visitor's own snowfall: the newest pictures on the shelf drift down the backdrop when the
// page opens, and whenever a fresh sheet lies on the table, until the first cut. And each flake's
// own: while it opens, small pictures of it are made for the snow behind it and for the snow
// burst. The backdrop driver and the stage draw them; this says which, and when.

import type { BackdropDriver } from '../scene/backdropDriver.ts';
import { THUMBS } from '../scene/backdrop.ts';
import { hasUserCuts, hasWork, type History } from '../core/history.ts';
import type { ShelfFlake, StoredPicture } from '../state/db.ts';
import { selectNamed, useStore, type AppState } from '../state/store.ts';
import { makeSprites } from './flakeSprites.ts';
import { afterFrame, outlineOf } from './outline.ts';
import { pictureFile } from './picture.ts';

/** A kept picture ready to draw; null when it cannot be read. */
const decode = (stored: StoredPicture): Promise<ImageBitmap | null> =>
  createImageBitmap(pictureFile(stored)).catch(() => null);

/**
 * The newest flakes on the shelf that have a picture, at most THUMBS.count. A paper put away
 * folded is no snowflake yet: it does not drift.
 */
const newest = (shelf: readonly ShelfFlake[] | null): { id: string; thumb: StoredPicture }[] =>
  (shelf ?? [])
    .flatMap(({ id, thumb, folded }) => (thumb && !folded ? [{ id, thumb }] : []))
    .slice(0, THUMBS.count);

/** What takes the picture of the flake for the snow burst (the stage). */
export interface BurstPort {
  setBurstPicture: (picture: OffscreenCanvas | null) => void;
}

/**
 * Feeds the shelf's newest pictures to the backdrop, and the open flake's to the backdrop and the
 * burst. Returns the stop function.
 */
export function connectSnowfall(driver: BackdropDriver, burst: BurstPort): () => void {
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

  /** The flake whose copies are in the snow, or on their way there. */
  let copied: History | null = null;
  const clearCopies = () => {
    copied = null;
    driver.setCopies(null);
    burst.setBurstPicture(null);
  };
  /**
   * Each step waits for a frame, so the reveal's hush stays smooth. Another order of the flake on
   * show keeps the last copies until its own are ready; a sheet nobody has cut has none.
   */
  const showCopies = async (flake: History) => {
    copied = flake;
    const outline = await outlineOf(flake);
    await afterFrame();
    if (!live || copied !== flake) return;
    const sprites = makeSprites(outline);
    driver.setCopies(sprites.copies);
    burst.setBurstPicture(sprites.burst);
  };
  const followOpen = (state: AppState, wasOpen: boolean) => {
    if (state.mode !== 'revealing' && state.mode !== 'present') return;
    const flake = selectNamed(state);
    if (flake === copied) return;
    if (!wasOpen || !hasUserCuts(flake)) clearCopies();
    if (hasUserCuts(flake)) void showCopies(flake);
  };

  const follow = () => {
    const { mode, ready, origin, history, shelf } = useStore.getState();
    if (ready && origin === 'work') arrived ??= history;
    const untouched = history === arrived || !hasWork(history);
    driver.setArrival(ready && mode === 'cutting' && untouched);
    showPictures(shelf);
  };

  follow();
  const stop = useStore.subscribe((state, prev) => {
    follow();
    followOpen(state, prev.mode === 'present');
    if (state.history.plan !== prev.history.plan) driver.repaint();
  });
  return () => {
    live = false;
    stop();
  };
}
