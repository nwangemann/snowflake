// What the Decorate tool draws on the SVG overlay: the holes a pending decoration would make,
// as the night ground showing through the paper, and the dashed outline of each patch the brush
// left. It keeps paper coordinates and maps to the
// screen on each redraw, so a pan or zoom leaves it in place. Plain DOM calls.

import { toRings, type Region } from '../../core/paper.ts';
import type { Patch } from '../../core/patterns.ts';
import type { Vec2 } from '../../core/symmetry.ts';
import { colors } from '../../design/tokens.ts';
import { paperToScreen } from '../../scene/view.ts';
import { DECORATE } from './constants.ts';
import { patchOutline } from './patternOverlay.ts';
import type { OverlayPort } from './tool.ts';

const NS = 'http://www.w3.org/2000/svg';

const num = (v: number): string => (Math.round(v * 100) / 100).toString();

export class DecorOverlay {
  private readonly root: SVGGElement;
  private readonly holes: SVGPathElement;
  private readonly outlines: SVGPathElement;
  private region: Region = [];
  private patches: readonly Patch[] = [];
  private shaking: Animation | null = null;
  private readonly port: OverlayPort;

  /** Draws in `svg` before `mark`, so that what is drawn later than it stays over this. */
  constructor(svg: SVGSVGElement, port: OverlayPort, mark: Node) {
    this.port = port;
    this.root = document.createElementNS(NS, 'g');
    this.root.setAttribute('class', 'decor');
    this.root.setAttribute('pointer-events', 'none');
    this.holes = document.createElementNS(NS, 'path');
    this.holes.setAttribute('fill', colors.night);
    this.holes.setAttribute('fill-opacity', String(DECORATE.hole.opacity));
    this.holes.setAttribute('fill-rule', 'evenodd');
    const { width, dash } = DECORATE.brush.outline;
    this.outlines = document.createElementNS(NS, 'path');
    this.outlines.setAttribute('fill', 'none');
    this.outlines.setAttribute('stroke', colors.amber);
    this.outlines.setAttribute('stroke-width', String(width));
    this.outlines.setAttribute('stroke-dasharray', dash);
    this.outlines.setAttribute('stroke-linejoin', 'round');
    this.root.append(this.holes, this.outlines);
    svg.insertBefore(this.root, mark);
  }

  /** Shows these holes (paper coordinates); none clears the drawing. */
  set(region: Region): void {
    this.region = region;
    this.stale(false);
    this.redraw();
  }

  /** Shows the patches a decoration is kept to (paper coordinates); none for the whole sheet. */
  setPatches(patches: readonly Patch[]): void {
    this.patches = patches;
    this.redraw();
  }

  /** Dims the holes: they are those of a moment ago, and new ones are on their way. */
  stale(on: boolean): void {
    const { opacity, stale } = DECORATE.hole;
    this.holes.setAttribute('fill-opacity', String(on ? opacity * stale : opacity));
  }

  redraw(): void {
    const frame = this.port.getFrame();
    const view = this.port.getView();
    if (!frame || !view || (this.region.length === 0 && this.patches.length === 0)) {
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

  /** The holes shake sideways. */
  shake(reducedMotion: boolean): void {
    const { distance, times, ms } = DECORATE.shake;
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
