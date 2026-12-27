// The card's late part, fetched once the page is idle, so the first load does not carry it and a
// card seldom opens without it. A card that does shows the rest of itself, and these pieces when
// they land. A part that cannot be fetched is asked for again as the next card opens, and by the
// button that prints.

import { useEffect, useState } from 'react';
import { whenIdle } from './tools/idle.ts';

export type CardPart = typeof import('./cardPart.ts');

let asked: Promise<CardPart> | null = null;

/** Fetches the part, unless it is here or on its way. */
export function fetchCardPart(): Promise<CardPart> {
  asked ??= import('./cardPart.ts').catch((error: unknown) => {
    asked = null;
    throw error;
  });
  return asked;
}

/** The card's late part, or null until it is here; `open` says that a card is waiting for it. */
export function useCardPart(open: boolean): CardPart | null {
  const [part, setPart] = useState<CardPart | null>(null);
  useEffect(() => {
    if (part) return;
    let live = true;
    const fetch = (): void => {
      fetchCardPart().then(
        (found) => {
          if (live) setPart(found);
        },
        () => {
          // The card does without, and asks again when it next opens.
        },
      );
    };
    const stop = open ? fetch() : whenIdle(fetch);
    return () => {
      live = false;
      stop?.();
    };
  }, [open, part]);
  return part;
}
