// The worker a copy of everything saved is made and opened in (`copyAway.ts`): it says that it runs and
// then does one thing. It reads and writes the database itself, so nothing large passes through the
// page, which answers as ever however much is saved. A file is read first and merged when the page says
// so. Whatever goes wrong before that has changed nothing; the merge is one transaction.

import type { FromCopier, ToCopier } from './copyAway.ts';
import { readCopyFile, type OpenedCopy } from './copyFile.ts';
import { makeCopy } from './copyJob.ts';
import { mergeCopy } from './db.ts';

const answer = (message: FromCopier): void => postMessage(message);

let copy: OpenedCopy | null = null;

async function act(asked: ToCopier): Promise<void> {
  if (asked.do === 'make') {
    answer(await makeCopy(asked.notStored, asked.savedAt));
  } else if (asked.do === 'read') {
    const read = await readCopyFile(asked.file);
    if (read.is === 'copy') {
      copy = read;
      const { unread, lacking, newer } = read;
      answer({ is: 'read', unread, lacking, newer });
    } else answer(read);
  } else {
    const merged = copy && (await mergeCopy(copy, asked.deleted));
    answer({
      is: 'merged',
      merged: merged && { came: merged.came, here: merged.here, refused: merged.refused },
    });
  }
}

addEventListener('message', ({ data }: MessageEvent<ToCopier>) => {
  act(data).catch(() => answer({ is: 'broke' }));
});
answer({ is: 'ready' });
