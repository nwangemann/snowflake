import type { StrokeMode } from '../core/stroke.ts';
import { useStore } from '../state/store.ts';
import { SCISSORS_MODES, TOOLS } from './constants.ts';

/** The strip for the active tool's options: the scissors' Smooth | Exact switch and a line of guidance. */
export function OptionsStrip() {
  const tool = useStore((s) => s.tool);
  const mode = useStore((s) => s.scissorsMode);
  const setMode = useStore((s) => s.setScissorsMode);
  const hint = TOOLS.find((t) => t.id === tool)?.hint ?? '';
  return (
    <div className="options" role="group" aria-label="Tool options">
      <span>{hint}</span>
      {tool === 'scissors' && (
        <div className="segmented" role="group" aria-label="Cut style">
          {SCISSORS_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="segment"
              aria-pressed={mode === m.id}
              title={`${m.label} (E)`}
              onClick={() => setMode(m.id as StrokeMode)}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
