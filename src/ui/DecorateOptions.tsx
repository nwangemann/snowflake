import { DECOR_STYLES, type DecorStyle } from '../core/decor.ts';
import { useStore } from '../state/store.ts';
import { KEYS, SURPRISE_MISS } from './constants.ts';
import { missFrames } from './missFrames.ts';
import { reducedMotion } from './reducedMotion.ts';
import { letterKey, tip } from './tips.ts';
import { DECORATE, PATTERNS, decorName } from './tools/constants.ts';
import type { Decorate } from './tools/decorate.ts';
import { tilePicture } from './tools/decorTile.ts';
import { swatchPath } from './tools/patternSwatch.ts';

/** One style as a tile: a small true picture of a plain flake's edge wearing it. */
function StyleTile({ style, decorate }: { style: DecorStyle; decorate: Decorate | null }) {
  const armed = useStore((s) => s.decorStyle === style);
  const { d, viewBox } = tilePicture(style);
  const { picture } = DECORATE.tile;
  return (
    <button
      type="button"
      className="stamp-icon decor-tile"
      aria-label={decorName(style)}
      aria-pressed={armed}
      {...tip(decorName(style))}
      onClick={(event) => {
        // A style with nothing to cut on this paper shakes its tile.
        if (decorate && !decorate.pick(style))
          event.currentTarget.animate(missFrames(reducedMotion()), {
            duration: SURPRISE_MISS.ms,
            easing: 'linear',
          });
      }}
    >
      <svg width={picture} height={picture} viewBox={viewBox} aria-hidden="true">
        <path d={d} fill="currentColor" />
      </svg>
    </button>
  );
}

/** The door to the patterns: a patch of one motif, laid by hand where a decoration is not wanted whole. */
function PatchTile() {
  const { label, motif } = DECORATE.patch;
  return (
    <button
      type="button"
      className="stamp-icon decor-tile"
      aria-label={label}
      {...tip(label, letterKey(KEYS.patterns))}
      onClick={() => useStore.getState().setTool('pattern')}
    >
      <svg
        viewBox="0 0 24 24"
        width={PATTERNS.swatch.size}
        height={PATTERNS.swatch.size}
        fill="currentColor"
        aria-hidden="true"
      >
        <path d={swatchPath(motif)} />
      </svg>
    </button>
  );
}

/**
 * The Decorate tool's options: every style as a tile, then the patterns. A press on a style shows
 * it on the whole sheet at once, to keep or to drop.
 */
export function DecorateOptions({ decorate }: { decorate: Decorate | null }) {
  return (
    <div className="decor-options" role="group" aria-label="Decorations">
      {DECOR_STYLES.map((style) => (
        <StyleTile key={style} style={style} decorate={decorate} />
      ))}
      <PatchTile />
    </div>
  );
}
