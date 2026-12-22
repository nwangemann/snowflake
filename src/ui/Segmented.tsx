import type { CSSProperties, ReactNode } from 'react';
import { tip, type Shortcut } from './tips.ts';

/** A switch of two or more positions: one thumb slides under the chosen one (the style sheet moves it). */
export function Segmented<Id extends string>({
  label,
  options,
  value,
  choose,
  shortcut,
}: {
  label: string;
  /** `glyph` stands before the label. */
  options: readonly { id: Id; label: string; glyph?: ReactNode }[];
  value: Id;
  choose: (id: Id) => void;
  /** The key that flips the switch. */
  shortcut?: Shortcut;
}) {
  const places = {
    '--places': options.length,
    '--place': options.findIndex((option) => option.id === value),
  } as CSSProperties;
  return (
    <div className="segmented" role="group" aria-label={label} style={places}>
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className="segment"
          aria-pressed={value === option.id}
          {...(shortcut && tip(option.label, shortcut))}
          onClick={() => choose(option.id)}
        >
          {option.glyph}
          {option.label}
        </button>
      ))}
    </div>
  );
}
