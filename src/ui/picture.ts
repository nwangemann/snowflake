// Save picture (S9.1): the open flake, drawn face-on by the stage, over a freshly painted window
// backdrop at the picture's size, with the flake's name and number in the lower left, and with
// its twin behind it when the twin is on show. The PNG
// goes to the share sheet as a file where the platform can share files, else it is downloaded.

import { flakeSvg } from '../core/drawing.ts';
import type { Region } from '../core/paper.ts';
import type { FoldPlan } from '../core/symmetry.ts';
import { colors, print } from '../design/tokens.ts';
import { DEFAULT_BACKDROP, paintBackdrop, type BackdropState } from '../scene/backdrop.ts';
import { OPEN_SPIN, REVEAL_LOOK, SNAPSHOT } from '../scene/layout.ts';
import { PICTURE } from './constants.ts';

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

/**
 * The picture as a canvas: the backdrop painted as on a screen whose shorter side is
 * SNAPSHOT.shortCss CSS pixels (so its grain and snow keep their size), the flake over it, and
 * "<name> · No. <number>" in `inkSoft`. Null when the stage could not draw.
 */
export function composePicture(
  snapshot: Snapshot,
  size: PictureSize,
  name: string,
  label: string,
  time = 0,
  twin = false,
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
  const text = Math.round(height * PICTURE.textShare);
  const inset = Math.round(Math.min(width, height) * PICTURE.insetShare);
  ctx.font = `${text}px system-ui, sans-serif`;
  ctx.fillStyle = colors.inkSoft;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`${name} · ${label}`, inset, height - inset);
  return canvas;
}

/** The canvas as a PNG, or null when the browser could not make one. */
export function pngOf(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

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

/**
 * Hands a PNG on: to the share sheet as a file where the platform can share files (closing the
 * sheet ends it there), else, or when the sheet fails, as a download named `fileName`.
 */
export async function deliverPicture(
  blob: Blob,
  fileName: string,
  title: string,
): Promise<PictureOutcome> {
  const file = new File([blob], fileName, { type: 'image/png' });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  downloadFile(blob, fileName);
  return 'saved';
}

/** Makes the picture and hands it on. */
export async function savePicture(
  snapshot: Snapshot,
  size: PictureSize,
  name: string,
  label: string,
  twin = false,
): Promise<PictureOutcome> {
  const canvas = composePicture(snapshot, size, name, label, performance.now() / 1000, twin);
  const blob = canvas ? await pngOf(canvas) : null;
  if (!blob) return 'failed';
  return deliverPicture(blob, flakeFileName(name, 'png'), name);
}

/** Save drawing (S9.2): downloads the open flake's outline, an arm straight up, as an SVG file. */
export function saveDrawing(plan: FoldPlan, paper: Region, name: string): void {
  const svg = flakeSvg(plan, paper, OPEN_SPIN, print.ground);
  downloadFile(new Blob([svg], { type: 'image/svg+xml' }), flakeFileName(name, 'svg'));
}
