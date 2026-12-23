// How it grew: which of the visitor's cuts the card's row of dots stands for, and which dot a
// cut or a place along the row belongs to. Pure, so the row itself only draws and listens.

/**
 * The cut each dot stands for, counted from 1, for a flake of `cuts` cuts drawn with at most
 * `max` dots: every cut while they fit, else evenly spaced ones from the first to the last.
 */
export function dotCuts(cuts: number, max: number): number[] {
  const dots = Math.max(1, Math.min(cuts, max));
  if (dots === 1) return [cuts];
  return Array.from({ length: dots }, (_, i) => 1 + Math.round((i * (cuts - 1)) / (dots - 1)));
}

/** The dot nearest to a cut: the last one that stands for it or for an earlier cut. */
export function dotOf(cut: number, of: readonly number[]): number {
  let at = 0;
  for (let i = 0; i < of.length; i += 1) if (of[i]! <= cut) at = i;
  return at;
}

/** The cut of the dot nearest to `share` of the way along the row (0 its start, 1 its end). */
export function cutAt(share: number, of: readonly number[]): number {
  const at = Math.floor(share * of.length);
  return of[Math.max(0, Math.min(of.length - 1, at))]!;
}
