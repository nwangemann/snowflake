// Surprise, loaded late. The chooser, its calm map and the overlay drawing are a chunk of their
// own, fetched once the page is idle, so the first load does not carry them. This stand-in is
// what the app holds meanwhile: a tap before the chunk has arrived fetches it at once and cuts
// when it lands, however many times the button was pressed while waiting.
//
// The arrival cue belongs to the late part. The stand-in keeps its clock for it: the quiet spell
// counts from the start of the page, and an input before the chunk lands ends the cue as it
// would have afterward.

import { whenIdle } from './idle.ts';
import type { SurpriseControl, SurpriseDeps } from './surprise.ts';

/** The inputs that end the arrival cue, heard while capturing on the window. */
export const CUE_ENDS = ['pointerdown', 'keydown', 'wheel'] as const;

export interface LateSurpriseDeps extends SurpriseDeps {
  /** The chunk could not be fetched for a tap that waited; `again` from the second such time on. */
  refused: (again: boolean) => void;
}

type Load = () => Promise<Pick<typeof import('./surprise.ts'), 'createSurprise'>>;

export function createLateSurprise(
  deps: LateSurpriseDeps,
  load: Load = () => import('./surprise.ts'),
): SurpriseControl {
  const since = performance.now();
  let real: SurpriseControl | null = null;
  let loading = false;
  let wanted = false;
  let touched = false;
  let disposed = false;
  let refusals = 0;

  const onInput = (): void => {
    touched = true;
    stopListening();
  };
  const stopListening = (): void => {
    for (const name of CUE_ENDS) window.removeEventListener(name, onInput, true);
  };
  for (const name of CUE_ENDS) window.addEventListener(name, onInput, true);

  const fetch = (): void => {
    if (loading || real || disposed) return;
    loading = true;
    load().then(
      ({ createSurprise }) => {
        loading = false;
        if (disposed) return;
        stopListening();
        real = createSurprise({ ...deps, quietSince: touched ? null : since });
        if (wanted) real.run();
        wanted = false;
      },
      () => {
        // The chunk did not arrive: the tap that waited cut nothing, and the next one asks again.
        loading = false;
        if (disposed || !wanted) return;
        wanted = false;
        refusals += 1;
        deps.refused(refusals > 1);
      },
    );
  };

  const cancelIdle = whenIdle(fetch);

  return {
    run: () => {
      if (real) return real.run();
      if (!deps.enabled()) return false;
      wanted = true;
      fetch();
      return true;
    },
    refresh: () => real?.refresh(),
    cancel: () => {
      wanted = false;
      real?.cancel();
    },
    dispose: () => {
      disposed = true;
      wanted = false;
      cancelIdle();
      stopListening();
      real?.dispose();
    },
  };
}
