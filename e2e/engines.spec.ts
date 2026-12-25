import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { probe, surpriseDocuments } from './engines/probe.ts';

// The same paper in every engine. A saved snowflake and a share link hold what was done, not
// the paper, and each browser replays that with its own arithmetic. If one rounded a single
// point the other way, a link would open as a different snowflake under a different name. The
// probe is run here in Node and again inside the browser, and every value has to match.

/** The global the bundled probe is published under in the page. */
const GLOBAL = 'engineProbe';
/** Thousands of replays: slow on a busy machine or a software-rendered runner. */
const PROBE_TIMEOUT_MS = 360_000;

/** The probe and the core it imports as one script a page can run. */
async function bundle(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('./engines/probe.ts', import.meta.url)),
        formats: ['iife'],
        name: GLOBAL,
      },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunk = outputs
    .flatMap((o) => ('output' in o ? o.output : []))
    .find((o) => o.type === 'chunk');
  if (chunk === undefined) throw new Error('the probe did not bundle');
  return chunk.code;
}

test('every paper, name and link is the same here as in Node @papers', async ({ page }) => {
  test.setTimeout(PROBE_TIMEOUT_MS);
  const docs = surpriseDocuments();
  const code = await bundle();

  await page.goto('about:blank');
  await page.addScriptTag({ content: code });
  // The browser and Node work side by side. Node's part holds up everything else in this process,
  // so it begins once the browser is at work.
  await page.evaluate(
    `void (window.probed = new Promise((done) => setTimeout(done)).then(() => ${GLOBAL}.probe(${JSON.stringify(docs)})))`,
  );
  const expected = await probe(docs);
  const got = await page.evaluate<Record<string, string>>('window.probed');

  // Enough was compared, and every link fixture still reads back as its own text.
  const keys = Object.keys(expected);
  expect(keys.length).toBeGreaterThan(docs.length);
  for (const key of keys.filter((k) => k.startsWith('fixture:'))) {
    expect(expected[key], key).toContain('|true|');
  }
  expect(got).toEqual(expected);
});
