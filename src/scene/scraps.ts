// The pieces a cut drops: each fallen region becomes a small paper mesh (faces only) that
// starts in place on top of the stack, drifts away from the wedge's centre, falls down the
// screen, spins and fades. `fadeIn` plays the same pieces the other way for an undo: they
// appear in place over a short fade. Pieces step on the stage's render loop; nothing is
// allocated while they move. One hidden piece stays in the group from the start, so the stage
// can build the pieces' shader before the first cut instead of stalling on it.

import {
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three';
import { regionArea, toRegion, type Region } from '../core/paper.ts';
import type { FoldPlan, Vec2 } from '../core/symmetry.ts';
import { colors } from '../design/tokens.ts';
import { PAPER_MATERIAL, SCRAPS, THICKNESS } from './layout.ts';
import { faceGeometry } from './paperMesh.ts';

type Kind = 'fall' | 'fade' | 'return';

interface Scrap {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  kind: Kind;
  /** Frame time of the first step, in milliseconds; negative until then. */
  start: number;
  /** Seconds from the first step to the last. */
  life: number;
  /** World position at the start. */
  x: number;
  y: number;
  /** Velocity, world units per second. */
  vx: number;
  vy: number;
  /** In-plane spin axis (unit) and rate. */
  axis: Vector3;
  rate: number;
  /** The mesh's turn about z that matches the paper group's, before any spin. */
  base: Quaternion;
}

const LIFE: Readonly<Record<Kind, number>> = {
  fall: SCRAPS.duration,
  fade: SCRAPS.reducedFade,
  return: SCRAPS.returnFade,
};

const spinTurn = new Quaternion();
const between = (range: readonly [number, number] | readonly number[]): number =>
  range[0]! + Math.random() * (range[1]! - range[0]!);

/** A piece's own material: each fades by itself. */
function scrapMaterial(opacity: number): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: new Color(colors.paper),
    roughness: PAPER_MATERIAL.roughness,
    metalness: PAPER_MATERIAL.metalness,
    side: DoubleSide,
    transparent: true,
    opacity,
  });
}

/** A speck of paper for the hidden piece: it is never drawn, only compiled. */
const SPECK: Vec2[] = [
  [0, 0],
  [SCRAPS.speck, 0],
  [0, SCRAPS.speck],
];

export class Scraps {
  readonly group = new Group();
  /** Never drawn: it keeps the pieces' shader built and in use (see the header). */
  private readonly warm = new Mesh(faceGeometry(toRegion([SPECK])), scrapMaterial(1));
  private scraps: Scrap[] = [];
  private resolveReturn: (() => void) | null = null;

  constructor() {
    this.warm.visible = false;
    this.group.add(this.warm);
  }

  /**
   * Starts the pieces (paper coordinates of wedge 0) falling. `angle` is the paper group's
   * turn about z, `lift` the height of the top layer in the stack. `quick`: gone in
   * `SCRAPS.quick` seconds, for a step of a held Redo.
   */
  drop(
    pieces: Region[],
    plan: FoldPlan,
    angle: number,
    lift: number,
    reduced: boolean,
    quick = false,
  ): void {
    this.add(pieces, plan, angle, lift, reduced ? 'fade' : 'fall', quick);
  }

