// Draws the pictures the README shows, by using the app as a visitor does:
//
//   node scripts/readme-pictures.mjs [--out <dir>]
//
// - cutting.jpg: the folded paper with cuts in it, and a stroke of the scissors under way.
// - snowflake.jpg: the same paper unfolded, with its card.
// - phone.jpg: the same snowflake on a phone.
//
// They go to `docs/images/` unless `--out` names another folder.

import { mkdirSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const GPU_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const QUALITY = 86;
/** The card's words set in and the camera settles within this many milliseconds. */
const SETTLE_MS = 2500;

const scissors = (...points) => ({ tool: 'scissors', closed: true, points, keep: 0 });
const stamp = (id, x, y, size, rotation = 0) => ({
  tool: 'stamp',
  placement: { stamp: id, x, y, size, stretch: 1, rotation },
  keep: 0,
});

/** The cuts of the snowflake, in paper units. */
const CUTS = [
  scissors([0.86, 0.03], [1.1, 0.03], [1.1, 0.5], [1.0, 0.27]),
  scissors([0.66, 0.035], [0.8, 0.035], [0.94, 0.28], [1.0, 0.7], [0.7, 0.42], [0.8, 0.28]),
  scissors([0.46, 0.04], [0.58, 0.04], [0.69, 0.23], [0.63, 0.34]),
  stamp('heart', 0.3, 0.08, 0.1, Math.PI / 2),
];
/** The stroke under way: a closed loop round this point, with these radii. */
const LOOP = { x: 0.47, y: 0.18, rx: 0.05, ry: 0.03, tilt: 0.52, steps: 40 };

const { values } = parseArgs({
  options: {
    out: {
      type: 'string',
      default: fileURLToPath(new URL('../docs/images', import.meta.url)),
    },
  },
});
const out = resolve(values.out);
mkdirSync(out, { recursive: true });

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
const browser = await chromium.launch({ args: GPU_ARGS });

/** The app with these cuts made. */
async function openCut(viewport, cuts) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/?debug`);
  await page.waitForFunction(
    `window.__snow?.stage && window.__snow.store.getState().ready && window.__snow.store.getState().restored`,
  );
  await page.evaluate(`{
    const { store } = window.__snow;
    for (const cut of ${JSON.stringify(cuts)}) store.getState().commitCut(cut);
  }`);
  return page;
}

async function shoot(page, name) {
  await page.waitForTimeout(SETTLE_MS);
  await page.screenshot({
    path: join(out, name),
    type: 'jpeg',
    quality: QUALITY,
    scale: name === 'phone.jpg' ? 'device' : 'css',
  });
  console.log(join(out, name));
}

async function unfold(page) {
  await page.getByRole('button', { name: 'Unfold', exact: true }).click();
  await page.waitForFunction(`window.__snow.store.getState().mode === 'present'`);
}

/** The scissors part way round a loop. */
async function startStroke(page) {
  const { x, y, rx, ry, tilt, steps } = LOOP;
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const turn = (i / steps) * 2 * Math.PI;
    const [u, v] = [rx * Math.cos(turn), ry * Math.sin(turn)];
    return [
      x + u * Math.cos(tilt) - v * Math.sin(tilt),
      y + u * Math.sin(tilt) + v * Math.cos(tilt),
    ];
  });
  const path = await page.evaluate(`(async () => {
    const { paperToScreen } = await import('/src/scene/view.ts');
    const { stage } = window.__snow;
    return ${JSON.stringify(points)}.map((p) => paperToScreen(stage.getFrame(), stage.getView(), p));
  })()`);
  await page.mouse.move(...path[0]);
  await page.mouse.down();
  for (const at of path.slice(1)) await page.mouse.move(...at);
}

try {
  const desktop = await openCut(DESKTOP, CUTS);
  await startStroke(desktop);
  await shoot(desktop, 'cutting.jpg');
  await desktop.mouse.up();
  const cuts = await desktop.evaluate('window.__snow.store.getState().history.doc.cuts');
  await unfold(desktop);
  await shoot(desktop, 'snowflake.jpg');
  const phone = await openCut(PHONE, cuts);
  await unfold(phone);
  await shoot(phone, 'phone.jpg');
} finally {
  await browser.close();
  await server.close();
}
