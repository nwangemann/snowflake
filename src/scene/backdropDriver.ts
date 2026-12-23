// The backdrop driver: owns the backdrop canvas, its state and the snow's frame timer. It paints
// when the state changes, and at WINDOW.fps while the window is on screen (blend above 0) and
// motion is allowed; with reduced motion the snow is painted once and stays still. The kept
// snowflakes' thumbnails give it a second reason to run: while `setArrival(true)` holds and there
// are any, they drift over the table at the same rate, and the timer stops once they have faded
// out. (The browser runs no animation frames for a hidden page, so neither does.) It follows the
// stage: every reveal and fold-back frame (`onReveal`) and the open flake's yaw (`onPose`). A
// change of the yaw alone (the open flake turning) is painted with the snow's next frame, not at
// once, so a turning flake repaints the backdrop at WINDOW.fps at most. A reveal frame that jumps
// (`fade` > 0) is cross-faded over as long.

import type { Vec2 } from '../core/symmetry.ts';
import {
  DEFAULT_BACKDROP,
  paintBackdrop,
  THUMBS,
  WINDOW,
  type BackdropState,
  type FlakeCopies,
} from './backdrop.ts';
import { fadeFrom } from './crossfade.ts';
import type { RevealEvent } from './reveal.ts';
import type { StagePose } from './Stage.ts';
import type { Insets } from './view.ts';

export interface BackdropDeps {
  /** Where the fitted wedge sits while cutting: the middle of the area the bars leave free. */
  freeCentre: (w: number, h: number) => { x: number; y: number };
  /** Where the open flake sits: the middle of the area the card leaves free. */
  openCentre: (w: number, h: number) => { x: number; y: number };
  /** The edges the thumbnails keep clear of over the table: the controls and the safe areas. */
  controls: (w: number, h: number) => Insets;
  /** The folded paper's convex outline on screen, counter-clockwise; null when there is none. */
  paper: () => readonly Vec2[] | null;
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
  /**
   * The kept snowflakes' pictures, at most THUMBS.count. They change places only out of sight:
   * new ones wait until none show.
   */
  setThumbs: (images: readonly ImageBitmap[]) => void;
  /** The open flake's pictures for its copies in the window's snow (now the driver's); null: none. */
  setCopies: (copies: FlakeCopies | null) => void;
  /** Whether the thumbnails drift over the table; they fade in and out. */
  setArrival: (on: boolean) => void;
  /** Paints again: the paper on the table has another shape. */
  repaint: () => void;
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
  /** 0: the wedge sits at the free centre; 1: the open flake at its own centre. */
  let centred = 0;
  let dirty = true;
  /** Only the yaw changed: paint with the next frame the snow's rate allows. */
  let lazy = false;
  let request = 0;
  let last = -Infinity;
  let origin = -1;
  let disposed = false;
  let arriving = false;
  /** Pictures waiting for the ones on show to be gone. */
  let waiting: readonly ImageBitmap[] | null = null;
  let images: readonly ImageBitmap[] = [];

  const goal = (): number => (arriving && images.length > 0 ? 1 : 0);
  const snowing = (): boolean => (state.blend > 0 || state.arrival > 0) && !deps.reducedMotion();

  /** Moves the thumbnails' fade over the table on by `seconds`; true while it is under way. */
  const fade = (seconds: number): boolean => {
    if (waiting && state.blend <= 0 && state.arrival <= 0) {
      for (const image of images) image.close();
      images = waiting;
      state.thumbs = images;
      waiting = null;
      dirty = true;
    }
    const to = goal();
    if (state.arrival === to) return false;
    const step = seconds / (to > 0 ? THUMBS.fadeIn : THUMBS.fadeOut);
    state.arrival = deps.reducedMotion()
      ? to
      : to > 0
        ? Math.min(1, state.arrival + step)
        : Math.max(0, state.arrival - step);
    dirty = true;
    return state.arrival !== to || waiting !== null;
  };

  const draw = (time: number): void => {
    if (!ctx || w === 0) return;
    const free = deps.freeCentre(w, h);
    const open = deps.openCentre(w, h);
    state.center = { x: lerp(free.x, open.x, centred), y: lerp(free.y, open.y, centred) };
    state.mode = state.blend >= 1 ? 'window' : 'table';
    // Over the table the thumbnails keep clear of the controls and the paper; in the window, whose
    // controls are away, they fall in from above the screen and out below it.
    if (state.blend <= 0) {
      state.area = deps.controls(w, h);
      state.paper = deps.paper();
      state.lanes = free;
    } else {
      const past = -(THUMBS.size[1] / 2 + THUMBS.gap + THUMBS.fade);
      state.area = { top: past, right: 0, bottom: past, left: 0 };
      state.paper = null;
      state.lanes = open;
    }
    const still = deps.reducedMotion();
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    paintBackdrop(ctx, w, h, state, still ? 0 : time, still);
    dirty = false;
    lazy = false;
  };

  const tick = (now: number): void => {
    request = 0;
    if (disposed) return;
    if (origin < 0) origin = now;
    const due = now - last >= 1000 / WINDOW.fps - 1;
    let fading = false;
    if (due) {
      // The first frame after a rest moves the fade on by one frame, not by the rest.
      fading = fade(Math.min(now - last, 2000 / WINDOW.fps) / 1000);
    }
    if (dirty || ((snowing() || lazy) && due)) {
      draw((now - origin) / 1000);
      last = now;
    }
    if (snowing() || lazy || fading || !due) schedule();
  };

  const schedule = (): void => {
    if (request === 0 && !disposed) request = requestAnimationFrame(tick);
  };

  const change = (): void => {
    dirty = true;
    schedule();
  };

  const set = (blend: number, lamp: number, yaw?: number, centre?: number): void => {
    const others =
      blend !== state.blend ||
      lamp !== state.lampRadius ||
      (centre !== undefined && centre !== centred);
    const turned = yaw !== undefined && yaw !== state.yaw;
    if (!others && !turned) return;
    state.blend = blend;
    state.lampRadius = lamp;
    if (yaw !== undefined) state.yaw = yaw;
    if (centre !== undefined) centred = centre;
    if (others) change();
    else {
      lazy = true;
      schedule();
    }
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
      // The reveal's camera carries the paper from the cutting view's place to the open flake's
      // place with the first fold; folding back carries it home again.
      const frame = event.frame;
      if (event.timeline === 'reveal' && event.fade > 0) fadeFrom(canvas, event.fade);
      const centre = event.timeline === 'reveal' ? event.frame.centred : 1 - event.frame.home;
      set(frame.backdropBlend, frame.lampRadius, frame.yaw, centre);
    },
    onPose(pose) {
      set(pose.backdropBlend, pose.lampRadius, pose.yaw, pose.backdropBlend > 0 ? 1 : 0);
    },
    setThumbs(next) {
      if (disposed) {
        for (const image of next) image.close();
        return;
      }
      for (const image of waiting ?? []) image.close();
      waiting = next;
      schedule();
    },
    setCopies(copies) {
      const was = state.copies;
      if (copies === was) return;
      was?.small.close();
      was?.large.close();
      state.copies = copies;
      if (state.blend > 0) change();
    },
    setArrival(on) {
      if (on === arriving) return;
      arriving = on;
      schedule();
    },
    repaint: change,
    paintAt: draw,
    dispose() {
      disposed = true;
      state.copies?.small.close();
      state.copies?.large.close();
      state.copies = null;
      for (const image of [...images, ...(waiting ?? [])]) image.close();
      if (request !== 0) cancelAnimationFrame(request);
      request = 0;
    },
  };
}
