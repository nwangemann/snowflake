import { useCallback, useMemo, useState } from 'react';
import { userCuts } from '../core/shapes.ts';
import type { ShelfFlake, StoredPicture } from '../state/db.ts';
import { useStore } from '../state/store.ts';
import { SHELF } from './constants.ts';
import { arrowFocus } from './input/arrowFocus.ts';
import { useListed } from './listed.ts';
import { pictureFile } from './picture.ts';
import { dateText } from './shelf.ts';
import { tip } from './tips.ts';

/**
 * A flake's kept picture; its address lives as long as the image does. A picture the browser cannot
 * draw leaves the empty box of an entry that has none.
 */
function Thumb({ stored }: { stored: StoredPicture | null }) {
  const [broken, setBroken] = useState<StoredPicture | null>(null);
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || !stored) return;
      const url = URL.createObjectURL(pictureFile(stored));
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [stored],
  );
  if (!stored || stored === broken) return <span className="shelf-thumb" />;
  return (
    <img
      ref={show}
      className="shelf-thumb"
      alt=""
      width={SHELF.thumb}
      height={SHELF.thumb}
      onError={() => setBroken(stored)}
    />
  );
}

/**
 * What a saved entry is called. A paper put away folded has no flake name, which belongs to the
 * unfold: its entry says what it is, how much is cut, and what a press does.
 */
const entryName = (flake: ShelfFlake): string =>
  flake.folded ? SHELF.folded(userCuts(flake.doc)) : flake.name;

/**
 * One saved entry in the view of them all. A folded paper has a Delete of its own under it, a
 * button beside the one that opens it; a flake is deleted from its card.
 */
function Entry({
  flake,
  onOpen,
  onDelete,
}: {
  flake: ShelfFlake;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const date = useMemo(() => dateText(flake.createdAt, 'short'), [flake.createdAt]);
  const folded = flake.folded ?? false;
  return (
    <li>
      <button
        type="button"
        className="control shelf-flake"
        data-id={flake.id}
        data-folded={folded || undefined}
        aria-label={folded ? entryName(flake) : undefined}
        onClick={() => onOpen(flake.id)}
      >
        <Thumb stored={flake.thumb} />
        <span className="shelf-name">{folded ? SHELF.notUnfolded : flake.name}</span>
        <small>{date}</small>
      </button>
      {folded && (
        <button
          type="button"
          className="control shelf-delete"
          aria-label={SHELF.removeFolded(userCuts(flake.doc))}
          onClick={() => onDelete(flake.id)}
        >
          {SHELF.remove}
        </button>
      )}
    </li>
  );
}

/** The entries of the view of them all, in order. */
const entriesOf = (view: Element | null): HTMLElement[] => [
  ...(view?.querySelectorAll<HTMLElement>('.shelf-flake') ?? []),
];

/** Focuses the entry at `at` in the view of them all: failing that the last one, or the way back. */
function focusEntry(view: Element | null, at: number): void {
  const entries = entriesOf(view);
  const next = entries[at] ?? entries.at(-1) ?? view?.querySelector('.menu-item');
  if (next instanceof HTMLElement) next.focus();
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

/** The line where there are none: what will be here, unless this browser is seen to keep nothing. */
function NoneSaved() {
  const keeps = useStore((s) => s.shelf !== null && !s.notKept && s.refusedFlake === null);
  return <p className="shelf-empty">{keeps ? SHELF.empty : SHELF.noStorage}</p>;
}

/**
 * The newest few of the shelf in a row, pictures alone: each button's name, and its tooltip, is the
 * flake's. Pressing one opens it; a folded paper, drawn as its wedge, goes back on the table to be
 * cut. With none saved, one line says what will be here.
 */
export function ShelfRow() {
  const shelf = useListed();
  const openFlake = useStore((s) => s.openFlake);
  if (!shelf || shelf.length === 0) return <NoneSaved />;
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
            <Thumb stored={flake.thumb} />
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
  const shelf = useListed();
  const openFlake = useStore((s) => s.openFlake);
  const deleteFolded = useStore((s) => s.deleteFolded);
  const deleted = useStore((s) => s.deleted);
  const undoDelete = useStore((s) => s.undoDelete);
  const [failed, setFailed] = useState(false);
  /** Deletes a folded paper; the focus goes to the entry that takes its place, the next one. */
  const remove = async (id: string) => {
    const view = document.querySelector('.menu-shelf');
    const at = entriesOf(view).findIndex((entry) => entry.dataset.id === id);
    const done = await deleteFolded(id);
    setFailed(!done);
    if (done) requestAnimationFrame(() => focusEntry(view, at));
  };
  const restore = async () => {
    const view = document.querySelector('.menu-shelf');
    const id = deleted?.id;
    await undoDelete();
    requestAnimationFrame(() =>
      focusEntry(
        view,
        entriesOf(view).findIndex((entry) => entry.dataset.id === id),
      ),
    );
  };
  // The page's own message is under the panel, where it cannot be pressed: the panel has its own.
  const note = (
    <div className="shelf-note" role="status">
      {deleted && (
        <>
          <span>{SHELF.deleted}</span>
          <button type="button" className="control shelf-undo" onClick={() => void restore()}>
            {SHELF.undo}
          </button>
        </>
      )}
      {failed && !deleted && <span>{SHELF.foldedRemoveFailed}</span>}
    </div>
  );
  if (!shelf || shelf.length === 0)
    return (
      <>
        <NoneSaved />
        {note}
      </>
    );
  return (
    <>
      <ul
        className="shelf-grid"
        onKeyDown={(event) => arrowFocus(event.currentTarget, event.nativeEvent)}
      >
        {shelf.map((flake) => (
          <Entry
            key={flake.id}
            flake={flake}
            onOpen={(id) => void openFlake(id)}
            onDelete={(id) => void remove(id)}
          />
        ))}
      </ul>
      {note}
    </>
  );
}
