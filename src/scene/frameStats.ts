// What the stage records about each frame it draws, for the `?perf` readout: when it was drawn,
// how long the frame's work took (stepping the animations and the render call), and the
// renderer's draw calls and triangles for the last frame. Kept in fixed rings filled in place,
// so recording allocates nothing in the render loop.

import { FRAME_STATS } from './layout.ts';

export class FrameStats {
  /** Frame times (ms, the animation frame's timestamp) of the last frames drawn, as a ring. */
  readonly times = new Float64Array(FRAME_STATS.frames);
  /** Milliseconds each of those frames' work took, in the same ring. */
  readonly work = new Float64Array(FRAME_STATS.frames);
  /** Frames recorded so far; the newest is at `(count − 1) % frames`. */
  count = 0;
  /** Draw calls and triangles of the last frame drawn. */
  calls = 0;
  triangles = 0;

  record(time: number, workMs: number, calls: number, triangles: number): void {
    const i = this.count % FRAME_STATS.frames;
    this.times[i] = time;
    this.work[i] = workMs;
    this.count += 1;
    this.calls = calls;
    this.triangles = triangles;
  }
}
