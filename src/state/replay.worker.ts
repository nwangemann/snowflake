// The worker a share link is read and replayed in (`linkAway` in `replay.ts`): it says that it runs, is
// sent the text of one link and answers with why it is refused, or with its document and the paper
// after every cut. It never gives up by itself, since it cannot look at a clock inside a cut: the page
// ends it.

import { decodeLink } from '../core/codec.ts';
import { replayDocument } from '../core/document.ts';
import { OPEN_REPLAY } from './constants.ts';
import type { FromWorker, ToWorker } from './replay.ts';

const answer = (message: FromWorker): void => postMessage(message);

async function read({ text, open }: ToWorker): Promise<void> {
  const { doc, refused } = await decodeLink(text);
  if (!doc) {
    answer({ is: 'refused', refused });
    return;
  }
  const { version, n, cuts } = doc;
  answer({ is: 'sound', version, n });
  if (!open) return;
  // A link can hold a million points, and the page unpacks a message in one go.
  for (let i = 0; i < cuts.length; i += OPEN_REPLAY.partCuts) {
    answer({ is: 'cuts', cuts: cuts.slice(i, i + OPEN_REPLAY.partCuts) });
  }
  // In one message, so that a cut that changed nothing still leaves the very same paper.
  answer({ is: 'papers', papers: replayDocument(doc).papers });
}

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  read(data).catch(() => answer({ is: 'broken' }));
});
answer({ is: 'ready' });
