// The mouse cursor of the scissors: a small pair pointing up and to the left, as an arrow does, with
// its hotspot at the tip of the blades. A dark line round it keeps it clear on white paper.

import { colors } from '../design/tokens.ts';

/** The cursor's side and its hotspot, in CSS pixels, and the widths of its line and its dark edge. */
const CURSOR = { size: 24, tip: 2, line: 1.75, edge: 4 } as const;

/** Two closed blades from the tip to the pivot, and the two handles beyond it. */
const DRAWING =
  "<path d='M2 2 13 10.2 10.2 13z' fill='INK'/><path d='M11.6 11.6 16.4 13.4M11.6 11.6 13.4 16.4'/>" +
  "<circle cx='19' cy='14.4' r='2.7'/><circle cx='14.4' cy='19' r='2.7'/>";

const layer = (color: string, width: number): string =>
  `<g stroke='${color}' stroke-width='${width}'>${DRAWING.replace('INK', color)}</g>`;

const svg =
  `<svg xmlns='http://www.w3.org/2000/svg' width='${CURSOR.size}' height='${CURSOR.size}' ` +
  `viewBox='0 0 24 24' fill='none' stroke-linecap='round' stroke-linejoin='round'>` +
  `${layer(colors.night, CURSOR.edge)}${layer(colors.ink, CURSOR.line)}</svg>`;

/** A CSS `cursor` value; the crosshair stands in where the picture is refused. */
export const SCISSORS_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${CURSOR.tip} ${CURSOR.tip}, crosshair`;
