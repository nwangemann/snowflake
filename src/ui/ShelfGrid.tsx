import { useCallback, useMemo } from 'react';
import { userCuts } from '../core/shapes.ts';
import type { ShelfFlake } from '../state/db.ts';
import { useStore } from '../state/store.ts';
import { SHELF } from './constants.ts';
import { arrowFocus } from './input/arrowFocus.ts';
import { dateText } from './shelf.ts';
import { tip } from './tips.ts';

/** A flake's kept picture; its address lives as long as the image does. */
function Thumb({ blob }: { blob: Blob | null }) {
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || !blob) return;
      const url = URL.createObjectURL(blob);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [blob],
  );
  if (!blob) return <span className="shelf-thumb" />;
  return <img ref={show} className="shelf-thumb" alt="" width={SHELF.thumb} height={SHELF.thumb} />;
}

/**
 * What a saved entry is called. A paper put away folded has no flake name, which belongs to the
 * unfold: its entry says what it is, how much is cut, and what a press does.
 */
const entryName = (flake: ShelfFlake): string =>
  flake.folded ? SHELF.folded(userCuts(flake.doc)) : flake.name;

function Entry({ flake, onOpen }: { flake: ShelfFlake; onOpen: (id: string) => void }) {
  const date = useMemo(() => dateText(flake.createdAt, 'short'), [flake.createdAt]);
  const folded = flake.folded ?? false;
  return (
    <li>
      <button
        type="button"
        className="control shelf-flake"
        data-folded={folded || undefined}
        aria-label={folded ? entryName(flake) : undefined}
        onClick={() => onOpen(flake.id)}
      >
        <Thumb blob={flake.thumb} />
        <span className="shelf-name">{folded ? SHELF.notUnfolded : flake.name}</span>
        <small>{date}</small>
      </button>
    </li>
  );
}

/**
 * The heading over the saved snowflakes, with how many there are. A paper put away folded is
 * among them but is no snowflake yet, so it is not counted.
 */
export function ShelfTitle({ id }: { id: string }) {
  const count = useStore((s) => s.shelf?.filter((flake) => !flake.folded).length ?? 0);
  return (
    <h2 id={id} className="menu-title">
      {SHELF.title}
      {count > 0 && <span className="menu-count"> {count}</span>}
    </h2>
  );
}

/**
 * The newest few of the shelf in a row, pictures alone: each button's name, and its tooltip, is the
 * flake's. Pressing one opens it; a folded paper, drawn as its wedge, goes back on the table to be
 * cut. With none saved, one line says what will be here.
 */
export function ShelfRow() {
  const shelf = useStore((s) => s.shelf);
  const openFlake = useStore((s) => s.openFlake);
  if (!shelf || shelf.length === 0)
    return <p className="shelf-empty">{shelf ? SHELF.empty : SHELF.noStorage}</p>;
  return (
    <ul
      className="shelf-row"
      onKeyDown={(event) => arrowFocus(event.currentTarget, event.nativeEvent)}
    >
      {shelf.slice(0, SHELF.recent).map((flake) => (
        <li key={flake.id}>
          <button
            type="button"
            className="control shelf-recent"
            data-folded={flake.folded}
            aria-label={entryName(flake)}
            {...tip(entryName(flake))}
            onClick={() => void openFlake(flake.id)}
          >
            <Thumb blob={flake.thumb} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The shelf: every snowflake unfolded on this device and every paper put away folded, newest
 * first, as a grid of pictures with their names and dates. Pressing one opens it.
 */
export function ShelfGrid() {
  const shelf = useStore((s) => s.shelf);
  const openFlake = useStore((s) => s.openFlake);
  if (!shelf || shelf.length === 0)
    return <p className="shelf-empty">{shelf ? SHELF.empty : SHELF.noStorage}</p>;
  return (
    <ul
      className="shelf-grid"
      onKeyDown={(event) => arrowFocus(event.currentTarget, event.nativeEvent)}
    >
      {shelf.map((flake) => (
        <Entry key={flake.id} flake={flake} onOpen={(id) => void openFlake(id)} />
      ))}
    </ul>
  );
}
