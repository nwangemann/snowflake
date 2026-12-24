import { useEffect, useState } from 'react';
import type { DecorSetId } from '../core/decorSets.ts';
import type { History } from '../core/history.ts';
import { crowdedSets } from './tools/decorSet.ts';
import { knownSetPicture, setPicture, type TilePicture } from './tools/decorTile.ts';

const NONE: ReadonlySet<DecorSetId> = new Set();

/** The sets there is no room for on `h`; none until that has been worked out for its paper. */
export function useCrowdedSets(h: History): ReadonlySet<DecorSetId> {
  const [known, setKnown] = useState<{ of: History; sets: ReadonlySet<DecorSetId> } | null>(null);
  useEffect(() => crowdedSets(h, (sets) => setKnown({ of: h, sets })), [h]);
  return known?.of === h ? known.sets : NONE;
}

/**
 * The picture for a set's tile. Each takes a while to work out, so the first time it comes a
 * moment after the tile, in a turn of its own, and the tiles are there at once.
 */
export function useSetPicture(set: DecorSetId): TilePicture | null {
  const [picture, setMade] = useState(() => knownSetPicture(set));
  useEffect(() => {
    if (picture) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // After the frame that shows the tiles, or the pictures would hold that frame back.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setMade(setPicture(set)), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [picture, set]);
  return picture;
}
