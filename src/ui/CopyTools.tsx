import { useEffect, useRef } from 'react';
import { makeCopyAway, openCopyAway } from '../state/copyAway.ts';
import { COPY, copyFileName, handedOn, notMade, opened, type CopyLine } from './copyNews.ts';
import { deliverFile, downloadFile } from './picture.ts';

/** Makes the copy and hands it on; what to say of it. */
async function save(): Promise<string> {
  const now = new Date();
  const made = await makeCopyAway(now.getTime());
  if (made.is !== 'made') return notMade(made);
  const name = copyFileName(now);
  const file = new File([made.file], name, { type: made.file.type });
  if (matchMedia(COPY.touch).matches) return handedOn(await deliverFile(file, COPY.title), name);
  downloadFile(file, name);
  return handedOn('saved', name);
}

/**
 * Save a copy, where there is something saved (`canSave`), and Open a copy, with one line under them,
 * read out as it changes. The line is the menu's own (`line`, `say`), so what came of a large copy is
 * still there when the menu was closed meanwhile.
 */
export function CopyTools({
  canSave,
  line,
  say,
}: {
  canSave: boolean;
  line: CopyLine | null;
  say: (line: CopyLine) => void;
}) {
  const chooser = useRef<HTMLInputElement>(null);
  const news = useRef<HTMLParagraphElement>(null);
  const busy = line?.busy ?? false;
  const text = line?.text;
  // On a phone on its side the line is below the end of the panel.
  useEffect(() => {
    if (text) news.current?.scrollIntoView({ block: 'nearest' });
  }, [text]);
  const run = async (doing: string, job: () => Promise<string>, failed: string): Promise<void> => {
    say({ text: doing, busy: true });
    say({ text: await job().catch(() => failed), busy: false });
  };
  return (
    <div className="copy-tools">
      <div className="copy-buttons">
        {canSave && (
          <button
            type="button"
            className="control copy-button"
            // Not `disabled`, which would take the focus away.
            aria-disabled={busy}
            onClick={() => {
              if (!busy) void run(COPY.making, save, notMade({ is: 'failed' }));
            }}
          >
            {COPY.save}
          </button>
        )}
        <button
          type="button"
          className="control copy-button"
          aria-disabled={busy}
          onClick={() => {
            if (!busy) chooser.current?.click();
          }}
        >
          {COPY.open}
        </button>
        <input
          ref={chooser}
          type="file"
          hidden
          accept={COPY.accept}
          onChange={({ currentTarget }) => {
            const file = currentTarget.files?.[0];
            if (!file) return;
            const job = async () => {
              const answer = await openCopyAway(file);
              // Only now, since taking the file off the chooser may let go of it; and the same file
              // can be chosen again.
              currentTarget.value = '';
              return opened(answer);
            };
            void run(COPY.opening, job, opened({ is: 'stopped' }));
          }}
        />
      </div>
      <p ref={news} className="copy-line" role="status">
        {text}
      </p>
    </div>
  );
}
