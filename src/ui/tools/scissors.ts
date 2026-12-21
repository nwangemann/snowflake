// The scissors (S6.2): the tool behind one finger, mouse or pen while it is armed.
// While a stroke is down, once per animation frame, it fits the path (`strokeToCut`) and
// runs the quick cut to see which pieces would fall; the overlay draws the raw line, the
// fitted amber line and the shaded pieces. On release it runs the full cut: a change is
// committed to the store; no change shakes the line, and the first misses of a session also
// show a hint. A cut that left a choice offers "Keep the other piece".

import type { CutSource } from '../../core/document.ts';
import { quantise, removalOf } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper } from '../../core/history.ts';
import { applyCut, type Region } from '../../core/paper.ts';
import { strokeToCut, type StrokeCut, type StrokeMode } from '../../core/stroke.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { screenToPaper, unitPerPixel } from '../../scene/view.ts';
import type { ScreenPoint, ToolInput } from '../input/pointerInput.ts';
import { SCISSORS } from './constants.ts';
import type { OverlayPort, ScissorsOverlay } from './scissorsOverlay.ts';

/** A message for the controls layer, anchored at a screen point. */
export type Notice =
  | { kind: 'hint'; text: string; id: number }
  | { kind: 'keep'; history: History; at: { x: number; y: number }; id: number };

export interface ScissorsDeps {
  port: OverlayPort;
  overlay: ScissorsOverlay;
  history: () => History;
  commit: (source: CutSource) => void;
  mode: () => StrokeMode;
  notify: (notice: Notice) => void;
  reducedMotion: () => boolean;
}

/** What a stroke would do, at the current view. */
export interface Fitted {
  cut: StrokeCut;
  /** The pieces to shade: those that would fall, or the hole a closed loop would open. */
  shaded: Region[];
}

export interface Scissors extends ToolInput {
  /** Redraws the overlay (the view changed). */
  refresh: () => void;
  dispose: () => void;
}

export function createScissors(deps: ScissorsDeps): Scissors {
  const { port, overlay } = deps;
  let raw: Vec2[] = [];
  let frameRequest = 0;
  let misses = 0;
  let noticeId = 0;

  const toPaper = (p: ScreenPoint): Vec2 | null => {
    const frame = port.getFrame();
    const view = port.getView();
    return frame && view ? screenToPaper(frame, view, p.x, p.y) : null;
  };

  const fit = (): Fitted | null => {
    const frame = port.getFrame();
    const view = port.getView();
    if (!frame || !view || raw.length < 2) return null;
    const h = deps.history();
    const cut = strokeToCut(
      currentPaper(h),
      raw,
      deps.mode(),
      unitPerPixel(frame, view),
      h.plan.omega / 2,
    );
    if (!cut) return null;
    const outcome = applyCut(h.plan, currentPaper(h), cut.removal, { quick: true });
    if (!outcome.changed) return { cut, shaded: [] };
    const shaded = outcome.fallen.length > 0 ? outcome.fallen : cut.closed ? [cut.removal] : [];
    return { cut, shaded };
  };

  const draw = (): void => {
    frameRequest = 0;
    const fitted = fit();
    overlay.set({
      raw,
      fitted: fitted?.cut.path ?? null,
      closed: fitted?.cut.closed ?? false,
      shaded: fitted?.shaded ?? [],
    });
  };

  const schedule = (): void => {
    if (frameRequest === 0) frameRequest = requestAnimationFrame(draw);
  };

  const stopFrame = (): void => {
    if (frameRequest !== 0) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
  };

  const add = (points: readonly ScreenPoint[]): void => {
    for (const p of points) {
      const q = toPaper(p);
      if (q) raw.push(q);
    }
  };

  const miss = (): void => {
    overlay.shake(deps.reducedMotion());
    misses += 1;
    if (misses <= SCISSORS.hint.count) {
      noticeId += 1;
      deps.notify({ kind: 'hint', text: SCISSORS.hint.text, id: noticeId });
    }
  };

  return {
    strokeStart: (p) => {
      raw = [];
      add([p]);
      schedule();
    },
    strokeMove: (points) => {
      add(points);
      schedule();
    },
    strokeEnd: (p) => {
      stopFrame();
      add([p]);
      const fitted = fit();
      if (!fitted) {
        overlay.set({ raw, fitted: null, closed: false, shaded: [] });
        miss();
        raw = [];
        return;
      }
      const { cut } = fitted;
      const source: CutSource = { tool: 'scissors', closed: cut.closed, points: cut.path, keep: 0 };
      const h = deps.history();
      const before = currentPaper(h);
      const out = applyCut(h.plan, before, removalOf(quantise(source), before), { keep: 0 });
      if (out.changed) {
        overlay.set(null);
        deps.commit(source);
        if (out.choices >= 2) {
          noticeId += 1;
          deps.notify({
            kind: 'keep',
            history: deps.history(),
            at: { x: p.x, y: p.y },
            id: noticeId,
          });
        }
      } else {
        overlay.set({ raw, fitted: cut.path, closed: cut.closed, shaded: [] });
        miss();
      }
      raw = [];
    },
    strokeCancel: () => {
      stopFrame();
      raw = [];
      overlay.set(null);
    },
    refresh: () => overlay.redraw(),
    dispose: () => {
      stopFrame();
      overlay.destroy();
    },
  };
}
