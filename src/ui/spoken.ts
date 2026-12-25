// What a screen reader is told of the work itself, which is otherwise only drawn and heard: a cut,
// a stroke that cut nothing, Undo and Redo, the open snowflake's name. One line at a time, read by
// `Spoken.tsx`; the messages people can see speak for themselves (`Messages.tsx`).

/** The last line said. `id` tells two of the same words apart. */
export interface Line {
  id: number;
  text: string;
}

let line: Line = { id: 0, text: '' };
const listeners = new Set<() => void>();

export function speak(text: string): void {
  line = { id: line.id + 1, text };
  for (const listener of listeners) listener();
}

export const spokenLine = (): Line => line;

export const onSpoken = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
