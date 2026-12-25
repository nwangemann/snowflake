// What the pattern tool draws on the SVG overlay: the holes the pattern would make (the night
// ground showing through) and each patch's dashed amber outline. It keeps paper coordinates and
// maps to the screen on each redraw, so a pan or zoom leaves it in place. Plain DOM calls.

import { toRings, type Region } from '../../core/paper.ts';
import type { Patch } from '../../core/patterns.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen } from '../../scene/view.ts';
import { PATTERNS } from './constants.ts';
import type { OverlayPort } from './tool.ts';

const NS = 'http://www.w3.org/2000/svg';

const num = (v: number): string => (Math.round(v * 100) / 100).toString();

/** A patch's outline as a closed polygon in paper units. */
export function patchOutline(patch: Patch): Vec2[] {
  const { x, y, size } = patch;
  if (patch.shape === 'square') {
    return [
      [x - size, y - size],
      [x + size, y - size],
      [x + size, y + size],
      [x - size, y + size],
    ];
  }
  const n = PATTERNS.circleSegments;
  return Array.from({ length: n }, (_, i): Vec2 => {
    const a = (i / n) * Math.PI * 2;
    return [x + size * Math.cos(a), y + size * Math.sin(a)];
  });
}

export class PatternOverlay {
  private readonly root: SVGGElement;
  private readonly holes: SVGPathElement;
  private readonly outlines: SVGPathElement;
  private patches: readonly Patch[] = [];
  private region: Region = [];
  private shaking: Animation | null = null;
  private readonly port: OverlayPort;

  /** Draws in `svg` before `mark`, so that what is drawn later than it stays over this. */
  constructor(svg: SVGSVGElement, port: OverlayPort, mark: Node) {
    this.port = port;
    this.root = document.createElementNS(NS, 'g');
    this.root.setAttribute('class', 'pattern');
    this.root.setAttribute('pointer-events', 'none');
    this.holes = document.createElementNS(NS, 'path');
    this.holes.setAttribute('fill', colors.night);
    this.holes.setAttribute('fill-opacity', String(PATTERNS.hole.opacity));
    this.holes.setAttribute('fill-rule', 'evenodd');
    this.outlines = document.createElementNS(NS, 'path');
    this.outlines.setAttribute('fill', 'none');
    this.outlines.setAttribute('stroke', colors.amber);
    this.outlines.setAttribute('stroke-width', String(PATTERNS.outline.width));
    this.outlines.setAttribute('stroke-dasharray', PATTERNS.outline.dash);
    this.outlines.setAttribute('stroke-linejoin', 'round');
    this.root.append(this.holes, this.outlines);
    svg.insertBefore(this.root, mark);
  }

  /** Shows the patches and the holes they make (paper coordinates). */
  set(patches: readonly Patch[], region: Region): void {
    this.patches = patches;
    this.region = region;
    this.redraw();
  }

  /** Redraws the patches from the last holes (a patch edit before the new holes are in). */
  setPatches(patches: readonly Patch[]): void {
    this.patches = patches;
    this.redraw();
  }

  redraw(): void {
    const frame = this.port.getFrame();
    const view = this.port.getView();
    if (!frame || !view || this.patches.length === 0) {
      this.holes.removeAttribute('d');
      this.outlines.removeAttribute('d');
      return;
    }
    const line = (pts: readonly Vec2[]): string => {
      const s = pts.map((p) => paperToScreen(frame, view, p));
      return `M${s.map(([x, y]) => `${num(x)} ${num(y)}`).join('L')}Z`;
    };
    this.holes.setAttribute('d', toRings(this.region).map(line).join(''));
    this.outlines.setAttribute('d', this.patches.map((p) => line(patchOutline(p))).join(''));
  }

  /** The patches shake sideways. */
  shake(reducedMotion: boolean): void {
    const { distance, times, ms } = PATTERNS.shake;
    this.shaking?.cancel();
    if (reducedMotion) return;
    const steps = times * 2;
    const frames: Keyframe[] = [{ transform: 'translateX(0)', offset: 0 }];
    for (let i = 1; i <= steps; i++) {
      frames.push({
        transform: `translateX(${(i % 2 === 1 ? 1 : -1) * distance}px)`,
        offset: i / (steps + 1),
      });
    }
    frames.push({ transform: 'translateX(0)', offset: 1 });
    this.shaking = this.root.animate(frames, { duration: ms, easing: 'linear' });
  }

  destroy(): void {
    this.shaking?.cancel();
    this.root.remove();
  }
}
