// Save picture: the open flake, drawn face-on by the stage, over a freshly painted window
// backdrop at the picture's size, with the flake's label in the lower left (its name in the
// display serif and its catalog line in small capitals, as on the card, and the visitor's initials after it), and with its twin behind
// it when the twin is on show. The PNG goes to the share sheet as a file where the platform can
// share files, else it is downloaded.

import { flakeSvg } from '../core/drawing.ts';
import type { Region } from '../core/paper.ts';
import type { FoldPlan } from '../core/symmetry.ts';
import { colors, nameType, print } from '../design/tokens.ts';
import { DEFAULT_BACKDROP, paintBackdrop, type BackdropState } from '../scene/backdrop.ts';
import { OPEN_SPIN, REVEAL_LOOK, SNAPSHOT } from '../scene/layout.ts';
import type { StoredPicture } from '../state/db.ts';
import { INITIALS, PICTURE } from './constants.ts';
import { lettersOf } from './initials.ts';

/** Which picture: the square one, or the phone wallpaper. */
export type PictureSize = 'square' | 'wallpaper';

/**
 * Draws the open flake alone on a clear ground at a size, with its twin behind it when `twin`
 * says so (the stage's `snapshot`).
 */
export type Snapshot = (
  width: number,
  height: number,
  fill?: number,
  twin?: boolean,
) => HTMLCanvasElement | null;

/** The window backdrop the picture is painted on: the window at full blend, its snow still. */
const WINDOW_BACKDROP: BackdropState = {
  ...DEFAULT_BACKDROP,
  mode: 'window',
  blend: 1,
  lampRadius: REVEAL_LOOK.lampRadius,
};

