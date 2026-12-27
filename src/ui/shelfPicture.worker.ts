// The worker that draws pictures of saved papers that have none (`shelfPictures.ts`): it says that it
// runs, is sent one document at a time, replays it and answers with the picture's bytes. All of the
// work is in here, the drawing too, so the page is never held. It never gives up by itself, since it
// cannot look at a clock inside a cut: the page ends it.

import { replayDocument } from '../core/document.ts';
import { SHELF } from './constants.ts';
import { drawFolded, drawOpen } from './shelfPicture.ts';
import type { FromDrawer, ToDrawer } from './shelfPictures.ts';

const answer = (message: FromDrawer, transfer: Transferable[] = []): void =>
  postMessage(message, { transfer });

/** A square canvas and what draws on it. */
function canvasOf(side: number): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] {
  const canvas = new OffscreenCanvas(side, side);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2D canvas');
  return [canvas, ctx];
}

async function draw({ doc, folded }: ToDrawer): Promise<void> {
  const { plan, papers } = replayDocument(doc);
  const paper = papers.at(-1)!;
  const [canvas, ctx] = canvasOf(SHELF.thumb);
  if (folded) drawFolded(ctx, plan, paper);
  else {
    const [large, onLarge] = canvasOf(SHELF.render);
    drawOpen(onLarge, plan, paper);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(large, 0, 0, SHELF.thumb, SHELF.thumb);
  }
  const thumb = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  answer({ is: 'drawn', thumb }, [thumb]);
}

addEventListener('message', ({ data }: MessageEvent<ToDrawer>) => {
  draw(data).catch(() => answer({ is: 'drawn', thumb: null }));
});
answer({ is: 'ready' });
