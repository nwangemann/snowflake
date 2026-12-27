// Decorate, loaded late, and the patterns with it. Their tools, drawings and options are a chunk of
// their own (`ui/decoratePart.ts`), fetched once the page is idle, so the first load does not carry
// them. These stand-ins are the two tools the conductor holds meanwhile: they take no input and
// hold nothing pending. Choosing Decorate before the chunk has arrived fetches it at once, and its
// tiles show when it lands, if Decorate is still the tool in hand. A chunk that cannot be fetched
// is said (`missed`) only when someone is waiting for it, and the next choice asks again.

import { NO_INPUT } from '../input/pointerInput.ts';
import type { Decorate } from './decorate.ts';
import { whenIdle } from './idle.ts';
import type { Tool } from './tool.ts';

/** The late part's module. */
export type LatePart = typeof import('../decoratePart.ts');

export interface LateDecorateDeps {
  /** Makes the two tools from the part that arrived. */
  make: (part: LatePart) => { decor: Decorate; pattern: Tool };
  /** The part is here and its tools are made. */
  arrived: (part: LatePart, decor: Decorate) => void;
  /** The part could not be fetched and `waiting` was true; `again` from the second such time on. */
  missed: (again: boolean) => void;
  /** True while Decorate or the patterns are the tool in hand. */
  waiting: () => boolean;
}

export interface LateDecorate {
  decor: Tool;
  pattern: Tool;
  /** Decorate was chosen: fetches the part now, unless it is here or on its way. */
  want: () => void;
}

type Load = () => Promise<LatePart>;

/** A tool that is not here yet: it does nothing until `real` answers with it. */
const standIn = (real: () => Tool | undefined, dispose: () => void): Tool => ({
  get input() {
    return real()?.input ?? NO_INPUT;
  },
  refresh: () => real()?.refresh(),
  settle: () => real()?.settle(),
  cancel: () => real()?.cancel(),
  focus: () => real()?.focus() ?? null,
  dispose,
});

export function createLateDecorate(
  deps: LateDecorateDeps,
  load: Load = () => import('../decoratePart.ts'),
): LateDecorate {
  let made: ReturnType<LateDecorateDeps['make']> | null = null;
  let loading = false;
  let disposed = false;
  let refusals = 0;

  const fetch = (): void => {
    if (loading || made || disposed) return;
    loading = true;
    load().then(
      (part) => {
        loading = false;
        if (disposed) return;
        made = deps.make(part);
        deps.arrived(part, made.decor);
      },
      () => {
        loading = false;
        if (disposed || !deps.waiting()) return;
        refusals += 1;
        deps.missed(refusals > 1);
      },
    );
  };
  const cancelIdle = whenIdle(fetch);
  const stop = (): void => {
    disposed = true;
    cancelIdle();
  };

  return {
    decor: standIn(
      () => made?.decor,
      () => {
        stop();
        made?.decor.dispose();
      },
    ),
    pattern: standIn(
      () => made?.pattern,
      () => {
        stop();
        made?.pattern.dispose();
      },
    ),
    want: fetch,
  };
}