/** `snowflake-quiet-pine.png` for "Quiet Pine". */
export function flakeFileName(name: string, extension: 'png' | 'svg'): string {
  const kebab = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${PICTURE.filePrefix}${kebab || 'flake'}.${extension}`;
}

/** The interface face, as the page sets it. */
const INTERFACE_FACE = 'system-ui, sans-serif';

/** The width of `text` with `tracking` pixels after each letter but the last. */
function trackedWidth(ctx: CanvasRenderingContext2D, text: string, tracking: number): number {
  return ctx.measureText(text).width + tracking * Math.max(0, text.length - 1);
}

/** Draws `text` from `x` letter by letter, `tracking` pixels apart (canvas letter spacing is new). */
function fillTracked(
  ctx: CanvasRenderingContext2D,
  text: Iterable<string>,
  x: number,
  y: number,
  tracking: number,
): void {
  let at = x;
  for (const letter of text) {
    ctx.fillText(letter, at, y);
    at += ctx.measureText(letter).width + tracking;
  }
}

/** Scripts whose letters stand alone from left to right, and so can be set apart. */
const SET_APART = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}\p{N}.]+$/u;

/**
 * The initials as they are set in the catalog line's type: their pieces (one a letter, or the whole
 * where letters join or run from the right), their size and their width.
 */
function setInitials(ctx: CanvasRenderingContext2D, initials: string, px: number) {
  const { tracking } = PICTURE.label;
  const pieces = SET_APART.test(initials) ? lettersOf(initials) : [initials];
  ctx.font = `${px}px ${INTERFACE_FACE}`;
  const sizes = pieces.map((piece) => ctx.measureText(piece));
  const wide =
    sizes.reduce((sum, { width }) => sum + width, 0) + px * tracking * (pieces.length - 1);
  const tall = Math.max(...sizes.map((size) => size.actualBoundingBoxAscent));
  const deep = Math.max(...sizes.map((size) => size.actualBoundingBoxDescent));
  const shrink = Math.min(
    1,
    (INITIALS.wide * px) / Math.max(wide, 1),
    (INITIALS.tall * px) / Math.max(tall, 1),
    (INITIALS.deep * px) / Math.max(deep, 1),
  );
  return { pieces, px: px * shrink, width: wide * shrink };
}

/**
 * The label in the lower left of a picture: the name in the display serif, in the paper's white,
 * and the catalog line ("NO. 48,213": capitals, since a canvas has no small capitals everywhere)
 * in `inkSoft`, under the name or after it as `PICTURE.label` says for the size. The visitor's
 * initials, if any, end the catalog line, as they were typed.
 */
function drawLabel(
  ctx: CanvasRenderingContext2D,
  size: PictureSize,
  name: string,
  label: string,
  initials: string,
): void {
  const { width, height } = PICTURE[size];
  const { nameWeight, tracking, leading, gap } = PICTURE.label;
  const { nameShare, catalogShare, under, lift } = PICTURE.label[size];
  const inset = Math.round(Math.min(width, height) * PICTURE.insetShare);
  const catalog = label.toUpperCase() + (initials && INITIALS.before);
  const fonts = (shrink: number) => {
    const namePx = height * nameShare * shrink;
    const catalogPx = height * catalogShare * shrink;
    return {
      namePx,
      catalogPx,
      name: `${nameWeight} ${namePx}px ${nameType.family}`,
      catalog: `${catalogPx}px ${INTERFACE_FACE}`,
    };
  };
  const measure = (shrink: number) => {
    const type = fonts(shrink);
    ctx.font = type.name;
    const nameWidth = ctx.measureText(name).width;
    ctx.font = type.catalog;
    const lineWidth = trackedWidth(ctx, catalog, type.catalogPx * tracking);
    const signed = initials ? setInitials(ctx, initials, type.catalogPx) : null;
    const signedAt = lineWidth + type.catalogPx * tracking;
    const catalogWidth = signed ? signedAt + signed.width : lineWidth;
    const across = under
      ? Math.max(nameWidth, catalogWidth)
      : nameWidth + type.namePx * gap + catalogWidth;
    return { type, nameWidth, across, signed, signedAt };
  };
  const room = width - 2 * inset;
  const full = measure(1);
  const { type, nameWidth, signed, signedAt } =
    full.across > room ? measure(room / full.across) : full;
  const base = height - inset - Math.round(height * lift);
  ctx.textBaseline = 'alphabetic';
  ctx.font = type.name;
  ctx.fillStyle = colors.paper;
  ctx.fillText(name, inset, under ? base - type.catalogPx * leading : base);
  ctx.font = type.catalog;
  ctx.fillStyle = colors.inkSoft;
  const start = under ? inset : inset + nameWidth + type.namePx * gap;
  fillTracked(ctx, catalog, start, base, type.catalogPx * tracking);
  if (!signed) return;
  ctx.font = `${signed.px}px ${INTERFACE_FACE}`;
  fillTracked(ctx, signed.pieces, start + signedAt, base, signed.px * tracking);
}

/**
 * The picture as a canvas: the backdrop painted as on a screen whose shorter side is
 * SNAPSHOT.shortCss CSS pixels (so its grain and snow keep their size), the flake over it, and
 * its label (`drawLabel`) with the visitor's `initials`. Null when the stage could not draw.
 */
export function composePicture(
  snapshot: Snapshot,
  size: PictureSize,
  name: string,
  label: string,
  time = 0,
  twin = false,
  initials = '',
): HTMLCanvasElement | null {
  const { width, height } = PICTURE[size];
  const flake = snapshot(width, height, undefined, twin);
  if (!flake) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const scale = Math.min(width, height) / SNAPSHOT.shortCss;
  ctx.save();
  ctx.scale(scale, scale);
  paintBackdrop(ctx, width / scale, height / scale, WINDOW_BACKDROP, time);
  ctx.restore();
  ctx.drawImage(flake, 0, 0);
  drawLabel(ctx, size, name, label, initials);
  return canvas;
}

/** The canvas as a PNG, or null when the browser could not make one. */
export function pngOf(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/** The canvas as a PNG file's bytes, which is how a picture is stored; null when there is none. */
export const pngBytesOf = async (canvas: HTMLCanvasElement): Promise<ArrayBuffer | null> =>
  (await pngOf(canvas))?.arrayBuffer() ?? null;

/** A stored picture as a file to draw. It needs no type: the browser reads it from the bytes. */
export const pictureFile = (stored: StoredPicture): Blob =>
  stored instanceof Blob ? stored : new Blob([stored]);

/** What became of a picture: shared, downloaded, the share sheet closed, or none was made. */
export type PictureOutcome = 'shared' | 'saved' | 'cancelled' | 'failed';

/** Downloads a file named `fileName`. */
export function downloadFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has its own copy once it starts; the address is let go a moment later.
  setTimeout(() => URL.revokeObjectURL(url), PICTURE.revokeMs);
}

/** Hands a PNG on (`deliverFile`). */
export const deliverPicture = (
  blob: Blob,
  fileName: string,
  title: string,
): Promise<PictureOutcome> => deliverFile(new File([blob], fileName, { type: 'image/png' }), title);

/**
 * Hands a file on: to the share sheet where the platform can share such files (closing the sheet
 * ends it there), else, or when the sheet fails, as a download under the file's name.
 */
export async function deliverFile(file: File, title: string): Promise<PictureOutcome> {
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  downloadFile(file, file.name);
  return 'saved';
}

/** Makes the picture and hands it on. */
export async function savePicture(
  snapshot: Snapshot,
  size: PictureSize,
  name: string,
  label: string,
  twin = false,
  initials = '',
): Promise<PictureOutcome> {
  const time = performance.now() / 1000;
  const canvas = composePicture(snapshot, size, name, label, time, twin, initials);
  const blob = canvas ? await pngOf(canvas) : null;
  if (!blob) return 'failed';
  return deliverPicture(blob, flakeFileName(name, 'png'), name);
}

/** Save drawing: downloads the open flake's outline, an arm straight up, as an SVG file. */
export function saveDrawing(plan: FoldPlan, paper: Region, name: string): void {
  const svg = flakeSvg(plan, paper, OPEN_SPIN, print.ground);
  downloadFile(new Blob([svg], { type: 'image/svg+xml' }), flakeFileName(name, 'svg'));
}
