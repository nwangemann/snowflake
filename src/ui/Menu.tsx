import { useEffect, useRef } from 'react';
import { useStore } from '../state/store.ts';
import { MENU_ITEMS } from './constants.ts';
import { CloseIcon, MenuIcon } from './icons.tsx';

/**
 * The menu button and its panel, a modal `<dialog>`: it traps focus while open, closes on Esc or
 * a tap outside, and hands focus back to the button. Only New does anything so far.
 */
export function Menu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const startNew = useStore((s) => s.startNew);
  const chromeHidden = useStore((s) => s.mode !== 'cutting');
  const close = () => dialog.current?.close();
  // The panel must not stay open over the reveal.
  useEffect(() => {
    if (chromeHidden) dialog.current?.close();
  }, [chromeHidden]);
  return (
    <>
      <button
        type="button"
        className="control menu-button"
        aria-label="Menu"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <MenuIcon />
      </button>
      <dialog
        ref={dialog}
        className="menu"
        aria-label="Menu"
        onClick={(event) => event.target === dialog.current && close()}
      >
        <button type="button" className="control menu-close" aria-label="Close" onClick={close}>
          <CloseIcon />
        </button>
        <ul>
          {MENU_ITEMS.map(({ id, label, ready }) => (
            <li key={id}>
              <button
                type="button"
                className="control menu-item"
                aria-disabled={!ready}
                onClick={() => {
                  if (!ready) return;
                  if (id === 'new') startNew();
                  close();
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
