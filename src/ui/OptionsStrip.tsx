import { useStore } from '../state/store.ts';
import { TOOLS } from './constants.ts';

/** The strip for the active tool's options: a line of guidance until the tools add their own. */
export function OptionsStrip() {
  const tool = useStore((s) => s.tool);
  const hint = TOOLS.find((t) => t.id === tool)?.hint ?? '';
  return (
    <div className="options" role="group" aria-label="Tool options">
      <span>{hint}</span>
    </div>
  );
}
