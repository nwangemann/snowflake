import { useEffect } from 'react';
import { useStore } from '../state/store.ts';
import { answered } from './answer.ts';
import { REPLACED, SHELF, TOAST } from './constants.ts';

function UndoToast({ text, onUndo }: { text: string; onUndo: () => void }) {
  return (
    <div className="toast" role="status">
      <span>{text}</span>
      <button type="button" className="toast-action" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

/**
 * The messages that offer Undo for a few seconds, counted while the cutting view shows them.
 * After the paper was replaced (by a new sheet, a shelf flake kept to cut, or an order kept from
 * the points dial, which is said once the cutting view is back) the message goes
 * sooner when the new paper is cut or replaced, since the old one can then no longer be put
 * back; looking at a shelf flake meanwhile keeps it. After a flake was deleted from the shelf,
 * Undo puts it back.
 */
export function Toast() {
  const discarded = useStore((s) => s.discarded);
  const deleted = useStore((s) => s.deleted);
  const cutting = useStore((s) => s.mode === 'cutting');
  const live = useStore(
    (s) => s.discarded !== null && (s.discarded.after === s.history || s.discarded.after === s.own),
  );
  const undoNew = useStore((s) => s.undoNew);
  const dismissNew = useStore((s) => s.dismissNew);
  const undoDelete = useStore((s) => s.undoDelete);
  const dismissDelete = useStore((s) => s.dismissDelete);
  useEffect(() => {
    if (!discarded || !cutting) return;
    const timer = setTimeout(dismissNew, TOAST.undoNewMs);
    return () => clearTimeout(timer);
  }, [discarded, cutting, dismissNew]);
  useEffect(() => {
    if (discarded && !live) dismissNew();
  }, [discarded, live, dismissNew]);
  useEffect(() => {
    if (!deleted || !cutting) return;
    const timer = setTimeout(dismissDelete, TOAST.undoDeleteMs);
    return () => clearTimeout(timer);
  }, [deleted, cutting, dismissDelete]);
  return (
    <>
      {discarded && live && (cutting || discarded.by !== 'kept') && (
        <UndoToast
          text={REPLACED[discarded.by](discarded.after.doc.n)}
          onUndo={() => answered('undo', undoNew)}
        />
      )}
      {deleted && <UndoToast text={SHELF.deleted} onUndo={() => void undoDelete()} />}
    </>
  );
}
