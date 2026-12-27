// The loupe, loaded late: a chunk of its own, fetched once the page is idle, so the first load does
// not carry it. The conductor holds this stand-in. A finger that drags before the chunk has landed
// draws its line without a lens, and so does every drag if the chunk cannot be fetched. The lens is
// drawn under a mark left in the overlay at the start, so it lies where it would have.

import type { Companion } from '../conductor.ts';
import { whenIdle } from './idle.ts';
import type { Loupe, LoupeDeps } from './loupe.ts';

type Load = () => Promise<Pick<typeof import('./loupe.ts'), 'Loupe'>>;

export function createLateLoupe(
  svg: SVGSVGElement,
  deps: LoupeDeps,
  load: Load = () => import('./loupe.ts'),
): Companion {
  const mark = svg.appendChild(document.createComment('loupe'));
  let real: Loupe | null = null;
  let disposed = false;
  const cancelIdle = whenIdle(() => {
    load().then(
      (part) => {
        if (!disposed) real = new part.Loupe(svg, deps, mark);
      },
      () => {
        // Drags go on without a lens.
      },
    );
  });
  return {
    refresh: () => real?.refresh(),
    cancel: () => real?.cancel(),
    dispose: () => {
      disposed = true;
      cancelIdle();
      real?.dispose();
      mark.remove();
    },
  };
}
