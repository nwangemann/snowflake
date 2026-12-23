// The picture of the pressed points tile, landing on the table. As the menu closes, a copy of the
// picture leaves the tile, folds up into its wedge on the way, turns and grows until it lies exactly
// where the new sheet does, and fades into it. It is only looked at: the sheet is there already, a
// press goes straight through, and under reduced motion there is no copy.

import type { Vec2 } from '../core/symmetry.ts';
import { DRAWING, placing, type Place } from '../core/drawing.ts';
import { motion } from '../design/tokens.ts';
import { OPEN_SPIN } from '../scene/layout.ts';
import { LANDING, POINTS_FADE_MS, POINTS_TILE } from './constants.ts';
import { FOLDED } from './fan.ts';
import { reducedMotion } from './reducedMotion.ts';

/** Where a paper lies on the screen. Paper counts up and the screen down, so it is also turned over. */
interface Lie {
  at: Vec2;
  turn: number;
  scale: number;
}

function lieOf(place: Place): Lie {
  const at = place([0, 0]);
  const arm = place([1, 0]);
  const x = arm[0] - at[0];
  const y = arm[1] - at[1];
  return { at, turn: Math.atan2(y, x), scale: Math.hypot(x, y) };
}

const transformOf = ({ at, turn, scale }: Lie): string =>
  `translate(${at[0]}px, ${at[1]}px) rotate(${turn}rad) scale(${scale}, ${-scale})`;

/** `turn` as the same direction within half a turn of `from`. */
const nearest = (turn: number, from: number): number =>
  turn - Math.round((turn - from) / (2 * Math.PI)) * 2 * Math.PI;

/**
 * The creases' width in paper units as the picture grows, so that they stay as thin on the screen.
 * (`non-scaling-stroke` would do it, but at this size a layer seen edge-on as it turns over then
 * stops the browser's drawing for seconds.)
 */
const creaseWidths = (from: number, to: number): number[] =>
  Array.from({ length: LANDING.creaseSteps + 1 }, (_, i) => {
    const scale = from + ((to - from) * i) / LANDING.creaseSteps;
    return POINTS_TILE.creasePx / scale;
  });

/**
 * Takes the picture in `host` as it looks now. The function returned lands it where the table holds
 * its paper (null when it holds none); call it once the new sheet is there.
 */
export function liftPicture(host: Element): (table: Place | null) => void {
  const picture = host.querySelector('.points-tile-sheet');
  const sheet = picture?.querySelector('g');
  const app = host.closest('.app');
  if (reducedMotion() || !picture || !sheet || !app) return () => {};
  const box = picture.getBoundingClientRect();
  const center: Vec2 = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  const from = lieOf(placing(OPEN_SPIN, box.width / (2 * DRAWING.half), center));
  // Each layer from where it is: the picture may be in the middle of folding. At rest its own
  // transform is taken as written, so every layer turns back the way it fanned out.
  const layers = [...sheet.querySelectorAll<SVGPathElement>('[data-layer]')].map((layer) =>
    layer.getAnimations().length > 0 ? getComputedStyle(layer).transform : layer.style.transform,
  );

  return (table) => {
    if (!table) return;
    const to = lieOf(table);
    to.turn = nearest(to.turn, from.turn);
    const flight = document.createElement('div');
    flight.className = 'landing';
    flight.setAttribute('aria-hidden', 'true');
    // A popover lies over the menu while that fades; without popovers it passes under it.
    flight.setAttribute('popover', 'manual');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const copy = sheet.cloneNode(true) as SVGGElement;
    svg.append(copy);
    flight.append(svg);
    app.append(flight);
    if ('showPopover' in flight) flight.showPopover();

    const timing = { duration: POINTS_FADE_MS, easing: LANDING.ease, fill: 'forwards' } as const;
    const folding = { duration: motion.foldMs, easing: 'ease-in-out', fill: 'forwards' } as const;
    copy.animate({ transform: [transformOf(from), transformOf(to)] }, timing);
    copy.animate({ strokeWidth: creaseWidths(from.scale, to.scale) }, timing);
    [...copy.children].forEach((layer, k, all) => {
      const fold = layer.animate({ transform: [layers[k]!, FOLDED] }, folding);
      // Folded, the layers lie exactly on each other: only the top one is still worth drawing.
      if (k < all.length - 1) fold.onfinish = () => layer.remove();
    });
    const fade = flight.animate(
      { opacity: [1, 1, 0], offset: [0, LANDING.fadeFrom, 1] },
      { duration: POINTS_FADE_MS },
    );
    fade.onfinish = () => flight.remove();
  };
}
