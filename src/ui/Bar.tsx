import { selectCanRedo, selectCanUndo, useStore } from '../state/store.ts';
import { SURPRISE, TOOLS } from './constants.ts';
import {
  PatternIcon,
  RedoIcon,
  ScissorsIcon,
  StampIcon,
  SurpriseIcon,
  UndoIcon,
} from './icons.tsx';

const act = () => useStore.getState();

const TOOL_ICONS = { scissors: ScissorsIcon, stamp: StampIcon, pattern: PatternIcon } as const;

/**
 * The tools and Undo / Redo. A bottom bar on a phone, a left rail on a wide screen or a phone on
 * its side (the style sheet moves it; Undo and Redo then sit at the top left beside the menu).
 * A control with nothing to do dims to 40% but stays focusable, and says so with `aria-disabled`.
 */
export function Bar() {
  const tool = useStore((s) => s.tool);
  const canUndo = useStore(selectCanUndo);
  const canRedo = useStore(selectCanRedo);
  const discarded = useStore((s) => s.discarded);
  const history = useStore((s) => s.history);
  // Straight after "New" with work on the old sheet, Undo brings the old sheet back. A starting
  // shape is a cut, so Undo takes it off too.
  const undoable = canUndo || discarded?.after === history;
  return (
    <nav className="bar" aria-label="Tools">
      <div className="tools">
        {TOOLS.map(({ id, label, ready }) => {
          const Glyph = TOOL_ICONS[id];
          return (
            <button
              key={id}
              type="button"
              className="control tool"
              aria-label={label}
              aria-pressed={tool === id}
              aria-disabled={!ready}
              onClick={() => ready && act().setTool(id)}
            >
              <Glyph />
              <span className="label" aria-hidden="true">
                {label}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          className="control tool"
          aria-label={SURPRISE.label}
          aria-disabled={!SURPRISE.ready}
          onClick={() => SURPRISE.ready && act().surprise()}
        >
          <SurpriseIcon />
          <span className="label" aria-hidden="true">
            {SURPRISE.label}
          </span>
        </button>
      </div>
      <div className="history">
        <button
          type="button"
          className="control tool"
          aria-label="Undo"
          aria-disabled={!undoable}
          onClick={() => undoable && act().undo()}
        >
          <UndoIcon />
          <span className="label" aria-hidden="true">
            Undo
          </span>
        </button>
        <button
          type="button"
          className="control tool"
          aria-label="Redo"
          aria-disabled={!canRedo}
          onClick={() => canRedo && act().redo()}
        >
          <RedoIcon />
          <span className="label" aria-hidden="true">
            Redo
          </span>
        </button>
      </div>
    </nav>
  );
}
