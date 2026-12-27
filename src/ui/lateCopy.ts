// The menu's late part for a copy of everything saved, fetched the first time the menu opens, so the
// first load does not carry it. One that cannot be fetched is asked for again as the menu next opens;
// the menu does without it until then.

import { useCallback, useState } from 'react';

export type CopyPart = typeof import('./copyPart.ts');

let asked: Promise<CopyPart> | null = null;

function fetchCopyPart(): Promise<CopyPart> {
  asked ??= import('./copyPart.ts').catch((error: unknown) => {
    asked = null;
    throw error;
  });
  return asked;
}

/** The late part, or null until it is here, and what fetches it. */
export function useCopyPart(): [CopyPart | null, () => void] {
  const [part, setPart] = useState<CopyPart | null>(null);
  const fetch = useCallback(() => {
    fetchCopyPart().then(setPart, () => {});
  }, []);
  return [part, fetch];
}
