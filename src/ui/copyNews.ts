// What the menu says of a copy of everything saved, in words: while it is made or opened, and what came
// of it.

import type { MadeCopy } from '../state/copyJob.ts';
import type { CopyOpened } from '../state/copyAway.ts';
import type { PictureOutcome } from './picture.ts';

/** The line under the two buttons. */
export interface CopyLine {
  text: string;
  /** A copy is being made or opened: neither button does anything meanwhile. */
  busy: boolean;
}

export const COPY = {
  save: 'Save a copy',
  open: 'Open a copy',
  making: 'Making the copy…',
  opening: 'Opening the copy…',
  /** What the share sheet calls it. */
  title: 'Saved snowflakes',
  /** The files a chooser offers. Some apps hand a JSON file on as plain text. */
  accept: '.json,application/json,text/plain',
  /** Where a finger is the pointer a file goes to the share sheet; a desktop's has no place to keep it. */
  touch: '(pointer: coarse)',
} as const;

const two = (n: number): string => String(n).padStart(2, '0');

/** The file's name: the day it was made on, where the visitor is. */
export function copyFileName(at: Date): string {
  return `snowflakes-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}.json`;
}

/** What is said when no file was made. */
export const notMade = (made: Exclude<MadeCopy, { is: 'made' }>): string =>
  made.is === 'large'
    ? 'There is more saved here than one file can hold. No copy was made.'
    : 'What is saved here could not be read. No copy was made. Please try again.';

/** What is said once the file has been handed on. */
export const handedOn = (outcome: PictureOutcome, fileName: string): string =>
  ({
    shared: `The copy is called ${fileName}.`,
    saved: `The copy is in your downloads, called ${fileName}.`,
    cancelled: 'No copy was saved.',
    failed: 'The copy could not be saved. Please try again.',
  })[outcome];

const SAFE = 'What is saved here has not changed.';
/** After a merge that did not take place: what was read back, not what ought to be so. */
const HELD = {
  same: SAFE,
  back: 'The browser had dropped what was saved here, and this page has put your snowflakes back.',
  lost: 'What was saved here may be gone too. Make room, and keep this page open: it puts back what it can.',
} as const;
const RELOAD = 'Reload the page, then open it again.';

/** What is said once a file has been opened. */
export function opened(answer: CopyOpened): string {
  switch (answer.is) {
    case 'merged':
      return merged(answer);
    case 'newer':
      return `A newer version of Snowflake made this copy. ${RELOAD} ${SAFE}`;
    case 'large':
      return `This file is too large to open. ${SAFE}`;
    case 'broken':
      return `This file is not a copy of saved snowflakes, or it is damaged. ${SAFE}`;
    case 'failed':
      return `The browser could not read this file. Please choose it again. ${SAFE}`;
    case 'refused':
      return `The copy could not be saved here. The device may be short of room. ${HELD[answer.held]}`;
    case 'stopped':
      return `Opening the copy was cut short. ${answer.held === 'same' ? `${RELOAD} Nothing saved here is lost.` : HELD[answer.held]}`;
  }
}

/** How many came in, were here already and could not be read, and what can be done about the last. */
function merged(answer: Extract<CopyOpened, { is: 'merged' }>): string {
  const { came, here, refused, unread, lacking, newer } = answer;
  const lost = unread - lacking + refused;
  if (came + here + unread + refused === 0) return 'There is nothing in this copy.';
  const counts = [
    ...(came > 0 ? [`${came} came in`] : []),
    ...(here > 0 ? [`${here} ${here === 1 ? 'was' : 'were'} here already`] : []),
    ...(lost > 0 ? [`${lost} could not be read`] : []),
  ];
  return [
    ...(counts.length > 0 ? [`${counts.join(', ')}.`] : []),
    ...(lacking > 0 ? [`${lacking} had undone cuts that could not be read.`] : []),
    ...(newer > 0 ? [`A newer version of Snowflake can read more of it. ${RELOAD}`] : []),
  ].join(' ');
}
