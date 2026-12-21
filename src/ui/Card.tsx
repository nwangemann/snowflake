import { useEffect, useRef } from 'react';
import { useStore } from '../state/store.ts';

/**
 * The plain card shown with the open flake: Keep cutting folds it back, New snowflake starts an
 * uncut sheet. It rises from the bottom (a side panel on wide screens) and, closed, is inert.
 */
export function Card() {
  const open = useStore((s) => s.mode === 'present');
  const keepCutting = useStore((s) => s.keepCutting);
  const newSnowflake = useStore((s) => s.newSnowflake);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) keep.current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <section className="card" data-open={open} inert={!open} aria-label="Your snowflake">
      <button type="button" ref={keep} className="card-button" onClick={keepCutting}>
        Keep cutting
      </button>
      <button type="button" className="card-button" onClick={newSnowflake}>
        New snowflake
      </button>
    </section>
  );
}
