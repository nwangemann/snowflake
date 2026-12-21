// The open flake's pose while it is being looked at (S7.2): a drag turns it, a release lets
// it coast with exponential damping, and left alone it eases back to face-on. Pure arithmetic
// with no three.js: the stage reads `yaw`, `pitch` and `zoom` after each `step`.

import { PRESENT } from './layout.ts';
import { easeInOutCubic } from './reveal.ts';

const TURN = 2 * Math.PI;
const PITCH_MAX = (PRESENT.pitchMaxDeg * Math.PI) / 180;
const RAD_PER_PX = (PRESENT.degPerPx * Math.PI) / 180;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

type Phase = 'hold' | 'drag' | 'coast' | 'return';

export class PresentPose {
  yaw: number;
  pitch: number;
  zoom = 1;

  private phase: Phase = 'hold';
  private vyaw = 0;
  private vpitch = 0;
  /** Time of the last drag move, and the speed it implied, in milliseconds and radians per second. */
  private lastMove = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private last = -1;
  private from = { yaw: 0, pitch: 0, zoom: 1 };
  private resetZoom = false;
  private started = 0;

  constructor(yaw: number, pitch: number) {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  get moving(): boolean {
    return this.phase === 'coast' || this.phase === 'return';
  }

  /** The flake is held by a pointer. */
  grab(): void {
    this.phase = 'drag';
    this.vyaw = 0;
    this.vpitch = 0;
    this.lastMove = 0;
  }

  /** A drag of (dx, dy) screen pixels at time `t` milliseconds. */
  drag(dx: number, dy: number, t: number): void {
    if (this.phase !== 'drag') this.grab();
    const pitch = clamp(this.pitch + dy * RAD_PER_PX, -PITCH_MAX, PITCH_MAX);
    const dyaw = dx * RAD_PER_PX;
    const dt = this.lastMove > 0 ? (t - this.lastMove) / 1000 : 0;
    this.yaw += dyaw;
    const dpitch = pitch - this.pitch;
    this.pitch = pitch;
    if (dt > 0) {
      // Smoothed over the last few moves so one jittery sample does not decide the fling.
      this.lastYaw = 0.5 * this.lastYaw + (0.5 * dyaw) / dt;
      this.lastPitch = 0.5 * this.lastPitch + (0.5 * dpitch) / dt;
    }
    this.lastMove = t;
  }

  /** The pointer lets go at time `t` (milliseconds); a recent fast drag coasts on. */
  release(t: number): void {
    const fresh = this.phase === 'drag' && t - this.lastMove <= PRESENT.flingWindowMs;
    this.vyaw = fresh ? this.lastYaw : 0;
    this.vpitch = fresh ? this.lastPitch : 0;
    this.lastYaw = 0;
    this.lastPitch = 0;
    this.phase = Math.hypot(this.vyaw, this.vpitch) > PRESENT.stopSpeed ? 'coast' : 'hold';
    this.last = -1;
  }

  /** Multiplies the zoom by `factor`, kept between the limits. */
  zoomBy(factor: number): void {
    this.zoom = clamp(this.zoom * factor, PRESENT.zoomMin, PRESENT.zoomMax);
  }

  /** Eases back to face-on (and, with `zoom`, to the fitted distance). */
  easeHome(zoom: boolean): void {
    this.phase = 'return';
    this.resetZoom = zoom;
    this.started = -1;
  }

  /** Advances to time `now` (milliseconds); true while it needs another frame. */
  step(now: number): boolean {
    if (this.phase === 'coast') {
      const dt = this.last < 0 ? 0 : Math.min((now - this.last) / 1000, PRESENT.maxStep);
      this.last = now;
      const damp = 0.5 ** (dt / PRESENT.halfLife);
      this.yaw += this.vyaw * dt;
      this.pitch = clamp(this.pitch + this.vpitch * dt, -PITCH_MAX, PITCH_MAX);
      if (Math.abs(this.pitch) === PITCH_MAX) this.vpitch = 0;
      this.vyaw *= damp;
      this.vpitch *= damp;
      if (Math.hypot(this.vyaw, this.vpitch) <= PRESENT.stopSpeed) this.phase = 'hold';
      return this.phase === 'coast';
    }
    if (this.phase === 'return') {
      if (this.started < 0) {
        this.started = now;
        this.from = { yaw: this.yaw, pitch: this.pitch, zoom: this.zoom };
      }
      const f = easeInOutCubic(clamp((now - this.started) / 1000 / PRESENT.returnSeconds, 0, 1));
      const faceOn = Math.round(this.from.yaw / TURN) * TURN;
      this.yaw = this.from.yaw + (faceOn - this.from.yaw) * f;
      this.pitch = this.from.pitch * (1 - f);
      if (this.resetZoom) this.zoom = this.from.zoom + (1 - this.from.zoom) * f;
      if (f >= 1) this.phase = 'hold';
      return this.phase === 'return';
    }
    return false;
  }
}
