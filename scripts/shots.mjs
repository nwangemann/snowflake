// Screenshots of the app at several sizes, for looking at what is drawn.
//
//   node scripts/shots.mjs --out <dir> [--url <query>] [--do <module>] [--sizes 1280x800,390x844,844x390]
//
// Starts Vite's dev server on a free port, opens headless Chromium on the GPU,
// loads the app (with `--url`, e.g. `?fixture=6`, appended), waits for the
// stage on the `window.__snow` handle and two frames, optionally runs the default export of
// `--do <module>` as `async (page, size) => {}`, and writes one PNG per size.
// Sizes under 900 px wide are shot at device pixel ratio 2, as a phone shows them.

import { mkdirSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const NAMES = { '1280x800': 'desktop', '390x844': 'phone', '844x390': 'landscape' };
const PHONE_MAX_WIDTH = 900;
const GPU_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    url: { type: 'string', default: '' },
    do: { type: 'string' },
    sizes: { type: 'string', default: '1280x800,390x844,844x390' },
  },
});
if (!values.out) {
  console.error(
    'usage: node scripts/shots.mjs --out <dir> [--url <query>] [--do <module>] [--sizes WxH,...]',
  );
  process.exit(1);
}

const sizes = values.sizes.split(',').map((s) => {
  const [width, height] = s.split('x').map(Number);
  if (!width || !height) throw new Error(`bad size: ${s}`);
  return { width, height, name: NAMES[s] ?? s };
});

const action = values.do
  ? (await import(pathToFileURL(resolve(values.do)).href)).default
  : undefined;

/** A port nothing is listening on. */
function freePort() {
  return new Promise((done, fail) => {
    const probe = createNetServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });
}

const port = await freePort();
const server = await createServer({
  logLevel: 'error',
  server: { port, strictPort: true, host: '127.0.0.1' },
});
await server.listen();
const base = `http://127.0.0.1:${port}/`;

const browser = await chromium.launch({ args: GPU_ARGS });
const out = resolve(values.out);
mkdirSync(out, { recursive: true });

try {
  for (const size of sizes) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.width < PHONE_MAX_WIDTH ? 2 : 1,
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => console.error(`[${size.name}] ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') console.error(`[${size.name}] ${message.text()}`);
    });
    await page.goto(base + values.url);
    await page.waitForFunction('window.__snow?.stage !== undefined');
    await page.evaluate(
      'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))',
    );
    if (action) await action(page, size);
    const file = `${out}/${size.name}.png`;
    await page.screenshot({ path: file });
    console.log(file);
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
