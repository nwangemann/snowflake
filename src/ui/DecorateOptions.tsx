import { useEffect, useRef } from 'react';
import type { DecorStyle } from '../core/decor.ts';
import { useStore } from '../state/store.ts';
import { KEYS, SURPRISE_MISS } from './constants.ts';
import { missFrames } from './missFrames.ts';
import { reducedMotion } from './reducedMotion.ts';
import { Segmented } from './Segmented.tsx';
import { letterKey, tip } from './tips.ts';
import { DECOR_SHELVES, DECORATE, PATTERNS, decorName } from './tools/constants.ts';
import type { Decorate } from './tools/decorate.ts';
import { rowStamp, shelfStyles, tilePicture } from './tools/decorTile.ts';
import { swatchPath } from './tools/patternSwatch.ts';

/** One style as a tile: a small true picture of a plain flake's edge wearing it. */
function StyleTile({ style, decorate }: { style: DecorStyle; decorate: Decorate | null }) {
  const armed = useStore((s) => s.decorStyle === style);
  const stamp = useStore((s) => rowStamp(s.stampId));
  const ref = useRef<HTMLButtonElement>(null);
  const { d, viewBox } = tilePicture(style, stamp);
  const { picture } = DECORATE.tile;
  // The armed tile is kept in sight as the keys or a swipe move through the styles.
  useEffect(() => {
    if (armed) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [armed]);
  return (
    <button
      ref={ref}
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
 * The Decorate tool's options: the three shelves as a switch, then the tiles of the shelf that
 * shows, the patterns' tile last among the fills. A press on a style shows it on the whole sheet
 * at once, to keep or to drop. On a touch screen, while a style is pending, a swipe along the
 * tiles moves through the styles instead of scrolling them, the sheet following.
 */
export function DecorateOptions({ decorate }: { decorate: Decorate | null }) {
  const shelf = useStore((s) => s.decorShelf);
  const setShelf = useStore((s) => s.setDecorShelf);
  const pending = useStore((s) => s.decorPending);
  const swipe = useRef<{ id: number; x: number; moved: boolean } | null>(null);
  const label = DECOR_SHELVES.find((s) => s.id === shelf)?.label ?? '';
  return (
    <div className="decor-options">
      <Segmented label="Shelves" options={DECOR_SHELVES} value={shelf} choose={setShelf} />
      <div
        className="decor-tiles"
        role="group"
        aria-label={label}
        data-pending={pending}
        onPointerDown={(e) => {
          swipe.current =
            pending && e.pointerType !== 'mouse'
              ? { id: e.pointerId, x: e.clientX, moved: false }
              : null;
        }}
        onPointerMove={(e) => {
          const s = swipe.current;
          if (!s || s.id !== e.pointerId) return;
          const dx = e.clientX - s.x;
          const { stepPx } = DECORATE.swipe;
          if (Math.abs(dx) < stepPx) return;
          // The styles follow the finger as a scrolled row would: a swipe to the left moves on.
          s.x += Math.sign(dx) * stepPx;
          s.moved = true;
          decorate?.step(dx < 0 ? 1 : -1);
        }}
        onClickCapture={(e) => {
          // The press that ends a swipe is not a press on the tile under it.
          if (swipe.current?.moved) {
            e.stopPropagation();
            e.preventDefault();
          }
          swipe.current = null;
        }}
      >
        {shelfStyles(shelf).map((style) => (
          <StyleTile key={style} style={style} decorate={decorate} />
        ))}
        {shelf === DECORATE.patch.shelf && <PatchTile />}
      </div>
    </div>
  );
}
