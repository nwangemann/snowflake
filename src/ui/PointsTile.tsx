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
 * creases showing, over the number. It is the same tile wherever a number of points is chosen, so
 * the same picture means the same thing in each place.
 *
 * The picture is `size` pixels a side; without one the style sheet sizes it by the screen
 * (`TILE_VARS`), and the drawing scales to whichever it is. At `POINTS_TILE.bare` pixels or under
 * the tile is the picture and the number alone, with none of the words.
 *
 * `now` marks the order in use where the tiles start something (`aria-current`). Where they are a
 * choice among shown things, `pressed` says which is on show (`aria-pressed`, and then `now` is not
 * said). `disabled` dims an order that cannot be offered: the tile stays focusable and is still
 * pressed, so its owner can say why.
 *
 * The picture folds up and fans out again under the mouse and on keyboard focus (`playFan`), and
 * under reduced motion the folded wedge sits in the corner instead; `fan={false}` leaves both out,
 * for a place where something else is already moving. `action` says what a press does and ends
 * the button's name.
 */
export function PointsTile({
  n,
  shape,
  now = false,
  pressed,
  disabled = false,
  fan = true,
  action,
  size,
  onPress,
  ref,
}: {
  n: SymmetryOrder;
  shape: StartingShape;
  now?: boolean | undefined;
  /** Whether this order is the one on show, where the tiles are a choice. */
  pressed?: boolean | undefined;
  /** An order that cannot be offered. */
  disabled?: boolean | undefined;
  /** Whether the picture folds and fans under the mouse and on focus. */
  fan?: boolean | undefined;
  /** What a press does, to end the button's name; without it the name is the number of points. */
  action?: string | undefined;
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
  const bare = size !== undefined && size <= POINTS_TILE.bare;
  const name = [`${n} points`, !bare && classic && 'classic', action].filter(Boolean).join(', ');
  return (
    <button
      ref={ref}
      type="button"
      className="control points-tile"
      style={sized}
      data-bare={bare ? '' : undefined}
      aria-label={name}
      aria-current={(pressed === undefined && now) || undefined}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      onPointerEnter={(event) =>
        fan && event.pointerType === 'mouse' && playFan(event.currentTarget)
      }
      onFocus={(event) =>
        fan && event.currentTarget.matches(':focus-visible') && playFan(event.currentTarget)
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
      {fan && (
        <svg
          className="points-tile-wedge"
          width={corner.width}
          height={corner.height}
          viewBox={corner.viewBox}
          aria-hidden="true"
        >
          <path d={wedge} transform={AT_REST} fill="currentColor" />
        </svg>
      )}
      {now && pressed === undefined && !bare && <span className="points-tile-now">now</span>}
      <span className="points-tile-number">{n}</span>
      {!bare && <span className="points-tile-unit">points</span>}
      {!bare && classic && <span className="points-tile-note">classic</span>}
    </button>
  );
}
