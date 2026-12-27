// Draws the pictures the page's head and the web manifest name, from the app itself and from the mark in favicon.svg:
//
//   node scripts/site-pictures.mjs [--out <dir>] [--repository <file>]
//
// - social-card.jpg (1200 × 630): what a pasted link shows. The snowflake below, cut and unfolded
//   by the app, on its night window, beside the opening screen's words.
// - favicon-32.png: the mark, for browsers that take no SVG icon.
// - apple-touch-icon.png (180 × 180): the mark on a full square, whose corners the phone rounds.
// - icon-192.png and icon-512.png: the mark on its tile, for the installed app.
// - icon-maskable-512.png: the mark smaller on a full square, which a phone cuts to its own shape.
//
// They go to `public/` unless `--out` names another folder. `--repository` writes one more picture,
// the snowflake at 1280 × 640, to the file it names: the size a code host shows for a repository.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const GPU_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));

const CARD = { width: 1200, height: 630 };
const REPOSITORY = { width: 1280, height: 640 };
/** How much of the picture's height the snowflake takes, and how far JPEG may go. */
const FLAKE_SHARE = 0.9;
const QUALITY = 0.88;
/**
 * The words on the card, in the app's own faces and sizes that still read when the card is shown a
 * third as large. They stand left of the snowflake, whose middle is `flakeX` across the card.
 */
const WORDS = {
  name: 'Snowflake',
  flakeX: 868,
  left: 72,
  width: 470,
  namePx: 92,
  linePx: 44,
  lineHeight: 1.3,
  gapPx: 22,
};
/** The snowflake is drawn this many times larger and set down smaller, which smooths its edges. */
const FINER = 2;
const FAVICON_PX = 32;
const TOUCH_PX = 180;
/** The sizes Chromium asks of an app that can be installed. */
const APP_PX = [192, 512];
const MASKABLE_PX = 512;
/**
 * How large the mark is on the maskable icon, of its size on the others. Whatever lies outside a
 * circle of four fifths of the icon's width may be cut away.
 */
const MASKABLE_SHARE = 0.85;

/** A closed scissors cut from its corners as x, y pairs in paper units. */
const cut = (...points) => ({ tool: 'scissors', closed: true, points, keep: 0 });

/** The snowflake on the card: six feathered arms round a plate with windows. */
const FLAKE = {
  version: 1,
  n: 6,
  cuts: [
    // Between the arm's tip and its last branch, between the branches, and the bay between two arms.
    cut([0.86, 0.03], [1.1, 0.03], [1.1, 0.5], [1.0, 0.27]),
    cut([0.66, 0.035], [0.8, 0.035], [0.94, 0.28], [1.0, 0.7], [0.7, 0.42], [0.8, 0.28]),
    cut([0.46, 0.04], [0.58, 0.04], [0.69, 0.23], [0.63, 0.34]),
    // The windows of the plate.
    cut([0.2, 0.03], [0.36, 0.03], [0.44, 0.17], [0.34, 0.16]),
  ],
};

