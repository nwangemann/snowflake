// "For this one" (S18.5): three decorations picked for the sheet as it is, leading the strip. A
// rim still plain is offered a border, windows an echo, a calm middle a graded fill; a sheet
// already full of cuts is offered the lightest styles first. A border's unit and the edge
// treatment follow the sheet's palette (the stamps Surprise keeps to on it), so what is offered
// matches what is there.
//
// This file only orders what could be offered. The tool tries each on the paper in that order
// and keeps the first three that cut enough to be worth offering.

import { DECOR_STYLE, type DecorStyle, type Place, type TrueEdges } from '../../core/decor.ts';
import type { CutSource } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { currentPaper } from '../../core/history.ts';
import { regionArea, sheetRegion } from '../../core/paper.ts';
import { userCuts } from '../../core/shapes.ts';
import { STAMP_IDS, type StampId } from '../../core/stamps.ts';
import type { Palette } from '../../core/surprise/palette.ts';
import { DECORATE, decorName } from './constants.ts';
import { rowStamp, shelfStyles } from './decorTile.ts';

/** One decoration offered for the sheet: a style, where it goes, and a row's stamp. */
export interface Suggestion {
  readonly style: DecorStyle;
  readonly where: Place;
  readonly stamp?: StampId;
}

/** What a suggestion is called: its style, and where it goes when that is not the rim. */
export const suggestionName = (s: Suggestion): string =>
  `${decorName(s.style)}${s.where === 'windows' ? DECORATE.suggest.roundWindows : ''}`;

export const sameSuggestion = (a: Suggestion, b: Suggestion): boolean =>
  a.style === b.style && a.where === b.where && a.stamp === b.stamp;

/** The cuts made on the sheet after its starting shape. */
export const ownCuts = (h: History): readonly CutSource[] =>
  h.doc.cuts.slice(h.doc.cuts.length - userCuts(h.doc));

/** How a sheet's palette is drawn from its cuts: Surprise's own way. */
export type PaletteOf = (cuts: readonly CutSource[], random: () => number) => Palette;

let arriving: Promise<PaletteOf> | null = null;

/**
 * Fetches the part of Surprise that draws a sheet's palette (it loads late, with the rest of
 * Surprise) and hands it to `then` when it is here. Until then a sheet's palette is the stamps
 * cut on it and the one chosen in the stamps' tray.
 */
export function loadPalette(then: (paletteOf: PaletteOf) => void): void {
  arriving ??= import('./surprise.ts').then((late) => late.surprisePalette);
  arriving.then(then, () => {
    arriving = null;
  });
}

/** The stamps the sheet keeps to: the first is a border's unit. */
export function sheetStamps(
  h: History,
  tray: StampId,
  paletteOf: PaletteOf | null,
): readonly StampId[] {
  const cuts = ownCuts(h);
  if (paletteOf) return paletteOf(cuts, Math.random).stamps;
  const stamps: StampId[] = [];
  for (const cut of cuts)
    if (cut.tool === 'stamp' && !stamps.includes(cut.placement.stamp))
      stamps.push(cut.placement.stamp);
  const own = rowStamp(tray);
  return stamps.includes(own) ? stamps : [...stamps, own];
}

const at = (style: DecorStyle, where: Place = DECOR_STYLE[style].places[0]!): Suggestion => ({
  style,
  where,
});

/**
 * Everything that could be offered on this sheet, the most fitting first. Nothing is offered
 * twice, nor a style the sheet already wears at that place, nor a second edge treatment.
 */
export function suggestionPool(
  h: History,
  edges: TrueEdges,
  stamps: readonly StampId[],
): Suggestion[] {
  const cuts = ownCuts(h);
  const plan = h.plan;
  const left = regionArea(currentPaper(h)) / regionArea(sheetRegion(plan));
  const { busy } = DECORATE.suggest;
  const full = cuts.length >= busy.cuts || left < busy.left;
  const windows = edges.windows.length > 0;
  // A plain circle as a row's unit would be Beads again.
  const unit = rowStamp(stamps[0] ?? STAMP_IDS[0]);
  const row: Suggestion = { style: 'stamps', where: 'rim', stamp: unit };
  const trims = shelfStyles('edges');
  const trim: Suggestion = {
    style: trims[STAMP_IDS.indexOf(stamps[1] ?? unit) % trims.length] ?? 'scallops',
    where: 'rim',
  };
  const first: Suggestion[] = full
    ? [at('stitches'), at('rays'), at('rings'), at('beads', 'windows')]
    : windows
      ? [at('echo', 'windows'), row, at('graded'), at('beads', 'windows')]
      : [row, trim, at('graded')];
  const rest: Suggestion[] = [
    at('beads'),
    at('echo'),
    at('graded'),
    at('rings'),
    row,
    at('rays'),
    at('eyelets'),
    trim,
    at('stitches'),
    at('teardrops'),
    at('leaves'),
    at('ladder'),
  ];
  const worn = cuts.flatMap((cut) => (cut.tool === 'decor' ? [cut.spec] : []));
  const edged = worn.some((spec) => DECOR_STYLE[spec.style].shelf === 'edges');
  const pool: Suggestion[] = [];
  for (const s of [...first, ...rest]) {
    if (pool.some((p) => p.style === s.style)) continue;
    if (s.where === 'windows' && !windows) continue;
    if (edged && DECOR_STYLE[s.style].shelf === 'edges') continue;
    if (worn.some((spec) => spec.style === s.style && spec.where === s.where)) continue;
    pool.push(s);
  }
  return pool;
}
