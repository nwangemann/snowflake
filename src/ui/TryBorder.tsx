import type { DecorStyle } from '../core/decor.ts';
import { useStore } from '../state/store.ts';
import { TRY } from './constants.ts';
import { DecorTile } from './DecorTile.tsx';
import { shakeNo } from './missFrames.ts';
import { decorName } from './tools/constants.ts';
import { rowStamp, shelfStyles } from './tools/decorTile.ts';
import { borderCut, whyNot } from './tryBorder.ts';

/**
 * Try a border: every decoration as a tile, the borders first. A press shows the open flake
 * wearing it, a second press on the same tile shows it plain again, and nothing is changed until
 * Keep it makes what is on show one more cut in the paper. A style that finds nothing to cut
 * shakes, and `say` is given why.
 */
export function TryBorder({ say }: { say: (text: string) => void }) {
  const worn = useStore((s) => {
    const last = s.tried?.history.doc.cuts.at(-1);
    return last?.tool === 'decor' ? last.spec.style : null;
  });
  const stamp = useStore((s) => rowStamp(s.stampId));
  const keepTried = useStore((s) => s.keepTried);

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
          aria-disabled={worn === null}
          onClick={keepTried}
        >
          {TRY.keep}
        </button>
      </div>
      <div className="card-try-tiles">
        {TRY.shelves.flatMap(shelfStyles).map((style) => (
          <DecorTile
            key={style}
            style={style}
            stamp={stamp}
            name={decorName(style)}
            pressed={style === worn}
            onPress={(tile) => press(style, tile)}
          />
        ))}
      </div>
    </div>
  );
}
