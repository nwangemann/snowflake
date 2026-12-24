// The no-cut answer on a button: what a press that could do nothing looks like.

import { SURPRISE_MISS } from './constants.ts';
import { reducedMotion } from './reducedMotion.ts';

/** A sideways shake, or one dip of the button's opacity for reduced motion. */
export function missFrames(reduced: boolean): Keyframe[] {
  const { distance, times, dip } = SURPRISE_MISS;
  if (reduced) return [{ opacity: 1 }, { opacity: dip }, { opacity: 1 }];
  const steps = times * 2;
  const frames: Keyframe[] = [{ transform: 'translateX(0)', offset: 0 }];
  for (let i = 1; i <= steps; i++) {
    frames.push({
      transform: `translateX(${(i % 2 === 1 ? 1 : -1) * distance}px)`,
      offset: i / (steps + 1),
    });
  }
  frames.push({ transform: 'translateX(0)', offset: 1 });
  return frames;
}

/** A button whose press could do nothing says so. */
export const shakeNo = (button: HTMLElement): void => {
  button.animate(missFrames(reducedMotion()), { duration: SURPRISE_MISS.ms, easing: 'linear' });
};
