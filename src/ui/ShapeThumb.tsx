import { useMemo } from 'react';
import { DRAWING, placing, regionPath } from '../core/drawing.ts';
import { currentPaper, newHistory } from '../core/history.ts';
import { unfold } from '../core/paper.ts';
import type { StartingShape } from '../core/shapes.ts';
import { OPEN_SPIN } from '../scene/layout.ts';
import { CLASSIC_ORDER, SHAPE_THUMB } from './constants.ts';

/**
 * The tiny outline of a starting shape, for its half of a switch: the sheet it unfolds to at the
 * classic order, made and unfolded by the same code that cuts, one arm straight up.
 */
export function ShapeThumb({ shape }: { shape: StartingShape }) {
  const path = useMemo(() => {
    const sheet = newHistory(CLASSIC_ORDER, shape);
    return regionPath(
      unfold(sheet.plan, currentPaper(sheet)),
      placing(OPEN_SPIN),
      SHAPE_THUMB.decimals,
    );
  }, [shape]);
  const { size, stroke } = SHAPE_THUMB;
  const { half } = DRAWING;
  return (
    <svg
      className="shape-thumb"
      width={size}
      height={size}
      viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`}
      aria-hidden="true"
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={(stroke * 2 * half) / size}
        strokeLinejoin="round"
      />
    </svg>
  );
}
