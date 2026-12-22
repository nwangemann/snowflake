import { useMemo } from 'react';
import { DRAWING, placing, regionPath } from '../core/drawing.ts';
import { currentPaper, newHistory } from '../core/history.ts';
import { unfold } from '../core/paper.ts';
import type { StartingShape } from '../core/shapes.ts';
import type { SymmetryOrder } from '../core/symmetry.ts';
import { OPEN_SPIN } from '../scene/layout.ts';
import { SHAPE_THUMB } from './constants.ts';

/**
 * A small picture of the sheet a starting shape unfolds to at fold order `n`, as the open flake
 * rests: the real sheet, made and unfolded by the same code that cuts.
 */
export function ShapeThumb({ n, shape }: { n: SymmetryOrder; shape: StartingShape }) {
  const path = useMemo(() => {
    const sheet = newHistory(n, shape);
    return regionPath(
      unfold(sheet.plan, currentPaper(sheet)),
      placing(OPEN_SPIN),
      SHAPE_THUMB.decimals,
    );
  }, [n, shape]);
  const { half } = DRAWING;
  return (
    <svg
      className="shape-thumb"
      width={SHAPE_THUMB.size}
      height={SHAPE_THUMB.size}
      viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`}
      aria-hidden="true"
    >
      <path d={path} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
