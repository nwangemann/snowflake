import { tip, type Shortcut } from './tips.ts';

/** A two-position switch: one thumb that slides under the chosen half (the style sheet moves it). */
export function Segmented<Id extends string>({
  label,
  options,
  value,
  choose,
  shortcut,
}: {
  label: string;
  options: readonly { id: Id; label: string }[];
  value: Id;
  choose: (id: Id) => void;
  /** The key that flips the switch. */
  shortcut?: Shortcut;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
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
          {option.label}
        </button>
      ))}
    </div>
  );
}
