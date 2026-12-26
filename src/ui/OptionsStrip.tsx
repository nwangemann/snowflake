import { useEffect, useRef } from 'react';
import { STAMP_IDS, stampOutline } from '../core/stamps.ts';
import { useStore } from '../state/store.ts';
import { KEYS, SCISSORS_MODES, SPOKEN, TOOLS } from './constants.ts';
import { chosenTool, keepFocus } from './input/keptFocus.ts';
import { holdRowForPull } from './input/trayPull.ts';
import { Segmented } from './Segmented.tsx';
import { speak } from './spoken.ts';
import { letterKey, tip } from './tips.ts';
import { STAMP_NAMES, STAMPS } from './tools/constants.ts';
import type { Decorate } from './tools/decorate.ts';
import type { LatePart } from './tools/lateDecorate.ts';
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

/**
 * The strip for the active tool's options: the scissors' Smooth | Exact switch and a line of
 * guidance, the stamps' tray, the decorations' tiles, the patterns' options. The last two are in
 * Decorate's late part, and show once it is here.
 */
export function OptionsStrip({
  stamp,
  decorate,
  late,
}: {
  stamp: Stamp | null;
  decorate: Decorate | null;
  late: LatePart | null;
}) {
  const tool = useStore((s) => s.tool);
  const mode = useStore((s) => s.scissorsMode);
  const setMode = useStore((s) => s.setScissorsMode);
  const stampId = useStore((s) => s.stampId);
  // Decorate can be chosen before its part has landed: its tiles are then still to come.
  const waiting = (tool === 'decor' || tool === 'pattern') && !late;
  // The strip is not drawn while it is empty, so the wait and its end are said.
  const waited = useRef(false);
  useEffect(() => {
    if (waiting) speak(SPOKEN.waiting);
    else if (waited.current && late) speak(SPOKEN.arrived);
    waited.current = waiting;
  }, [waiting, late]);
  // Another tool's options take the place of these: the focus stays in the strip, on what is chosen.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strip.current;
    if (!box) return;
    return keepFocus(
      box,
      () => box.querySelector<HTMLElement>('[aria-pressed="true"]') ?? chosenTool(),
    );
  }, []);
  // The stamps are pulled out of their row, which also scrolls.
  const tray = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tool === 'stamp' && tray.current) return holdRowForPull(tray.current);
  }, [tool]);
  const hint = TOOLS.find((t) => t.id === tool)?.hint ?? '';
  return (
    <div ref={strip} className="options" role="group" aria-label="Tool options" aria-busy={waiting}>
      <span>{hint}</span>
      {tool === 'stamp' && (
        <div ref={tray} className="stamp-tray" role="group" aria-label="Stamps">
          {STAMP_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="stamp-icon"
              aria-label={STAMP_NAMES[id] ?? id}
              aria-pressed={stampId === id}
              {...tip(STAMP_NAMES[id] ?? id)}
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
      {late && tool === 'decor' && <late.DecorateOptions decorate={decorate} />}
      {late && tool === 'pattern' && <late.PatternOptions />}
      {tool === 'scissors' && (
        <Segmented
          label="Cut style"
          options={SCISSORS_MODES}
          value={mode}
          choose={setMode}
          shortcut={letterKey(KEYS.mode)}
        />
      )}
    </div>
  );
}
