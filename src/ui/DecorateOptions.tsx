import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { DECOR_SET_IDS, type DecorSetId } from '../core/decorSets.ts';
import type { DecorStyle } from '../core/decor.ts';
import { useStore, type DecorShelf } from '../state/store.ts';
import { DecorTile } from './DecorTile.tsx';
import { shakeNo } from './missFrames.ts';
import { Segmented } from './Segmented.tsx';
import { tip } from './tips.ts';
import { DECOR_SHELVES, DECORATE, PATTERNS, decorName, setName } from './tools/constants.ts';
import type { Decorate } from './tools/decorate.ts';
import {
  loadPalette,
  suggestionName,
  type PaletteOf,
  type Suggestion,
} from './tools/decorSuggest.ts';
import { useCrowdedSets, useSetPicture } from './decorSets.ts';
import { rowStamp, shelfStyles, tilePicture } from './tools/decorTile.ts';
import { swatchPath } from './tools/patternSwatch.ts';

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
  // The armed tile is kept in sight as the keys move through the styles.
  useEffect(() => {
    if (armed && !stillRef.current)
      ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [armed, stillRef]);
  return (
    <DecorTile
      ref={ref}
      picture={tilePicture(style, stamp)}
      name={decorName(style)}
      pressed={armed}
      onPress={(tile) => {
        if (decorate && !decorate.pick(style)) shakeNo(tile);
      }}
    />
  );
}

/** One set of decorations as a tile: a press shows all of it on the sheet at once. */
function SetTile({
  set,
  crowded,
  decorate,
}: {
  set: DecorSetId;
  crowded: boolean;
  decorate: Decorate | null;
}) {
  const armed = useStore((s) => s.decorSet === set);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (armed) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [armed]);
  return (
    <DecorTile
      ref={ref}
      picture={useSetPicture(set)}
      name={setName(set)}
      pressed={armed}
      dimmed={crowded}
      onPress={(tile) => {
        if (decorate && !decorate.pickSet(set)) shakeNo(tile);
      }}
    />
  );
}

/** The sets, leading the tiles; one there is no room for on the sheet as it is shows dimmed. */
function Sets({ decorate }: { decorate: Decorate | null }) {
  const crowded = useCrowdedSets(useStore((s) => s.history));
  return (
    <div className="decor-sets" role="group" aria-label={DECORATE.sets.label}>
      {DECOR_SET_IDS.map((set) => (
        <SetTile key={set} set={set} crowded={crowded.has(set)} decorate={decorate} />
      ))}
    </div>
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
  const name = suggestionName(pick);
  return (
    <DecorTile
      picture={tilePicture(pick.style, pick.stamp)}
      name={name}
      label={`${DECORATE.suggest.label}: ${name}`}
      shown={decorName(pick.style)}
      pick
      onPress={(tile) => {
        // The tile just pressed stays under the finger: the row does not move to the style's own.
        stillRef.current = true;
        setTimeout(() => {
          stillRef.current = false;
        });
        if (decorate && !decorate.pick(pick.style, pick)) shakeNo(tile);
      }}
    />
  );
}

/**
 * "For this one": the decorations picked for the sheet as it is, before the shelf's own tiles. They are
 * picked again whenever the paper changes, and once more when the sheet's palette has arrived. Their
 * places are kept from the row's first frame, whatever fills them: the tiles after them never move.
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
  const spare = Math.max(0, DECORATE.suggest.count - picks.length);
  return (
    <div
      className="decor-picks"
      role="group"
      aria-label={DECORATE.suggest.label}
      aria-hidden={picks.length === 0 || undefined}
    >
      {picks.map((pick) => (
        <SuggestionTile
          key={`${pick.style} ${pick.where}`}
          pick={pick}
          decorate={decorate}
          stillRef={stillRef}
        />
      ))}
      {Array.from({ length: spare }, (_, i) => (
        <span key={`spare ${i}`} className="decor-spare" aria-hidden="true" />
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
      <span className="decor-tile-name" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

/** The first tab on an upright phone, beside the three shelves. */
type Tab = DecorShelf | typeof DECORATE.ideas.id;

/** Whether the screen is an upright phone's, where the tabs stand on a line of their own. */
function useUpright(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = matchMedia(DECORATE.upright);
      query.addEventListener('change', changed);
      return () => query.removeEventListener('change', changed);
    },
    () => matchMedia(DECORATE.upright).matches,
  );
}

/**
 * The Decorate tool's options: the three shelves as a switch, and a row of tiles that scrolls where it
 * does not fit. The sets and the decorations picked for this sheet lead the row; on an upright phone
 * they have a tab of their own, Ideas, and every tile has its name under it. The patterns' tile is the
 * last of the fills. A press on a style shows it on the whole sheet at once, to keep or to drop. A
 * swipe only ever scrolls the row, and never chooses.
 */
export function DecorateOptions({ decorate }: { decorate: Decorate | null }) {
  const shelf = useStore((s) => s.decorShelf);
  const setShelf = useStore((s) => s.setDecorShelf);
  const upright = useUpright();
  const [ideas, setIdeas] = useState(false);
  const tiles = useRef<HTMLDivElement>(null);
  const stillRef = useRef(false);
  // A style reached with the keys shows on its shelf; one pressed among the ideas stays under the finger.
  const armed = useStore((s) => s.decorStyle);
  useEffect(() => {
    if (armed && !stillRef.current) setIdeas(false);
  }, [armed]);
  const tabs = upright ? [DECORATE.ideas, ...DECOR_SHELVES] : DECOR_SHELVES;
  const tab: Tab = upright && ideas ? DECORATE.ideas.id : shelf;
  /** A tab chosen on the switch brings its first tile to the start of the row where the row scrolls. */
  const choose = (next: Tab): void => {
    setIdeas(next === DECORATE.ideas.id);
    if (next !== DECORATE.ideas.id) setShelf(next);
    requestAnimationFrame(() => {
      const row = tiles.current;
      if (!row) return;
      const first = row.querySelector<HTMLElement>(':scope > .decor-tile');
      if (upright || !first) row.scrollLeft = 0;
      else row.scrollLeft += first.getBoundingClientRect().left - row.getBoundingClientRect().left;
    });
  };
  const label = tabs.find((s) => s.id === tab)?.label ?? '';
  return (
    <div className="decor-options">
      <Segmented<Tab> label="Shelves" options={tabs} value={tab} choose={choose} />
      <div ref={tiles} className="decor-tiles" role="group" aria-label={label}>
        {upright && tab === DECORATE.ideas.id && (
          <Suggestions decorate={decorate} stillRef={stillRef} />
        )}
        {(!upright || tab === DECORATE.ideas.id) && <Sets decorate={decorate} />}
        {!upright && <Suggestions decorate={decorate} stillRef={stillRef} />}
        {tab !== DECORATE.ideas.id &&
          shelfStyles(tab).map((style) => (
            <StyleTile key={style} style={style} decorate={decorate} stillRef={stillRef} />
          ))}
        {tab === DECORATE.patch.shelf && <PatchTile />}
      </div>
    </div>
  );
}