  /**
   * Fades the pieces in over `returnFade` seconds (`quick`: `SCRAPS.quick`), in place, after clearing anything still
   * falling. Resolves when they are fully in, or when `clear` ends it early.
   */
  fadeIn(
    pieces: Region[],
    plan: FoldPlan,
    angle: number,
    lift: number,
    quick = false,
  ): Promise<void> {
    this.clear();
    this.add(pieces, plan, angle, lift, 'return', quick);
    if (this.scraps.length === 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.resolveReturn = resolve;
    });
  }

  private add(
    pieces: Region[],
    plan: FoldPlan,
    angle: number,
    lift: number,
    kind: Kind,
    quick: boolean,
  ): void {
    const largest = pieces
      .map((region) => ({ region, area: regionArea(region) }))
      .toSorted((a, b) => b.area - a.area)
      .slice(0, SCRAPS.max);
    const centre = wedgeCentre(plan);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const base = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle);
    const toWorld = (p: Vec2): Vec2 => [p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos];
    const origin = toWorld(centre);
    for (const { region } of largest) {
      const geometry = faceGeometry(region);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const cx = (box.min.x + box.max.x) / 2;
      const cy = (box.min.y + box.max.y) / 2;
      geometry.translate(-cx, -cy, 0);
      const mesh = new Mesh(geometry, scrapMaterial(kind === 'return' ? 0 : 1));
      const [x, y] = toWorld([cx, cy]);
      mesh.position.set(x, y, lift + SCRAPS.lift * THICKNESS);
      mesh.quaternion.copy(base);
      this.group.add(mesh);
      const away = Math.atan2(y - origin[1], x - origin[0]);
      const speed = between(SCRAPS.speed);
      const turn = Math.random() * Math.PI * 2;
      this.scraps.push({
        mesh,
        kind,
        start: -1,
        life: quick ? SCRAPS.quick : LIFE[kind],
        x,
        y,
        vx: Math.cos(away) * speed,
        vy: Math.sin(away) * speed,
        axis: new Vector3(Math.cos(turn), Math.sin(turn), 0),
        rate: (Math.random() * 2 - 1) * SCRAPS.spin,
        base,
      });
    }
  }

  /**
   * Advances every piece to frame time `now` (ms). Falling pieces that have finished are
   * removed; returning ones stay, fully in, until the paper takes their place (`clear`).
   * Returns true while another frame is needed.
   */
  step(now: number): boolean {
    let kept = 0;
    let moving = false;
    let returned = false;
    for (const scrap of this.scraps) {
      if (scrap.start < 0) scrap.start = now;
      const done = this.pose(scrap, (now - scrap.start) / 1000);
      if (done && scrap.kind === 'return') {
        returned = true;
        this.scraps[kept++] = scrap;
      } else if (done) {
        this.remove(scrap);
      } else {
        moving = true;
        this.scraps[kept++] = scrap;
      }
    }
    this.scraps.length = kept;
    if (returned && !moving) {
      const resolve = this.resolveReturn;
      this.resolveReturn = null;
      resolve?.();
    }
    return moving;
  }

  /** Poses a piece at t seconds; true when it has finished. */
  private pose(scrap: Scrap, t: number): boolean {
    const { mesh, kind, life } = scrap;
    if (kind === 'return') {
      mesh.material.opacity = Math.min(1, t / life);
      return t >= life;
    }
    if (kind === 'fade') {
      mesh.material.opacity = Math.max(0, 1 - t / life);
      return t >= life;
    }
    mesh.position.x = scrap.x + scrap.vx * t;
    mesh.position.y = scrap.y + scrap.vy * t - 0.5 * SCRAPS.gravity * t * t;
    spinTurn.setFromAxisAngle(scrap.axis, scrap.rate * t);
    mesh.quaternion.multiplyQuaternions(spinTurn, scrap.base);
    const tail = Math.min(SCRAPS.fadeTail, life);
    mesh.material.opacity = Math.min(1, Math.max(0, (life - t) / tail));
    return t >= life;
  }

  /** Removes every piece at once, ending a return fade early. */
  clear(): void {
    for (const scrap of this.scraps) this.remove(scrap);
    this.scraps = [];
    const done = this.resolveReturn;
    this.resolveReturn = null;
    done?.();
  }

  /** Removes the pieces fading back in (the paper takes their place); falling ones go on. */
  clearReturning(): void {
    let kept = 0;
    for (const scrap of this.scraps) {
      if (scrap.kind === 'return') this.remove(scrap);
      else this.scraps[kept++] = scrap;
    }
    this.scraps.length = kept;
    const done = this.resolveReturn;
    this.resolveReturn = null;
    done?.();
  }

  dispose(): void {
    this.clear();
    this.warm.geometry.dispose();
    this.warm.material.dispose();
  }

  private remove(scrap: Scrap): void {
    this.group.remove(scrap.mesh);
    scrap.mesh.geometry.dispose();
    scrap.mesh.material.dispose();
  }
}

/** The wedge's centroid by its vertex mean, in paper coordinates. */
function wedgeCentre(plan: FoldPlan): Vec2 {
  let x = 0;
  let y = 0;
  for (const p of plan.wedge) {
    x += p[0];
    y += p[1];
  }
  const n = Math.max(1, plan.wedge.length);
  return [x / n, y / n];
}
