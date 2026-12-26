import type { Ref } from 'react';
import { tip } from './tips.ts';
import { DECORATE } from './tools/constants.ts';
import type { TilePicture } from './tools/decorTile.ts';

/**
 * One decoration, or a set of them, as a button: a small true picture of a plain flake's edge
 * wearing it. It is the same tile wherever a decoration is chosen. `label` is its name for
 * a screen reader where that says more than `name`, its tooltip; `shown` is the short name under it.
 */
export function DecorTile({
  picture,
  name,
  label = name,
  shown = name,
  pressed,
  dimmed = false,
  pick = false,
  onPress,
  ref,
}: {
  /** `tilePicture` or `setPicture`; none while it is being worked out. */
  picture: TilePicture | null;
  name: string;
  label?: string | undefined;
  shown?: string | undefined;
  /** Whether it is the one chosen; not said where a tile is only a suggestion. */
  pressed?: boolean | undefined;
  /** There is no room for it on this sheet: a press only says so. */
  dimmed?: boolean | undefined;
  /** One picked for this sheet, drawn in amber. */
  pick?: boolean | undefined;
  /** Given the button itself. */
  onPress: (tile: HTMLElement) => void;
  ref?: Ref<HTMLButtonElement> | undefined;
}) {
  const side = DECORATE.tile.picture;
  return (
    <button
      ref={ref}
      type="button"
      className={`stamp-icon decor-tile${pick ? ' decor-pick' : ''}`}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={dimmed || undefined}
      {...tip(name)}
      onClick={(event) => onPress(event.currentTarget)}
    >
      <svg width={side} height={side} viewBox={picture?.viewBox} aria-hidden="true">
        <path d={picture?.d} fill="currentColor" />
      </svg>
      <span className="decor-tile-name" aria-hidden="true">
        {shown}
      </span>
    </button>
  );
}
