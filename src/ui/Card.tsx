import { useEffect, useMemo, useRef, useState } from 'react';
import { nameOf } from '../core/naming.ts';
import { useStore } from '../state/store.ts';
import { attachSwipe } from './cardSwipe.ts';
import { CARD_MORE } from './constants.ts';

/** Today's date in the reader's own words, e.g. "21 December 2026". */
const today = (): string =>
  new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * The card shown with the open flake: its name, number and date, the actions, and a More
 * disclosure. It is a non-modal panel, so the flake behind it stays turnable. A bottom sheet on a
 * phone, a panel at the right on a wide screen or a phone on its side. Swiping its top down (or
 * the handle) hides it; a small handle brings it back. A sheet with no cuts gets a short line and
 * Keep cutting alone. Focus moves to Keep cutting when it opens. Save picture, Share and the
 * items under More are shown dimmed: they do nothing yet.
 */
export function Card() {
  const open = useStore((s) => s.mode === 'present');
  const doc = useStore((s) => s.history.doc);
  const firstReveal = useStore((s) => s.firstReveal);
  const keepCutting = useStore((s) => s.keepCutting);
  const newSnowflake = useStore((s) => s.newSnowflake);
  const [hidden, setHidden] = useState(false);
  const [dragY, setDragY] = useState<number | null>(null);
  const grip = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const reopen = useRef<HTMLButtonElement>(null);
  const empty = doc.cuts.length === 0;
  const title = useMemo(() => nameOf(doc), [doc]);

  // Each opening starts with the card shown (state reset during render, React's pattern for it)
  // and Keep cutting focused.
  // The date is read afresh at each opening and kept while closed, so the card's size does not
  // change as it opens (the stage frames the open flake clear of it).
  const [date, setDate] = useState(today);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setHidden(false);
      setDragY(null);
      setDate(today());
    }
  }
  useEffect(() => {
    if (open) keep.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    const el = grip.current;
    if (!el) return;
    return attachSwipe(el, {
      move: (dy) => setDragY(dy),
      end: (hide) => {
        setDragY(null);
        if (hide) setHidden(true);
      },
    });
  }, []);

  const hide = () => {
    setHidden(true);
    // The handle that brings it back takes focus, so the keyboard is never stranded.
    requestAnimationFrame(() => reopen.current?.focus({ preventScroll: true }));
  };
  const show = () => {
    setHidden(false);
    requestAnimationFrame(() => keep.current?.focus({ preventScroll: true }));
  };

  const shown = open && !hidden;
  return (
    <>
      <section
        className="card"
        data-open={shown}
        data-hidden={open && hidden}
        data-dragging={dragY !== null}
        style={dragY !== null ? { transform: `translateY(${dragY}px)` } : undefined}
        inert={!shown}
        aria-label="Your snowflake"
      >
        <div ref={grip} className="card-grip">
          <button type="button" className="card-handle" aria-label="Hide card" onClick={hide}>
            <span className="card-handle-bar" />
          </button>
          {empty ? (
            <p className="card-line">A fresh sheet. Fold it back and try a cut.</p>
          ) : (
            <>
              <h2 className="card-name">{title.name}</h2>
              <p className="card-meta">
                {title.label} · {date}
              </p>
              {firstReveal && <p className="card-line">No two alike. This one is yours.</p>}
            </>
          )}
        </div>
        <div className="card-actions" data-empty={empty}>
          {!empty && (
            <>
              <button type="button" className="card-button" aria-disabled="true">
                Save picture
              </button>
              <button type="button" className="card-button" aria-disabled="true">
                Share
              </button>
            </>
          )}
          <button
            type="button"
            ref={keep}
            className="card-button"
            data-primary={empty}
            onClick={keepCutting}
          >
            Keep cutting
          </button>
          {!empty && (
            <button type="button" className="card-button" onClick={newSnowflake}>
              New snowflake
            </button>
          )}
        </div>
        {!empty && (
          <details className="card-more">
            <summary>More</summary>
            <ul>
              {CARD_MORE.map((label) => (
                <li key={label}>
                  <button type="button" className="card-button" aria-disabled="true">
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <button
        ref={reopen}
        type="button"
        className="card-reopen"
        data-open={open && hidden}
        inert={!(open && hidden)}
        aria-label="Show card"
        onClick={show}
      >
        <span className="card-handle-bar" />
      </button>
    </>
  );
}
