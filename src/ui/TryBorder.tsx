import type { DecorStyle } from '../core/decor.ts';
import { DECOR_SET_IDS, isDressed, setOf, type DecorSetId } from '../core/decorSets.ts';
import { useStore } from '../state/store.ts';
import { TRY } from './constants.ts';
import { useCrowdedSets, useSetPicture } from './decorSets.ts';
import { DecorTile } from './DecorTile.tsx';
import { shakeNo } from './missFrames.ts';
import { DECORATE, decorName, setName } from './tools/constants.ts';
import { dressed } from './tools/decorSet.ts';
import { rowStamp, shelfStyles, tilePicture } from './tools/decorTile.ts';
import { borderCut, whyNot } from './tryBorder.ts';

/** One set of decorations as a tile. */
function SetTile({
  set,
  ...rest
}: {
  set: DecorSetId;
  pressed: boolean;
  dimmed: boolean;
  onPress: (tile: HTMLElement) => void;
}) {
  return <DecorTile picture={useSetPicture(set)} name={setName(set)} {...rest} />;
}

/**
 * Try a border: the sets of decorations and then every decoration as a tile, the borders first. A press shows the open flake
 * wearing it, a second press on the same tile shows it plain again, and nothing is changed until
 * Keep it makes what is on show one more cut in the paper. A style that finds nothing to cut
 * shakes, and `say` is given why.
 */
export function TryBorder({ say }: { say: (text: string) => void }) {
  const wornSet = useStore((s) => setOf(s.tried));
  const worn = useStore((s) => {
    if (setOf(s.tried)) return null;
    const last = s.tried?.history.doc.cuts.at(-1);
    return last?.tool === 'decor' ? last.spec.style : null;
  });
  const stamp = useStore((s) => rowStamp(s.stampId));
  const keepTried = useStore((s) => s.keepTried);

  const crowded = useCrowdedSets(useStore((s) => s.history));

  const pressSet = (set: DecorSetId, tile: HTMLElement) => {
    const { history, tryOn } = useStore.getState();
    if (set === wornSet) {
      tryOn(null);
      return;
    }
    const made = dressed(history, set);
    if (isDressed(made) && tryOn(made)) return;
    shakeNo(tile);
    say(DECORATE.lines.nothing);
  };

  const press = (style: DecorStyle, tile: HTMLElement) => {
    const { history, stampId, tryOn } = useStore.getState();
    if (style === worn) {
      tryOn(null);
      return;
    }
    const cut = borderCut(history, style, stampId);
    if (tryOn(cut)) return;
    shakeNo(tile);
    say(whyNot(history, cut));
  };

  return (
    <div className="card-try" role="group" aria-label={TRY.label}>
      <div className="card-try-head">
        <span className="card-dial-label" aria-hidden="true">
          {TRY.label}
        </span>
        <button
          type="button"
          className="card-button card-keep"
          aria-disabled={worn === null && wornSet === null}
          onClick={keepTried}
        >
          {TRY.keep}
        </button>
      </div>
      <div className="card-try-tiles">
        <div className="card-try-sets" role="group" aria-label={DECORATE.sets.label}>
          {DECOR_SET_IDS.map((set) => (
            <SetTile
              key={set}
              set={set}
              pressed={set === wornSet}
              dimmed={crowded.has(set)}
              onPress={(tile) => pressSet(set, tile)}
            />
          ))}
        </div>
        {TRY.shelves.flatMap(shelfStyles).map((style) => (
          <DecorTile
            key={style}
            picture={tilePicture(style, stamp)}
            name={decorName(style)}
            pressed={style === worn}
            onPress={(tile) => press(style, tile)}
          />
        ))}
      </div>
    </div>
  );
}
