import type { Ref } from 'react';
import type { DecorStyle } from '../core/decor.ts';
import type { StampId } from '../core/stamps.ts';
import { tip } from './tips.ts';
import { DECORATE } from './tools/constants.ts';
import { tilePicture } from './tools/decorTile.ts';

/**
 * One decoration as a button: a small true picture of a plain flake's edge wearing it, a row of a
 * stamp with `stamp`. It is the same tile wherever a decoration is chosen. `label` is its name for
 * a screen reader where that says more than `name`, its tooltip.
 */
export function DecorTile({
  style,
  stamp,
  name,
  label = name,
  pressed,
  pick = false,
  onPress,
  ref,
}: {
  style: DecorStyle;
  stamp?: StampId | undefined;
  name: string;
  label?: string | undefined;
  /** Whether it is the one chosen; not said where a tile is only a suggestion. */
  pressed?: boolean | undefined;
  /** One picked for this sheet, drawn in amber. */
  pick?: boolean | undefined;
  /** Given the button itself. */
  onPress: (tile: HTMLElement) => void;
  ref?: Ref<HTMLButtonElement> | undefined;
}) {
  const { d, viewBox } = tilePicture(style, stamp);
  const { picture } = DECORATE.tile;
  return (
    <button
      ref={ref}
      type="button"
      className={`stamp-icon decor-tile${pick ? ' decor-pick' : ''}`}
      aria-label={label}
      aria-pressed={pressed}
      {...tip(name)}
      onClick={(event) => onPress(event.currentTarget)}
    >
      <svg width={picture} height={picture} viewBox={viewBox} aria-hidden="true">
        <path d={d} fill="currentColor" />
      </svg>
    </button>
  );
}
