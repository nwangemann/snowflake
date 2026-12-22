import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react';
import { OFFERED_ORDERS } from '../core/symmetry.ts';
import { selectNextShape, useStore } from '../state/store.ts';
import { ShelfGrid } from './ShelfGrid.tsx';
import { ShapeThumb } from './ShapeThumb.tsx';
import { ABOUT_PRIVACY, ARRIVAL_LINE, MENU_ITEMS, NEW_SHEET, SHAPE_CHOICES } from './constants.ts';
import { playFan } from './fan.ts';
import { CloseIcon, MenuIcon } from './icons.tsx';
import { arrowFocus } from './input/arrowFocus.ts';
import { PointsTile } from './PointsTile.tsx';
import { Segmented } from './Segmented.tsx';
import { sound } from './sound.ts';
import { ESCAPE, tip } from './tips.ts';
import { useMuted } from './useMuted.ts';

const SHAPES = SHAPE_CHOICES.map(({ id, label }) => ({
  id,
  label,
  glyph: <ShapeThumb shape={id} />,
}));

/**
 * Enter clicks again and again while it is held. One press does one thing here: held on the menu
 * button it must not go on to press a tile, nor on a tile to open the menu again and press another.
 */
const ignoreHeldEnter = (event: KeyboardEvent): void => {
  if (event.key === 'Enter' && event.repeat) event.preventDefault();
};

/** True for a press on the backdrop; the panel's own padding has the same target, so it is measured. */
function isOutside(event: MouseEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  return x < left || x > right || y < top || y > bottom;
}

/** Starting a new snowflake: a switch holds the starting shape, and a tap on a tile starts one. */
function NewSheet({ first, done }: { first: Ref<HTMLButtonElement>; done: () => void }) {
  const startNew = useStore((s) => s.startNew);
  const setNextShape = useStore((s) => s.setNextShape);
  const shape = useStore(selectNextShape);
  const order = useStore((s) => s.history.doc.n);
  return (
    <section aria-labelledby="menu-new">
      <h2 id="menu-new" className="menu-title">
        {NEW_SHEET.title}
      </h2>
      <p className="menu-line">{NEW_SHEET.line}</p>
      <Segmented label={NEW_SHEET.shape} options={SHAPES} value={shape} choose={setNextShape} />
      <ul
        className="points-tiles"
        onKeyDown={(event) => arrowFocus(event.currentTarget, event.nativeEvent)}
      >
        {OFFERED_ORDERS.map((n, i) => (
          <li key={n}>
            <PointsTile
              ref={i === 0 ? first : undefined}
              n={n}
              shape={shape}
              now={n === order}
              action={NEW_SHEET.action}
              onPress={() => {
                startNew(n, shape);
                done();
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The menu button and its panel, a modal `<dialog>`: it keeps focus while open, closes on Esc or a
 * tap outside, and hands focus back to the button. It opens on everything a new snowflake needs:
 * the starting shape and a tile for each number of points, drawn as the sheet unfolds, where one
 * tap starts it and closes the panel. Under them, Sound; Shelf, the snowflakes kept on this device
 * (opening one closes the panel); and About, which names the app, says nothing leaves the device
 * and gives the version.
 */
export function Menu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const firstTile = useRef<HTMLButtonElement>(null);
  /** The first tile has shown, once since the page opened, how its sheet folds. */
  const shown = useRef(false);
  const refreshShelf = useStore((s) => s.refreshShelf);
  const muted = useMuted();
  const [view, setView] = useState<'home' | 'shelf' | 'about'>('home');
  const chromeHidden = useStore((s) => s.mode !== 'cutting');
  // The panel must not stay open over the reveal.
  useEffect(() => {
    if (chromeHidden) dialog.current?.close();
  }, [chromeHidden]);
  const close = () => dialog.current?.close();
  const open = () => {
    dialog.current?.showModal();
    firstTile.current?.focus();
    if (!shown.current && firstTile.current) playFan(firstTile.current);
    shown.current = true;
  };
  const back = (
    <button type="button" className="control menu-item" onClick={() => setView('home')}>
      Back
    </button>
  );
  return (
    <>
      <button
        type="button"
        className="control menu-button"
        aria-label="Menu"
        aria-haspopup="dialog"
        {...tip('Menu')}
        onKeyDown={ignoreHeldEnter}
        onClick={open}
      >
        <MenuIcon />
      </button>
      <dialog
        ref={dialog}
        className="menu"
        data-view={view}
        aria-label="Menu"
        onKeyDown={ignoreHeldEnter}
        onClick={(event) => isOutside(event) && close()}
        onClose={() => setView('home')}
      >
        <button
          type="button"
          className="control menu-close"
          aria-label="Close"
          {...tip('Close', ESCAPE)}
          onClick={close}
        >
          <CloseIcon />
        </button>
        {view === 'about' && (
          <section aria-label="About" className="menu-about">
            <p className="menu-about-name">Snowflake</p>
            <p>{ARRIVAL_LINE}</p>
            <p>{ABOUT_PRIVACY}</p>
            <p className="menu-about-version">Version {APP_VERSION}</p>
            {back}
          </section>
        )}
        {view === 'shelf' && (
          <section aria-label="Shelf" className="menu-shelf">
            <p className="menu-heading">Shelf</p>
            <ShelfGrid />
            {back}
          </section>
        )}
        {view === 'home' && (
          <>
            <NewSheet first={firstTile} done={close} />
            <ul className="menu-items">
              {MENU_ITEMS.map(({ id, label }) => (
                <li key={id}>
                  <button
                    type="button"
                    className="control menu-item"
                    onClick={() => {
                      if (id === 'sound') {
                        sound.toggle();
                        return;
                      }
                      if (id === 'shelf') void refreshShelf();
                      setView(id);
                    }}
                  >
                    {id === 'sound' ? `Sound: ${muted ? 'off' : 'on'}` : label}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </dialog>
    </>
  );
}
