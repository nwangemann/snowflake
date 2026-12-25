// Which controls a key is typed into. The app's letter keys, Undo and the zoom keys stay out of
// those, and only those: a slider or a switch types nothing, so they go on working beside one.

const WORDLESS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** True where a key press is typing: a field for words, a list to choose from, editable text. */
export const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLInputElement
    ? !WORDLESS.has(target.type)
    : target instanceof HTMLElement &&
      (target.isContentEditable || ['TEXTAREA', 'SELECT'].includes(target.tagName));

/** True where an arrow key moves the control itself: a slider, a dial or a field. */
export const takesArrows = (target: EventTarget | null): boolean =>
  target instanceof HTMLInputElement ||
  isTextField(target) ||
  (target instanceof HTMLElement && target.getAttribute('role') === 'slider');
