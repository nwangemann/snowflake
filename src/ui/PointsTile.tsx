import { useMemo, type CSSProperties, type Ref } from 'react';
import { DRAWING, placing, regionPath } from '../core/drawing.ts';
import { currentPaper, newHistory } from '../core/history.ts';
import type { StartingShape } from '../core/shapes.ts';
import type { SymmetryOrder } from '../core/symmetry.ts';
import { colors } from '../design/tokens.ts';
import { OPEN_SPIN } from '../scene/layout.ts';
import { CLASSIC_ORDER, POINTS_TILE } from './constants.ts';
import { openPlace, playFan } from './fan.ts';

/** Paper units as the open flake rests, one arm straight up. */
const AT_REST = (() => {
  const place = placing(OPEN_SPIN);
  return `matrix(${[...place([1, 0]), ...place([0, 1])].join(' ')} 0 0)`;
})();

/**
 * One number of points as a button: the uncut sheet of that order and shape, unfolded, with its
 * creases showing, over the number. The picture folds up and fans out again under the mouse and on
 * keyboard focus (`playFan`); under reduced motion the folded wedge sits in the corner instead.
 * `now` marks the order in use, and `action` says what a press does, for the button's name. The
 * picture is `size` pixels a side; without one the style sheet sizes it by the screen
 * (`TILE_VARS`), and the drawing scales to whichever it is.
 */
export function PointsTile({
  n,
  shape,
  now,
  action,
  size,
  onPress,
  ref,
}: {
  n: SymmetryOrder;
  shape: StartingShape;
  now: boolean;
  action: string;
  /** The side of the picture in pixels, where the screen's size is not to decide it. */
  size?: number | undefined;
  /** Given the button itself. */
  onPress: (tile: HTMLElement) => void;
  ref?: Ref<HTMLButtonElement> | undefined;
}) {
  const { layers, wedge } = useMemo(() => {
    const sheet = newHistory(n, shape);
    return {
      layers: Array.from({ length: sheet.plan.layers }, (_, k) => openPlace(sheet.plan, k)),
      wedge: regionPath(currentPaper(sheet), (p) => p, POINTS_TILE.decimals),
    };
  }, [n, shape]);
  const classic = n === CLASSIC_ORDER;
  const { half } = DRAWING;
  const { corner } = POINTS_TILE;
  const side = size ?? POINTS_TILE.picture;
  const sized = size === undefined ? undefined : ({ '--tile-size': `${size}px` } as CSSProperties);
  return (
    <button
      ref={ref}
      type="button"
      className="control points-tile"
      style={sized}
      aria-label={`${n} points${classic ? ', classic' : ''}, ${action}`}
      aria-current={now || undefined}
      onPointerEnter={(event) => event.pointerType === 'mouse' && playFan(event.currentTarget)}
      onFocus={(event) =>
        event.currentTarget.matches(':focus-visible') && playFan(event.currentTarget)
      }
      onClick={(event) => onPress(event.currentTarget)}
    >
      <svg
        className="points-tile-sheet"
        width={side}
        height={side}
        viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`}
        aria-hidden="true"
      >
        <g
          transform={AT_REST}
          fill="currentColor"
          stroke={colors.crease}
          strokeWidth={POINTS_TILE.creasePx}
          strokeLinejoin="round"
        >
          {layers.map((transform) => (
            <path key={transform} d={wedge} data-layer="" style={{ transform }} />
          ))}
        </g>
      </svg>
      <svg
        className="points-tile-wedge"
        width={corner.width}
        height={corner.height}
        viewBox={corner.viewBox}
        aria-hidden="true"
      >
        <path d={wedge} transform={AT_REST} fill="currentColor" />
      </svg>
      {now && <span className="points-tile-now">now</span>}
      <span className="points-tile-number">{n}</span>
      <span className="points-tile-unit">points</span>
      {classic && <span className="points-tile-note">classic</span>}
    </button>
  );
}
