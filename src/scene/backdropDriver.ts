// The backdrop driver: owns the backdrop canvas, its state and the snow's frame timer. It paints
// when the state changes, and at WINDOW.fps while the window is on screen (blend above 0) and
// motion is allowed; with reduced motion the snow is painted once and stays still. It follows the
// stage: every reveal and fold-back frame (`onReveal`) and the open flake's yaw (`onPose`).

import { DEFAULT_BACKDROP, paintBackdrop, WINDOW, type BackdropState } from './backdrop.ts';
import type { RevealEvent } from './reveal.ts';
import type { StagePose } from './Stage.ts';

export interface BackdropDeps {
  /** Where the fitted wedge sits while cutting: the middle of the area the bars leave free. */
  freeCentre: (w: number, h: number) => { x: number; y: number };
  reducedMotion: () => boolean;
  /** The device pixel ratio the canvas is drawn at. */
  pixelRatio: () => number;
}

export interface BackdropDriver {
  /** The state it paints; read only. */
  readonly state: BackdropState;
  /** Sizes the canvas to its CSS box and repaints. */
  resize: () => void;
  onReveal: (event: RevealEvent) => void;
  onPose: (pose: StagePose) => void;
  /** Paints now, at `timeSeconds`, whatever the timer says (for tests and shots). */
  paintAt: (timeSeconds: number) => void;
  dispose: () => void;
}

const lerp = (a: number, b: number, f: number): number => a + (b - a) * f;

export function createBackdropDriver(
  canvas: HTMLCanvasElement,
  deps: BackdropDeps,
): BackdropDriver {
  const state: BackdropState = { ...DEFAULT_BACKDROP };
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  /** 0: the wedge sits at the free centre; 1: the open flake at the canvas centre. */
  let centred = 0;
  let dirty = true;
  let request = 0;
  let last = -Infinity;
  let origin = -1;
  let disposed = false;

  const snowing = (): boolean => state.blend > 0 && !deps.reducedMotion();

  const draw = (time: number): void => {
    if (!ctx || w === 0) return;
    const free = deps.freeCentre(w, h);
    state.center = { x: lerp(free.x, w / 2, centred), y: lerp(free.y, h / 2, centred) };
    state.mode = state.blend >= 1 ? 'window' : 'table';
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    paintBackdrop(ctx, w, h, state, deps.reducedMotion() ? 0 : time);
    dirty = false;
  };

  const tick = (now: number): void => {
    request = 0;
    if (disposed) return;
    if (origin < 0) origin = now;
    const due = now - last >= 1000 / WINDOW.fps - 1;
    if (dirty || (snowing() && due)) {
      draw((now - origin) / 1000);
      last = now;
    }
    if (snowing()) schedule();
  };

  const schedule = (): void => {
    if (request === 0 && !disposed) request = requestAnimationFrame(tick);
  };

  const change = (): void => {
    dirty = true;
    schedule();
  };

  const set = (blend: number, lamp: number, yaw?: number, centre?: number): void => {
    if (
      blend === state.blend &&
      lamp === state.lampRadius &&
      (yaw === undefined || yaw === state.yaw) &&
      (centre === undefined || centre === centred)
    ) {
      return;
    }
    state.blend = blend;
    state.lampRadius = lamp;
    if (yaw !== undefined) state.yaw = yaw;
    if (centre !== undefined) centred = centre;
    change();
  };

  return {
    state,
    resize() {
      const ratio = deps.pixelRatio();
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(w * ratio));
      canvas.height = Math.max(1, Math.round(h * ratio));
      change();
    },
    onReveal(event) {
      if (event.type !== 'frame') return;
      // The reveal's camera carries the paper from the cutting view's place to the middle of
      // the canvas with the first fold; folding back carries it home again.
      const frame = event.frame;
      const centre = event.timeline === 'reveal' ? event.frame.centred : 1 - event.frame.home;
      set(frame.backdropBlend, frame.lampRadius, frame.yaw, centre);
    },
    onPose(pose) {
      set(pose.backdropBlend, pose.lampRadius, pose.yaw, pose.backdropBlend > 0 ? 1 : 0);
    },
    paintAt: draw,
    dispose() {
      disposed = true;
      if (request !== 0) cancelAnimationFrame(request);
      request = 0;
    },
  };
}
