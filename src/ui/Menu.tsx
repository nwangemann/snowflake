import { useEffect, useRef, useState } from 'react';
import { OFFERED_ORDERS } from '../core/symmetry.ts';
import { useStore } from '../state/store.ts';
import { ShelfGrid } from './ShelfGrid.tsx';
import { ABOUT_PRIVACY, ARRIVAL_LINE, CLASSIC_ORDER, MENU_ITEMS } from './constants.ts';
import { useMuted } from './useMuted.ts';
import { sound } from './sound.ts';
import { CloseIcon, MenuIcon, PointsGlyph } from './icons.tsx';

/**
 * The menu button and its panel, a modal `<dialog>`: it traps focus while open, closes on Esc or
 * a tap outside, and hands focus back to the button. New starts a fresh sheet; Points changes the fold order;
 * Shelf shows the snowflakes kept on this device, and opening one closes the panel; About names the app, says nothing leaves the device and gives the version.
 */
export function Menu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const startNew = useStore((s) => s.startNew);
  const setPoints = useStore((s) => s.setPoints);
  const refreshShelf = useStore((s) => s.refreshShelf);
  const order = useStore((s) => s.history.doc.n);
  const muted = useMuted();
  const [view, setView] = useState<'list' | 'points' | 'shelf' | 'about'>('list');
  const chromeHidden = useStore((s) => s.mode !== 'cutting');
  // The panel must not stay open over the reveal.
  useEffect(() => {
    if (chromeHidden) dialog.current?.close();
  }, [chromeHidden]);
  const close = () => dialog.current?.close();
  const choose = (n: (typeof OFFERED_ORDERS)[number]) => {
    setPoints(n);
    close();
  };
  return (
    <>
      <button
        type="button"
        className="control menu-button"
        aria-label="Menu"
        aria-haspopup="dialog"
        onClick={() => {
          setView('list');
          dialog.current?.showModal();
        }}
      >
        <MenuIcon />
      </button>
      <dialog
        ref={dialog}
        className="menu"
        data-view={view}
        aria-label="Menu"
        onClick={(event) => event.target === dialog.current && close()}
      >
        <button type="button" className="control menu-close" aria-label="Close" onClick={close}>
          <CloseIcon />
        </button>
        {view === 'about' ? (
          <section aria-label="About" className="menu-about">
            <p className="menu-about-name">Snowflake</p>
            <p>{ARRIVAL_LINE}</p>
            <p>{ABOUT_PRIVACY}</p>
            <p className="menu-about-version">Version {APP_VERSION}</p>
            <button type="button" className="control menu-item" onClick={() => setView('list')}>
              Back
            </button>
          </section>
        ) : view === 'shelf' ? (
          <section aria-label="Shelf" className="menu-shelf">
            <p className="menu-heading">Shelf</p>
            <ShelfGrid />
            <button type="button" className="control menu-item" onClick={() => setView('list')}>
              Back
            </button>
          </section>
        ) : view === 'points' ? (
          <section aria-label="Points">
            <p className="menu-heading">Points</p>
            <ul className="menu-points">
              {OFFERED_ORDERS.map((n) => (
                <li key={n}>
                  <button
                    type="button"
                    className="control menu-point"
                    aria-label={`${n} points${n === CLASSIC_ORDER ? ', classic' : ''}`}
                    aria-pressed={n === order}
                    onClick={() => choose(n)}
                  >
                    <PointsGlyph n={n} />
                    <span>{n}</span>
                    {n === CLASSIC_ORDER && <small>classic</small>}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="control menu-item" onClick={() => setView('list')}>
              Back
            </button>
          </section>
        ) : (
          <ul>
            {MENU_ITEMS.map(({ id, label }) => (
              <li key={id}>
                <button
                  type="button"
                  className="control menu-item"
                  onClick={() => {
                    if (id === 'shelf') void refreshShelf();
                    if (id === 'points' || id === 'shelf' || id === 'about') {
                      setView(id);
                      return;
                    }
                    if (id === 'sound') {
                      sound.toggle();
                      return;
                    }
                    if (id === 'new') startNew();
                    close();
                  }}
                >
                  {id === 'sound' ? `Sound: ${muted ? 'off' : 'on'}` : label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </>
  );
}
