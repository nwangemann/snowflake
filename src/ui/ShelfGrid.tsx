import { useCallback, useMemo } from 'react';
import type { ShelfFlake } from '../state/db.ts';
import { useStore } from '../state/store.ts';
import { SHELF } from './constants.ts';
import { dateText } from './shelf.ts';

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

function Entry({ flake, onOpen }: { flake: ShelfFlake; onOpen: (id: string) => void }) {
  const date = useMemo(() => dateText(flake.createdAt, 'short'), [flake.createdAt]);
  return (
    <li>
      <button type="button" className="control shelf-flake" onClick={() => onOpen(flake.id)}>
        <Thumb blob={flake.thumb} />
        <span className="shelf-name">{flake.name}</span>
        <small>{date}</small>
      </button>
    </li>
  );
}

/**
 * The shelf: every snowflake unfolded on this device, newest first, as a grid of pictures with
 * their names and dates. Pressing one opens it.
 */
export function ShelfGrid() {
  const shelf = useStore((s) => s.shelf);
  const openFlake = useStore((s) => s.openFlake);
  if (!shelf || shelf.length === 0)
    return <p className="shelf-empty">{shelf ? SHELF.empty : SHELF.noStorage}</p>;
  return (
    <ul className="shelf-grid">
      {shelf.map((flake) => (
        <Entry key={flake.id} flake={flake} onOpen={(id) => void openFlake(id)} />
      ))}
    </ul>
  );
}
