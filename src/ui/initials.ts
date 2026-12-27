// The initials on a saved picture: what the visitor types is tidied to a few letters of any script,
// and kept on the device for the next picture. They go nowhere but on the pictures.

import { INITIALS_KEY } from '../state/constants.ts';
import { INITIALS } from './constants.ts';

/** Something with a shape of its own: not a space, a control or a mark without its letter. */
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** Marks past the ones a real letter carries, which would pile up out of the line. */
const EXTRA_MARKS = new RegExp(`(\\p{M}{${INITIALS.marks}})\\p{M}+`, 'gu');

/**
 * A letter as a reader counts it, for a browser that cannot split them: a flag's pair, or a sign
 * with its marks and skin tone and whatever is joined to it.
 */
const JOINED =
  /\p{RI}{2}|\P{M}[\p{M}\p{Emoji_Modifier}\u200c]*(?:\u200d\P{M}[\p{M}\p{Emoji_Modifier}\u200c]*)*/gu;

/** The text as the letters a reader counts. */
export function lettersOf(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') return text.match(JOINED) ?? [];
  const parts = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text);
  return Array.from(parts, ({ segment }) => segment);
}

/** The first few letters of what was typed, as typed, without its spaces and controls. */
export function tidyInitials(text: string): string {
  return lettersOf(text.slice(0, INITIALS.read).normalize('NFC').replace(EXTRA_MARKS, '$1'))
    .filter((letter) => VISIBLE.test(letter))
    .slice(0, INITIALS.letters)
    .map((letter) => [...letter].slice(0, INITIALS.points).join(''))
    .join('');
}

/** What storage would not take, which then holds until the page closes. */
let unkept: string | null = null;

/** The initials kept on this device, or none. */
export function keptInitials(): string {
  if (unkept !== null) return unkept;
  try {
    return tidyInitials(localStorage.getItem(INITIALS_KEY) ?? '');
  } catch {
    return '';
  }
}

/** Keeps the initials for this and every later picture; none leaves nothing behind. */
export function keepInitials(text: string): void {
  const initials = tidyInitials(text);
  try {
    if (initials) localStorage.setItem(INITIALS_KEY, initials);
    else localStorage.removeItem(INITIALS_KEY);
    unkept = null;
  } catch {
    unkept = initials;
  }
}
