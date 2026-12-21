import { STAMP_IDS, stampOutline } from '../core/stamps.ts';
import type { StrokeMode } from '../core/stroke.ts';
import { useStore } from '../state/store.ts';
import { SCISSORS_MODES, TOOLS } from './constants.ts';
import { PatternOptions } from './PatternOptions.tsx';
import { STAMPS } from './tools/constants.ts';
import type { Stamp } from './tools/stamp.ts';

/** One stamp's outline as a path in the icon's box (the shape's y axis points up, the screen's down). */
function outlinePath(id: (typeof STAMP_IDS)[number]): string {
  const { view, unit } = STAMPS.icon;
  const mid = view / 2;
  const pts = stampOutline(id).map(
    ([x, y]) => `${(mid + x * unit).toFixed(2)} ${(mid - y * unit).toFixed(2)}`,
  );
  return `M${pts.join('L')}Z`;
}

/** The strip for the active tool's options: the scissors' Smooth | Exact switch and a line of guidance. */
export function OptionsStrip({ stamp }: { stamp: Stamp | null }) {
  const tool = useStore((s) => s.tool);
  const mode = useStore((s) => s.scissorsMode);
  const setMode = useStore((s) => s.setScissorsMode);
  const stampId = useStore((s) => s.stampId);
  const hint = TOOLS.find((t) => t.id === tool)?.hint ?? '';
  return (
    <div className="options" role="group" aria-label="Tool options">
      <span>{hint}</span>
      {tool === 'stamp' && (
        <div className="stamp-tray" role="group" aria-label="Stamps">
          {STAMP_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="stamp-icon"
              aria-label={id}
              aria-pressed={stampId === id}
              onPointerDown={(e) => {
                if (stamp) stamp.trayDown(id, e.nativeEvent, e.currentTarget.parentElement!);
              }}
              onClick={(e) => {
                if (e.detail === 0) stamp?.pick(id);
              }}
            >
              <svg
                viewBox={`0 0 ${STAMPS.icon.view} ${STAMPS.icon.view}`}
                width={STAMPS.icon.size}
                height={STAMPS.icon.size}
                fill="none"
                stroke="currentColor"
                strokeWidth={STAMPS.icon.stroke}
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={outlinePath(id)} />
              </svg>
            </button>
          ))}
        </div>
      )}
      {tool === 'pattern' && <PatternOptions />}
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
