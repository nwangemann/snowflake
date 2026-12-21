import { selectCanRedo, selectCanUndo, useStore } from '../state/store.ts';

const act = () => useStore.getState();

/**
 * Plain Undo, Redo and New buttons. A button with nothing to do dims to 40% but stays
 * focusable (it says so with `aria-disabled`) and does nothing when pressed.
 */
export function HistoryButtons() {
  const canUndo = useStore(selectCanUndo);
  const canRedo = useStore(selectCanRedo);
  const discarded = useStore((s) => s.discarded);
  const history = useStore((s) => s.history);
  // Straight after "Start a new one" Undo brings the old sheet back.
  const undoable = canUndo || discarded?.after === history;
  return (
    <div className="history-buttons">
      <button
        type="button"
        aria-disabled={!undoable}
        className="plain-button"
        onClick={() => undoable && act().undo()}
      >
        Undo
      </button>
      <button
        type="button"
        aria-disabled={!canRedo}
        className="plain-button"
        onClick={() => canRedo && act().redo()}
      >
        Redo
      </button>
      <button type="button" className="plain-button" onClick={() => act().startNew()}>
        Start a new one
      </button>
    </div>
  );
}
