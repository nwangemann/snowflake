import { useEffect, useState } from 'react';
import { useStore } from '../state/store.ts';
import { step } from './answer.ts';
import { loosenessOf } from './guides.ts';
import { GUIDES, piecesText } from './tools/constants.ts';

/**
 * "This will unfold into {n} pieces." with Undo, once each time a cut lets go of a fold line, for
 * a few seconds. Undo takes the cut back; the chip also goes when the flake is whole again.
 */
export function PiecesChip() {
  const history = useStore((s) => s.history);
  const cutting = useStore((s) => s.mode === 'cutting');
  const { count } = loosenessOf(history);
  const [expired, setExpired] = useState(false);
  // A new occurrence starts when the count changes; it shows until its time is up.
  useEffect(() => {
    if (count === 1) return;
    const timer = setTimeout(() => setExpired(true), GUIDES.chip.ms);
    return () => {
      clearTimeout(timer);
      setExpired(false);
    };
  }, [count]);
  if (!cutting || count === 1 || expired) return null;
  return (
    <div className="toast" role="status">
      <span>{piecesText(count)}</span>
      <button type="button" className="toast-action" onClick={() => step('undo')}>
        Undo
      </button>
    </div>
  );
}
