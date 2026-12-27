import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';
import type { Place } from '../core/drawing.ts';
import type { Area } from '../scene/view.ts';
import { OFFERED_ORDERS } from '../core/symmetry.ts';
import { selectNextShape, useStore } from '../state/store.ts';
import { ShapeThumb } from './ShapeThumb.tsx';
import { ShelfGrid, ShelfRow, ShelfTitle } from './ShelfGrid.tsx';
import { SoundToggle } from './SoundToggle.tsx';
import { NEW_SHEET, SHAPE_CHOICES, SHELF } from './constants.ts';
import type { CopyLine } from './copyNews.ts';
import { useCopyPart } from './lateCopy.ts';
import { useListed } from './listed.ts';
import { playFan } from './fan.ts';
import { BackIcon, CloseIcon, MenuIcon } from './icons.tsx';
import { arrowFocus } from './input/arrowFocus.ts';
import { focusQuietly } from './input/quietFocus.ts';
import { liftPicture } from './landing.ts';
import { PointsTile } from './PointsTile.tsx';
import { Segmented } from './Segmented.tsx';
import { ESCAPE, tip } from './tips.ts';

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

/**
 * Starting a new snowflake: a switch holds the starting shape, and a tap on a tile starts one, whose
 * picture goes from the tile to the table.
 */
function NewSheet({
  first,
  table,
  done,
}: {
  first: Ref<HTMLButtonElement>;
  table: () => Place | null;
  done: () => void;
}) {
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
              onPress={(tile) => {
                // The saved work may still take the table: nothing starts, so nothing flies there.
                if (!useStore.getState().ready) return;
                const land = liftPicture(tile);
                startNew(n, shape);
                done();
                land(table());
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
 * tap starts it and closes the panel. Under them, the newest of the snowflakes saved on this device,
 * and See all, which shows every one in the same panel (opening one closes it), with the buttons that
 * save a copy of them all and open one; with none saved, Open a copy stands here. Last, the page's
 * own sound switch. `table` says where the stage shows the paper now; `room` is told the open panel's
 * box, and null as it closes, so the paper can stand aside of it.
 */
export function Menu({
  table,
  room,
}: {
  table: () => Place | null;
  room: (panel: Area | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const firstTile = useRef<HTMLButtonElement>(null);
  /** The panel was last touched with a pointer, not a key: focus the page moves then has no ring. */
  const byPointer = useRef(false);
  /** The first tile has shown, once since the page opened, how its sheet folds. */
  const shown = useRef(false);
  /** The press under way began beside the panel: only such a one closes it as it ends there. */
  const pressedOutside = useRef(false);
  const refreshShelf = useStore((s) => s.refreshShelf);
  const setMenuOpen = useStore((s) => s.setMenuOpen);
  const saved = (useListed()?.length ?? 0) > 0;
  const [view, setView] = useState<'home' | 'shelf'>('home');
  const [copy, fetchCopy] = useCopyPart();
  /** What the menu says of a copy, until it is next opened; `unseen` when it was closed by then. */
  const [copyLine, setCopyLine] = useState<(CopyLine & { unseen: boolean }) | null>(null);
  const chromeHidden = useStore((s) => s.mode !== 'cutting');
  // The panel must not stay open over the reveal.
  useEffect(() => {
    if (chromeHidden) dialog.current?.close();
  }, [chromeHidden]);
  // The panel's box as it is laid out, whatever its fade is doing.
  const report = useCallback(() => {
    const panel = dialog.current;
    if (!panel?.open) return;
    room({
      x: panel.offsetLeft,
      y: panel.offsetTop,
      width: panel.offsetWidth,
      height: panel.offsetHeight,
    });
  }, [room]);
  // At every change of its size.
  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    const observer = new ResizeObserver(report);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [report]);
  const close = () => {
    room(null);
    dialog.current?.close();
  };
  const moveFocus = (element: HTMLElement | null) => {
    if (byPointer.current && element) focusQuietly(element);
    else element?.focus({ preventScroll: true });
  };
  const open = (event: MouseEvent) => {
    // A click made with a key has no press count.
    byPointer.current = event.detail > 0;
    void refreshShelf();
    fetchCopy();
    // Not as it closes: the view it closes on is still seen fading out.
    flushSync(() => {
      setView('home');
      setCopyLine((line) => (line?.busy || line?.unseen ? { ...line, unseen: false } : null));
    });
    dialog.current?.showModal();
    setMenuOpen(true);
    dialog.current?.scrollTo(0, 0);
    // Opened again while it was still fading out, its size has not changed: said here.
    report();
    moveFocus(firstTile.current);
    if (!shown.current && firstTile.current) playFan(firstTile.current);
    shown.current = true;
  };
  /** The button that changed the view goes with it, so the focus moves on: to the first one there. */
  const show = (next: typeof view, focus: string) => {
    flushSync(() => setView(next));
    dialog.current?.querySelector<HTMLElement>(focus)?.focus();
  };
  const copyTools = copy && (
    <copy.CopyTools
      saved={saved}
      all={view === 'shelf'}
      line={copyLine}
      say={(line) => setCopyLine({ ...line, unseen: !dialog.current?.open })}
    />
  );
  return (
    <>
      <button
        type="button"
        ref={button}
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
        onKeyDown={(event) => {
          byPointer.current = false;
          ignoreHeldEnter(event);
        }}
        onPointerDown={(event) => {
          byPointer.current = true;
          pressedOutside.current = isOutside(event);
        }}
        // Where the browser did not hand the focus back (the button was pressed, not focused).
        onClose={() => {
          room(null);
          setMenuOpen(dialog.current?.open ?? false);
          const active = document.activeElement;
          if (active === document.body || dialog.current?.contains(active))
            moveFocus(button.current);
        }}
        onClick={(event) => pressedOutside.current && isOutside(event) && close()}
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
        {view === 'shelf' ? (
          <section aria-labelledby="menu-shelf" className="menu-shelf">
            {/* First, so that Tab need not pass every snowflake to reach it. */}
            <button
              type="button"
              className="control menu-back"
              onClick={() => {
                setCopyLine((line) => (line?.busy ? line : null));
                show('home', '.menu-see-all');
              }}
            >
              <BackIcon />
              Back
            </button>
            <ShelfTitle id="menu-shelf" />
            {saved && <p className="menu-line">{SHELF.where}</p>}
            {copyTools}
            <ShelfGrid />
          </section>
        ) : (
          <>
            <NewSheet first={firstTile} table={table} done={close} />
            <div className="menu-end">
              <section aria-labelledby="menu-saved" className="menu-saved">
                <div className="menu-saved-head">
                  <ShelfTitle id="menu-saved" />
                  {saved && (
                    <button
                      type="button"
                      className="control menu-see-all"
                      onClick={() => show('shelf', '.shelf-flake')}
                    >
                      {SHELF.seeAll}
                    </button>
                  )}
                </div>
                <ShelfRow />
                {/* On a new device the copy comes first. It stays while there is something to say. */}
                {(!saved || copyLine) && copyTools}
              </section>
              <div className="menu-foot">
                <SoundToggle />
              </div>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
