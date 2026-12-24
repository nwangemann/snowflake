import { useEffect, useRef, useState, type RefObject } from 'react';
import type { DecorStyle } from '../core/decor.ts';
import { useStore } from '../state/store.ts';
import { SURPRISE_MISS } from './constants.ts';
import { missFrames } from './missFrames.ts';
import { reducedMotion } from './reducedMotion.ts';
import { Segmented } from './Segmented.tsx';
import { tip } from './tips.ts';
import { DECOR_SHELVES, DECORATE, PATTERNS, decorName } from './tools/constants.ts';
import type { Decorate } from './tools/decorate.ts';
import {
  loadPalette,
  suggestionName,
  type PaletteOf,
  type Suggestion,
} from './tools/decorSuggest.ts';
import { rowStamp, shelfStyles, tilePicture } from './tools/decorTile.ts';
import { swatchPath } from './tools/patternSwatch.ts';

/** A tile whose style has nothing to cut on this paper shakes. */
const shakeTile = (tile: HTMLElement): void => {
  tile.animate(missFrames(reducedMotion()), { duration: SURPRISE_MISS.ms, easing: 'linear' });
};

/** One style as a tile: a small true picture of a plain flake's edge wearing it. */
function StyleTile({
  style,
  decorate,
  stillRef,
}: {
  style: DecorStyle;
  decorate: Decorate | null;
  /** True while a style armed from "For this one" should leave the row where it is. */
  stillRef: RefObject<boolean>;
}) {
  const armed = useStore((s) => s.decorStyle === style);
  const stamp = useStore((s) => rowStamp(s.stampId));
  const ref = useRef<HTMLButtonElement>(null);
  const { d, viewBox } = tilePicture(style, stamp);
  const { picture } = DECORATE.tile;
  // The armed tile is kept in sight as the keys or a swipe move through the styles.
  useEffect(() => {
    if (armed && !stillRef.current)
      ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [armed, stillRef]);
  return (
    <button
      ref={ref}
      type="button"
      className="stamp-icon decor-tile"
      aria-label={decorName(style)}
      aria-pressed={armed}
      {...tip(decorName(style))}
      onClick={(event) => {
        if (decorate && !decorate.pick(style)) shakeTile(event.currentTarget);
      }}
    >
      <svg width={picture} height={picture} viewBox={viewBox} aria-hidden="true">
        <path d={d} fill="currentColor" />
      </svg>
    </button>
  );
}

/** One decoration picked for this sheet: a press shows it on the sheet at once. */
function SuggestionTile({
  pick,
  decorate,
  stillRef,
}: {
  pick: Suggestion;
  decorate: Decorate | null;
  stillRef: RefObject<boolean>;
}) {
  const { d, viewBox } = tilePicture(pick.style, pick.stamp);
  const { picture } = DECORATE.tile;
  const name = suggestionName(pick);
  return (
    <button
      type="button"
      className="stamp-icon decor-tile decor-pick"
      aria-label={`${DECORATE.suggest.label}: ${name}`}
      {...tip(name)}
      onClick={(event) => {
        // The tile just pressed stays under the finger: the row does not move to the style's own.
        stillRef.current = true;
        setTimeout(() => {
          stillRef.current = false;
        });
        if (decorate && !decorate.pick(pick.style, pick)) shakeTile(event.currentTarget);
      }}
    >
      <svg width={picture} height={picture} viewBox={viewBox} aria-hidden="true">
        <path d={d} fill="currentColor" />
      </svg>
    </button>
  );
}

/**
 * "For this one": the decorations picked for the sheet as it is, leading the tiles. They are
 * picked again whenever the paper changes, and once more when the sheet's palette has arrived.
 */
function Suggestions({
  decorate,
  stillRef,
}: {
  decorate: Decorate | null;
  stillRef: RefObject<boolean>;
}) {
  const history = useStore((s) => s.history);
  const tray = useStore((s) => s.stampId);
  const [paletteOf, setPaletteOf] = useState<PaletteOf | null>(null);
  const [picks, setPicks] = useState<readonly Suggestion[]>([]);
  useEffect(() => loadPalette((late) => setPaletteOf(() => late)), []);
  useEffect(
    () => decorate?.suggest(setPicks, history, tray, paletteOf),
    [decorate, history, tray, paletteOf],
  );
  if (picks.length === 0) return null;
  return (
    <div className="decor-picks" role="group" aria-label={DECORATE.suggest.label}>
      {picks.map((pick) => (
        <SuggestionTile
          key={`${pick.style} ${pick.where}`}
          pick={pick}
          decorate={decorate}
          stillRef={stillRef}
        />
      ))}
    </div>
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
      {...tip(label)}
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
 * The Decorate tool's options: the three shelves as a switch, then the decorations picked for
 * this sheet and the tiles of the shelf that shows, the patterns' tile last among the fills. A press on a style shows it on the whole sheet
 * at once, to keep or to drop. On a touch screen, while a style is pending, a swipe along the
 * tiles moves through the styles instead of scrolling them, the sheet following.
 */
export function DecorateOptions({ decorate }: { decorate: Decorate | null }) {
  const shelf = useStore((s) => s.decorShelf);
  const setShelf = useStore((s) => s.setDecorShelf);
  const pending = useStore((s) => s.decorPending);
  const swipe = useRef<{ id: number; x: number; moved: boolean } | null>(null);
  const tiles = useRef<HTMLDivElement>(null);
  const stillRef = useRef(false);
  /** A shelf chosen on the switch brings its first tile to the start of the row where the row scrolls. */
  const choose = (next: typeof shelf): void => {
    setShelf(next);
    requestAnimationFrame(() => {
      const row = tiles.current;
      const first = row?.querySelector<HTMLElement>(':scope > .decor-tile');
      if (row && first)
        row.scrollLeft += first.getBoundingClientRect().left - row.getBoundingClientRect().left;
    });
  };
  const label = DECOR_SHELVES.find((s) => s.id === shelf)?.label ?? '';
  return (
    <div className="decor-options">
      <Segmented label="Shelves" options={DECOR_SHELVES} value={shelf} choose={choose} />
      <div
        ref={tiles}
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
        <Suggestions decorate={decorate} stillRef={stillRef} />
        {shelfStyles(shelf).map((style) => (
          <StyleTile key={style} style={style} decorate={decorate} stillRef={stillRef} />
        ))}
        {shelf === DECORATE.patch.shelf && <PatchTile />}
      </div>
    </div>
  );
}
