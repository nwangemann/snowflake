// The open flake's pose while it is being looked at (S7.2): left alone it makes a slow idle
// turn about face-on (yaw and pitch on two long sine periods, faded in from rest); a drag turns
// it, a release lets it coast with exponential damping, and after a while untouched it eases
// back into the idle turn. Without the idle turn (reduced motion) it eases back to face-on and
// holds there. Pure arithmetic with no three.js: the stage reads `yaw`, `pitch` and `zoom`
// after each `step`.

import { PRESENT } from './layout.ts';
import { easeInOutCubic } from './reveal.ts';

const TURN = 2 * Math.PI;
const PITCH_MAX = (PRESENT.pitchMaxDeg * Math.PI) / 180;
const RAD_PER_PX = (PRESENT.degPerPx * Math.PI) / 180;
const IDLE_YAW = (PRESENT.idle.yawDeg * Math.PI) / 180;
const IDLE_PITCH = (PRESENT.idle.pitchDeg * Math.PI) / 180;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

type Phase = 'idle' | 'hold' | 'drag' | 'coast' | 'return';

export class PresentPose {
  yaw: number;
  pitch: number;
  zoom = 1;
  /** Whether the idle turn may run; the stage sets it before each step (false: reduced motion). */
  idleAllowed: boolean;

  private phase: Phase;
  private vyaw = 0;
  private vpitch = 0;
  /** Time of the last drag move, and the speed it implied, in milliseconds and radians per second. */
  private lastMove = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  /** The last step's time in milliseconds; −1 before the first step of a phase that keeps time. */
  private last = -1;
  private from = { yaw: 0, pitch: 0, zoom: 1 };
  private resetZoom = false;
  /** Seconds the return has run. */
  private returned = 0;
  /** Seconds the idle turn has run (it fades in from rest), and the face-on yaw it turns about. */
  private idleTime = 0;
  private idleCentre = 0;

  /** Starts at rest at (yaw, pitch); with `idle`, the idle turn begins from there at once. */
  constructor(yaw: number, pitch: number, idle: boolean) {
    this.yaw = yaw;
    this.pitch = pitch;
    this.idleAllowed = idle;
    this.idleCentre = Math.round(yaw / TURN) * TURN;
    this.phase = idle ? 'idle' : 'hold';
  }

  /** True while the pose changes by itself from frame to frame. */
  get moving(): boolean {
    return (
      this.phase === 'coast' ||
      this.phase === 'return' ||
      (this.phase === 'idle' && this.idleAllowed)
    );
  }

  /** True while the idle turn is all that moves the pose (the stage may draw it less often). */
  get idling(): boolean {
    return this.phase === 'idle' && this.idleAllowed;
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

  /**
   * Eases back into the idle turn about the nearest face-on yaw (to face-on itself when the
   * idle turn may not run), and with `zoom` to the fitted distance too.
   */
  easeHome(zoom: boolean): void {
    this.phase = 'return';
    this.resetZoom = zoom;
    this.from = { yaw: this.yaw, pitch: this.pitch, zoom: this.zoom };
    this.idleCentre = Math.round(this.yaw / TURN) * TURN;
    this.returned = 0;
    this.idleTime = 0;
    this.last = -1;
  }

  /** The idle turn's yaw and pitch offsets at `idleTime`, faded in from rest. */
  private idleYaw(): number {
    if (!this.idleAllowed) return 0;
    const fade = easeInOutCubic(clamp(this.idleTime / PRESENT.idle.fadeInSeconds, 0, 1));
    return fade * IDLE_YAW * Math.sin((TURN * this.idleTime) / PRESENT.idle.yawSeconds);
  }

  private idlePitch(): number {
    if (!this.idleAllowed) return 0;
    const fade = easeInOutCubic(clamp(this.idleTime / PRESENT.idle.fadeInSeconds, 0, 1));
    return fade * IDLE_PITCH * Math.sin((TURN * this.idleTime) / PRESENT.idle.pitchSeconds);
  }

  /**
   * Advances to time `now` (milliseconds); true while it needs another frame. A step is never
   * taken as longer than PRESENT.maxStep, so after a pause (a hidden page) it carries on from
   * where it was rather than jumping.
   */
  step(now: number): boolean {
    const dt = this.last < 0 ? 0 : Math.min((now - this.last) / 1000, PRESENT.maxStep);
    this.last = now;
    if (this.phase === 'coast') {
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
      this.returned += dt;
      this.idleTime += dt;
      const f = easeInOutCubic(clamp(this.returned / PRESENT.returnSeconds, 0, 1));
      // The target is the idle turn itself, already under way, so the hand-over is seamless.
      this.yaw = this.from.yaw + (this.idleCentre + this.idleYaw() - this.from.yaw) * f;
      this.pitch = this.from.pitch + (this.idlePitch() - this.from.pitch) * f;
      if (this.resetZoom) this.zoom = this.from.zoom + (1 - this.from.zoom) * f;
      if (f >= 1) this.phase = this.idleAllowed ? 'idle' : 'hold';
      return this.moving;
    }
    if (this.phase === 'idle') {
      if (!this.idleAllowed) {
        // The idle turn was stopped (reduced motion came on): ease back to face-on and hold.
        if (this.yaw !== this.idleCentre || this.pitch !== 0) this.easeHome(false);
        else this.phase = 'hold';
        return this.moving;
      }
      this.idleTime += dt;
      this.yaw = this.idleCentre + this.idleYaw();
      this.pitch = this.idlePitch();
      return true;
    }
    return false;
  }
}
