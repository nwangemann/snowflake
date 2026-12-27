import { useId, useState } from 'react';
import { INITIALS } from './constants.ts';
import { InitialsIcon } from './icons.tsx';
import { keepInitials, keptInitials, tidyInitials } from './initials.ts';

/**
 * The row of the card's group with the initials for saved pictures: a name, a line under it and a
 * short field at its end. What is typed is kept at once. While a letter is still being composed
 * (accents, Chinese, Korean) the field leaves it alone, and tidies it when it is there.
 */
export function InitialsField() {
  const id = useId();
  const [typed, setTyped] = useState(keptInitials);
  const take = (text: string, composing: boolean) => {
    keepInitials(text);
    setTyped(composing ? text : tidyInitials(text));
  };
  return (
    <label className="card-button card-row card-initials" htmlFor={id}>
      <InitialsIcon />
      <span className="card-row-words">
        <span id={`${id}-label`}>{INITIALS.label}</span>
        <span id={`${id}-line`} className="card-row-line">
          {INITIALS.line}
        </span>
      </span>
      <input
        id={id}
        type="text"
        dir="auto"
        value={typed}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-line`}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        onChange={(event) =>
          take(event.target.value, (event.nativeEvent as InputEvent).isComposing === true)
        }
        onCompositionEnd={(event) => take(event.currentTarget.value, false)}
        onKeyDown={(event) => {
          // Enter puts a phone's keyboard away, unless it is choosing what is being composed.
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
        }}
      />
    </label>
  );
}