const { values } = parseArgs({
  options: { out: { type: 'string', default: PUBLIC }, repository: { type: 'string' } },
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

/** The snowflake open in the app, as somebody who was sent it sees it. */
async function openFlake() {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const address = `http://127.0.0.1:${port}/`;
  await page.goto(address);
  const text = await page.evaluate(
    `import('/src/core/codec.ts').then(({ encode }) => encode(${JSON.stringify(FLAKE)}))`,
  );
  if (!text) throw new Error('the snowflake of the card does not fit in a link');
  await page.goto('about:blank');
  await page.goto(`${address}#f=${text}`);
  await page.waitForFunction(`window.__snow?.store?.getState().mode === 'present'`);
  return page;
}

/** The open snowflake on the night window, with `words` beside it if given, as a JPEG file's bytes. */
async function drawCard(page, { width, height }, words = null) {
  const data = await page.evaluate(`(async () => {
    const { DEFAULT_BACKDROP, paintBackdrop } = await import('/src/scene/backdrop.ts');
    const { REVEAL_LOOK, SNAPSHOT } = await import('/src/scene/layout.ts');
    const { colors, nameType } = await import('/src/design/tokens.ts');
    const { ARRIVAL } = await import('/src/ui/constants.ts');
    const words = ${JSON.stringify(words)};
    const canvas = document.createElement('canvas');
    canvas.width = ${width};
    canvas.height = ${height};
    const ctx = canvas.getContext('2d');
    const scale = ${height} / SNAPSHOT.shortCss;
    ctx.save();
    ctx.scale(scale, scale);
    const night = { ...DEFAULT_BACKDROP, mode: 'window', blend: 1, lampRadius: REVEAL_LOOK.lampRadius };
    paintBackdrop(ctx, ${width} / scale, ${height} / scale, night, 0);
    ctx.restore();
    const flake = window.__snow.stage.snapshot(${width * FINER}, ${height * FINER}, ${FLAKE_SHARE});
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(flake, words ? words.flakeX - ${width / 2} : 0, 0, ${width}, ${height});
    if (words) {
      const face = (size, weight, family) => weight + ' ' + size + 'px ' + family;
      ctx.fillStyle = colors.ink;
      const lineFont = face(words.linePx, 400, 'system-ui, sans-serif');
      ctx.font = lineFont;
      const lines = [''];
      for (const word of ARRIVAL.line.split(' ')) {
        const longer = (lines.at(-1) + ' ' + word).trim();
        if (ctx.measureText(longer).width <= words.width) lines[lines.length - 1] = longer;
        else lines.push(word);
      }
      const step = words.linePx * words.lineHeight;
      let y = (${height} - words.namePx - words.gapPx - step * lines.length) / 2;
      ctx.textBaseline = 'top';
      ctx.font = face(words.namePx, nameType.weight, nameType.family);
      ctx.fillText(words.name, words.left, y);
      y += words.namePx + words.gapPx;
      ctx.font = lineFont;
      for (const line of lines) {
        ctx.fillText(line, words.left, y);
        y += step;
      }
    }
    return canvas.toDataURL('image/jpeg', ${QUALITY});
  })()`);
  return Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
}

/**
 * The mark at a size, as a PNG file's bytes; `square` fills the corners its tile leaves clear, and
 * `share` draws the lines that much smaller about the middle.
 */
async function drawMark(side, square, share = 1) {
  const svg = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8');
  const mark = square ? svg.replace(/ rx="[^"]*"/, '') : svg;
  if (square && mark === svg) throw new Error('favicon.svg: expected a tile with round corners');
  const page = await browser.newPage({ viewport: { width: side, height: side } });
  const lines = `svg > g { transform: scale(${share}); transform-origin: 50% 50% }`;
  await page.setContent(`<style>body { margin: 0 } svg { display: block } ${lines}</style>${mark}`);
  const picture = await page.screenshot({ omitBackground: !square });
  await page.close();
  return picture;
}

function write(file, bytes) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  console.log(`${file} (${Math.ceil(bytes.length / 1000)} kB)`);
}

try {
  const page = await openFlake();
  write(join(out, 'social-card.jpg'), await drawCard(page, CARD, WORDS));
  if (values.repository) write(resolve(values.repository), await drawCard(page, REPOSITORY));
  write(join(out, 'favicon-32.png'), await drawMark(FAVICON_PX, false));
  write(join(out, 'apple-touch-icon.png'), await drawMark(TOUCH_PX, true));
  for (const side of APP_PX) write(join(out, `icon-${side}.png`), await drawMark(side, false));
  const maskable = await drawMark(MASKABLE_PX, true, MASKABLE_SHARE);
  write(join(out, `icon-maskable-${MASKABLE_PX}.png`), maskable);
} finally {
  await browser.close();
  await server.close();
}
