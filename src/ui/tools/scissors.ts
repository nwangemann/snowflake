// The scissors: the tool behind one finger, mouse or pen while it is armed.
// While a stroke is down, once per animation frame, it fits the path (`strokeToCut`) and
// runs the quick cut to see which pieces would fall; the overlay draws the raw line, the
// fitted amber line and the shaded pieces. On release it runs the full cut: a change is
// committed to the store; no change shakes the line, and the first misses of a session also
// show a hint. A line too tangled to be cut without holding the page still is not tried: it
// shakes as a miss does, and the hint says why. A cut that left a choice offers "Keep the other
// piece".

import { workOfCut, type CutSource } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper, tryCut, type TriedCut } from '../../core/history.ts';
import { applyCut, type Region } from '../../core/paper.ts';
import { strokeToCut, type Carry, type StrokeCut, type StrokeMode } from '../../core/stroke.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { screenToPaper, unitPerPixel } from '../../scene/view.ts';
import type { ScreenPoint } from '../input/pointerInput.ts';
import type { Notice } from '../notice.ts';
import { SCISSORS } from './constants.ts';
import type { ScissorsOverlay } from './scissorsOverlay.ts';
import type { OverlayPort, Tool } from './tool.ts';

export interface ScissorsDeps {
  port: OverlayPort;
  overlay: ScissorsOverlay;
  history: () => History;
  commit: (source: CutSource, tried?: TriedCut) => void;
  mode: () => StrokeMode;
  /** Which ends that stop inside the paper are carried on to its edge. */
  carry: () => Carry;
  notify: (notice: Notice) => void;
  reducedMotion: () => boolean;
  /** A stroke that cut nothing (it shook instead); `tangled` when the hint has said why. */
  onMiss?: (tangled: boolean) => void;
}

/** What a stroke would do, at the current view. */
export interface Fitted {
  cut: StrokeCut;
  source: CutSource;
  /** The pieces to shade: those that would fall, or the hole a closed loop would open. */
  shaded: Region[];
  /** The line is too tangled to be cut (`SCISSORS.tangled`): nothing is shaded. */
  tangled: boolean;
}

/** True for a line whose cut would hold the page still. */
const isTangled = (source: CutSource): boolean =>
  workOfCut(source, SCISSORS.tangled.work) > SCISSORS.tangled.work;

/** The scissors hold nothing pending: `settle` does nothing, `cancel` drops a stroke in progress. */
export function createScissors(deps: ScissorsDeps): Tool {
  const { port, overlay } = deps;
  let raw: Vec2[] = [];
  /** True from the start of a stroke to its end or cancel; other stroke events are ignored. */
  let stroking = false;
  /** The pointer's last screen point, and the fit last drawn: what the loupe shows. */
  let lastAt: ScreenPoint | null = null;
  let lastCut: StrokeCut | null = null;
  let frameRequest = 0;
  let misses = 0;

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
      deps.carry(),
    );
    if (!cut) return null;
    const source: CutSource = { tool: 'scissors', closed: cut.closed, points: cut.path, keep: 0 };
    if (isTangled(source)) return { cut, source, shaded: [], tangled: true };
    const outcome = applyCut(h.plan, currentPaper(h), cut.removal, { quick: true });
    if (!outcome.changed) return { cut, source, shaded: [], tangled: false };
    const shaded = outcome.fallen.length > 0 ? outcome.fallen : cut.closed ? [cut.removal] : [];
    return { cut, source, shaded, tangled: false };
  };

  const draw = (): void => {
    frameRequest = 0;
    const fitted = fit();
    lastCut = fitted?.cut ?? null;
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
      lastAt = p;
      const q = toPaper(p);
      if (q) raw.push(q);
    }
  };

  const miss = (tangled = false): void => {
    overlay.shake(deps.reducedMotion());
    deps.onMiss?.(tangled);
    if (tangled) {
      deps.notify({ kind: 'hint', text: SCISSORS.tangled.text });
      return;
    }
    misses += 1;
    if (misses <= SCISSORS.hint.count) deps.notify({ kind: 'hint', text: SCISSORS.hint.text });
  };

  /** The stroke lifted: cut, or shake the line. */
  const end = (p: ScreenPoint): void => {
    stopFrame();
    add([p]);
    const fitted = fit();
    if (!fitted) {
      overlay.set({ raw, fitted: null, closed: false, shaded: [] });
      miss();
      raw = [];
      return;
    }
    const { cut, source, tangled } = fitted;
    const out = tangled ? null : tryCut(deps.history(), source);
    if (out?.changed) {
      overlay.set(null);
      deps.commit(source, out);
      if (out.choices >= 2) deps.notify({ kind: 'keep', history: deps.history() });
    } else {
      overlay.set({ raw, fitted: cut.path, closed: cut.closed, shaded: [] });
      miss(tangled);
    }
    raw = [];
  };

  const cancel = (): void => {
    if (!stroking) return;
    stroking = false;
    stopFrame();
    raw = [];
    overlay.set(null);
  };

  return {
    input: {
      strokeStart: (p) => {
        stroking = true;
        raw = [];
        lastCut = null;
        add([p]);
        schedule();
      },
      strokeMove: (points) => {
        if (!stroking) return;
        add(points);
        schedule();
      },
      strokeEnd: (p) => {
        if (!stroking) return;
        stroking = false;
        end(p);
      },
      strokeCancel: cancel,
    },
    refresh: () => overlay.redraw(),
    settle: () => {},
    cancel,
    focus: () =>
      stroking && lastAt
        ? {
            at: { x: lastAt.x, y: lastAt.y },
            line: lastCut?.path ?? raw,
            closed: lastCut?.closed ?? false,
            hole: false,
          }
        : null,
    dispose: () => {
      stopFrame();
      overlay.destroy();
    },
  };
}
