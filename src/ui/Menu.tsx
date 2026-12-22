import { useEffect, useRef, useState } from 'react';
import { OFFERED_ORDERS } from '../core/symmetry.ts';
import { useStore } from '../state/store.ts';
import { ShelfGrid } from './ShelfGrid.tsx';
import { startingShape } from '../core/shapes.ts';
import { ShapeThumb } from './ShapeThumb.tsx';
import {
  ABOUT_PRIVACY,
  ARRIVAL_LINE,
  CLASSIC_ORDER,
  MENU_ITEMS,
  SHAPE_CHOICES,
} from './constants.ts';
import { useMuted } from './useMuted.ts';
import { sound } from './sound.ts';
import { ESCAPE, tip } from './tips.ts';
import { CloseIcon, MenuIcon, PointsGlyph } from './icons.tsx';

/**
 * The menu button and its panel, a modal `<dialog>`: it traps focus while open, closes on Esc or
 * a tap outside, and hands focus back to the button. New shows the three sheets a snowflake can
 * start from (plain, round, pointed), drawn as they unfold at the current fold order, and a tap on
 * one starts a fresh sheet of that shape; Points changes the fold order and keeps the shape;
 * Shelf shows the snowflakes kept on this device, and opening one closes the panel; About names the app, says nothing leaves the device and gives the version.
 */
export function Menu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const startNew = useStore((s) => s.startNew);
  const setPoints = useStore((s) => s.setPoints);
  const refreshShelf = useStore((s) => s.refreshShelf);
  const order = useStore((s) => s.history.doc.n);
  const shape = useStore((s) => startingShape(s.history.doc));
  const muted = useMuted();
  const [view, setView] = useState<'list' | 'new' | 'points' | 'shelf' | 'about'>('list');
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
        {...tip('Menu')}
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
        <button
          type="button"
          className="control menu-close"
          aria-label="Close"
          {...tip('Close', ESCAPE)}
          onClick={close}
        >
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
        ) : view === 'new' ? (
          <section aria-label="New">
            <p className="menu-heading">New</p>
            <ul className="menu-points">
              {SHAPE_CHOICES.map(({ id, label }) => (
                <li key={id}>
                  <button
                    type="button"
                    className="control menu-point menu-shape"
                    aria-label={`${label} sheet`}
                    aria-pressed={id === shape}
                    onClick={() => {
                      startNew(undefined, id);
                      close();
                    }}
                  >
                    <ShapeThumb n={order} shape={id} />
                    <span>{label}</span>
                  </button>
                </li>
              ))}
            </ul>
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
                    if (id === 'new' || id === 'points' || id === 'shelf' || id === 'about') {
                      setView(id);
                      return;
                    }
                    if (id === 'sound') {
                      sound.toggle();
                      return;
                    }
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
