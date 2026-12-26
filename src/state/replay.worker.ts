// The worker a share link is replayed in (`historyAway` in `replay.ts`): it says that it runs, is
// sent one document and answers with the paper after every cut. It never gives up by itself, since it
// cannot look at a clock inside a cut: the page ends it.

import { replayDocument, type FlakeDocument } from '../core/document.ts';
import type { FromWorker } from './replay.ts';

const answer = (message: FromWorker): void => postMessage(message);

addEventListener('message', ({ data }: MessageEvent<FlakeDocument>) => {
  try {
    // In one message, so that a cut that changed nothing still leaves the very same paper.
    answer({ is: 'papers', papers: replayDocument(data).papers });
  } catch {
    answer({ is: 'broken' });
  }
});
answer({ is: 'ready' });
