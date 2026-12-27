// Makes the file of what a release leaves on a visitor's device, for the test that a later release
// still opens it (e2e/stored.spec.ts):
//
//   npm run build && node scripts/stored-device.mjs --out e2e/stored/<release>.json \
//     --copy e2e/stored/copy-<release>.json [--shots <dir>]
//
// It serves the build, opens it in Chromium and uses it as a visitor does, with the mouse on the
// controls and the paper, until the browser holds one of everything the app can store; then it reads
// the browser's storage and writes it down. Surprise and the clock make every run another file, and
// a file is the record of one release: a file that is there is never written over. A later release
// adds its own beside it. Only while its release is not out yet may a file that proves wrong be made
// again: delete it, and its copy with it, and run the script once more. Once the release is out,
// never.
//
// With `--copy` it then puts what it wrote down into an empty browser, presses Save a copy there and
// keeps that file too, for the test that a later release still opens a copy (`copyFile.test.ts`). The
// two belong together: the test holds the copy to the device it is of.
//
// Two things are arranged, because no visitor can bring them about at will: the saved work of a
// newer release, which this one cannot read and sets aside, and a browser that will not draw a
// picture, neither on the page nor in the worker that draws the missing ones.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { fillDevice, openEmptyPage, paperOf, readDevice } from '../e2e/stored/device.ts';

const GPU_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
/** Milliseconds: between two moves of the mouse, for a change to be saved, for a picture to be drawn. */
const MOVE_MS = 10;
const SAVED_MS = 700;
const DRAWN_MS = 1500;
/** Longer than a tab waits before it takes the paper to be open in another. */
const OTHER_TAB_MS = 2600;
/** A control that has not come by then is not coming. */
const STUCK_MS = 8000;
const STEPS_A_SIDE = 12;

const { values } = parseArgs({
  options: { out: { type: 'string' }, copy: { type: 'string' }, shots: { type: 'string' } },
});
if (!values.out) {
  console.error(
    'usage: node scripts/stored-device.mjs --out <file> [--copy <file>] [--shots <dir>]',
  );
  process.exit(1);
}
const out = resolve(values.out);
const copyOut = values.copy ? resolve(values.copy) : null;
for (const file of [out, copyOut])
  if (file && existsSync(file)) {
    console.error(`${file} is there already: it is the record of a release.`);
    process.exit(1);
  }
if (values.shots) mkdirSync(values.shots, { recursive: true });

/** A port nothing is listening on. */
function freePort() {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });
}

const port = await freePort();
const server = await preview({
  logLevel: 'error',
  preview: { port, strictPort: true, host: '127.0.0.1' },
});
const PLACE = { baseURL: `http://127.0.0.1:${port}`, viewport: { width: 1280, height: 800 } };
const browser = await chromium.launch({ args: GPU_ARGS });

async function press(locator) {
  await locator.scrollIntoViewIfNeeded();
  await locator.click();
}

const said = (text) => console.log(text);
const line = (value) => JSON.stringify(value);

/** The app in one tab, by what a visitor does in it. */
function visitor(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const card = page.locator('.card');
  const menu = page.locator('dialog.menu');
  const wait = (ms) => page.waitForTimeout(ms);
  const mode = (name) =>
    page.waitForFunction(`window.__snow.store.getState().mode === '${name}'`, null, {
      timeout: 30_000,
    });
  const cuts = () => page.evaluate('window.__snow.store.getState().history.doc.cuts.length');
  /** Does `act` and sees that it cut the paper. */
  const cutting = async (act) => {
    const before = await cuts();
    await act();
    await page.waitForFunction(
      `window.__snow.store.getState().history.doc.cuts.length > ${before}`,
      null,
      { timeout: 5000 },
    );
    await wait(SAVED_MS);
  };
  /** Paper points on the screen, from the stage's frame and view. */
  const toScreen = (points) =>
    page.evaluate(`((points) => {
      const { stage } = window.__snow;
      const f = stage.getFrame();
      const v = stage.getView();
      const unit = f.baseHeight / v.zoom / f.height;
      const c = Math.cos(f.angle);
      const s = Math.sin(f.angle);
      return points.map(([x, y]) => [
        f.width / 2 + (x * c - y * s - v.cx) / unit,
        f.height / 2 - (x * s + y * c - v.cy) / unit,
      ]);
    })(${JSON.stringify(points)})`);
  const drag = async (corners) => {
    const path = await toScreen(corners);
    await page.mouse.move(...path[0]);
    await page.mouse.down();
    for (const [i, to] of path.slice(1).entries()) {
      const from = path[i];
      for (let k = 1; k <= STEPS_A_SIDE; k++) {
        const at = (axis) => from[axis] + ((to[axis] - from[axis]) * k) / STEPS_A_SIDE;
        await page.mouse.move(at(0), at(1));
        await wait(MOVE_MS);
      }
    }
    await page.mouse.up();
  };
  const tap = async (point) => {
    const [at] = await toScreen([point]);
    await page.mouse.click(...at);
  };
  const self = {
    page,
    button,
    card,
    menu,
    wait,
    press,
    mode,
    cutting,
    drag,
    tap,
    ready: async () => {
      await page.waitForFunction(
        'window.__snow?.stage && window.__snow.store.getState().restored === true',
      );
      await wait(SAVED_MS);
    },
    open: async () => {
      await page.goto('/?debug');
      await self.ready();
    },
    tool: async (name) => {
      await press(page.locator('.bar').getByRole('button', { name, exact: true }));
      await wait(300);
    },
    snip: async (corners) => {
      await self.tool('Scissors');
      await cutting(() => drag(corners));
    },
    /** Taps a stamp in the tray, which puts it in the middle, shapes it with `keys` and cuts it. */
    stamp: async (id, keys = []) => {
      await self.tool('Stamps');
      await press(page.locator('.stamp-tray').getByRole('button', { name: id, exact: true }));
      await wait(200);
      for (const key of keys) await page.keyboard.press(key);
      await cutting(() => press(button('Cut the stamp')));
    },
    undo: async () => {
      await press(button('Undo'));
      await wait(SAVED_MS);
    },
    start: async (points, shape = 'Plain') => {
      await press(page.locator('.menu-button'));
      await wait(400);
      await press(menu.getByRole('button', { name: shape, exact: true }));
      await press(menu.getByRole('button', { name: new RegExp(`^${points} points`) }));
      await wait(DRAWN_MS);
    },
    /** Presses an entry among the newest saved ones. */
    takeUp: async (name) => {
      await press(page.locator('.menu-button'));
      await wait(400);
      await press(menu.locator('.menu-saved').getByRole('button', { name }).first());
    },
    unfold: async () => {
      await press(button('Unfold'));
      await mode('present');
      await wait(DRAWN_MS);
    },
    keepCutting: async () => {
      await press(card.getByRole('button', { name: 'Keep cutting', exact: true }));
      await mode('cutting');
      await wait(SAVED_MS);
    },
    newSheet: async () => {
      await press(card.getByRole('button', { name: 'New snowflake', exact: true }));
      await mode('cutting');
      await wait(SAVED_MS);
    },
    shot: async (name) => {
      if (values.shots) await page.screenshot({ path: `${values.shots}/${name}.png` });
    },
  };
  return self;
}

/** The saved work of an earlier visit as a newer release would have left it. */
const MAKE_NEWER = `new Promise((resolve, reject) => {
  const request = indexedDB.open('snowflake');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction('work', 'readwrite');
    const store = tx.objectStore('work');
    const current = store.get('current');
    current.onsuccess = () => {
      const { doc, redo } = current.result;
      store.put({ doc: { ...doc, version: doc.version + 1 }, redo }, 'current');
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onabort = () => reject(tx.error);
  };
})`;

/** The browser stops drawing pictures of what is on a canvas, and draws them again. */
const REFUSE_PICTURES = `(() => {
  const canvas = HTMLCanvasElement.prototype;
  window.drawsPictures ??= canvas.toBlob;
  canvas.toBlob = (done) => done(null);
})()`;
const ALLOW_PICTURES = `HTMLCanvasElement.prototype.toBlob = window.drawsPictures`;

/** The worker that draws the pictures saved snowflakes lack, which would fill in those refused above. */
const DRAWER = '**/shelfPicture.worker-*.js';

const INITIALS = 'Zoë';

const RIM = [
  [0.75, -0.05],
  [0.97, 0.22],
];
const NOTCH = [
  [0.42, -0.05],
  [0.5, 0.1],
  [0.58, -0.05],
];
const ACROSS = [
  [0.7, -0.08],
  [0.5, 0.62],
];
const LOOP = [
  [0.6, 0.2],
  [0.68, 0.17],
  [0.72, 0.24],
  [0.64, 0.29],
  [0.6, 0.2],
];

async function makeEverything(context) {
  await context.route(DRAWER, (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(STUCK_MS);
  page.on('pageerror', (error) => console.error(`page error: ${error.message}`));
  const me = visitor(page);

  // Work this release cannot read is on the table: the first cut sets it aside.
  await me.open();
  await me.snip(NOTCH);
  await openEmptyPage(page);
  await page.evaluate(MAKE_NEWER);
  await me.open();

  // The first snowflake: an open cut, a closed one, a stamp turned and stretched. Then the same one
  // at eight points, kept from the dial.
  await me.snip(RIM);
  await me.snip(LOOP);
  await me.stamp('Five-pointed star', [']', ']', '.', '-', '-']);
  await me.unfold();
  await me.press(me.card.locator('.card-more summary'));
  await me.press(me.card.locator('.card-dial').getByRole('button', { name: '8 points' }));
  await me.wait(DRAWN_MS);
  await me.press(me.card.getByRole('button', { name: 'Save this one', exact: true }));
  await me.wait(DRAWN_MS);
  await me.shot('1-kept-order');
  await me.newSheet();
  said('the first, and an order of it');

  // The next two are saved without a picture, which is most of what a snowflake takes to store.
  await page.evaluate(REFUSE_PICTURES);

  // The second, on a round sheet: an exact cut, and two patches of a pattern.
  await me.start(5, 'Round');
  await me.tool('Scissors');
  await me.press(me.button('Exact'));
  await page.keyboard.press('m');
  await me.snip(RIM);
  await me.tool('Decorate');
  await me.press(me.button('Fills'));
  await me.press(me.button('Paint a patch'));
  await me.press(me.button('spirals'));
  await me.press(me.button('Square'));
  await me.tap([0.65, 0.12]);
  await me.wait(500);
  await me.tap([0.38, 0.15]);
  await me.wait(300);
  await me.cutting(() => me.press(me.button('Cut the pattern')));
  await me.unfold();
  await me.shot('2-pattern');
  await me.newSheet();
  said('one with a pattern');

  // The third, by Surprise on a pointed sheet.
  await me.start(8, 'Pointed');
  for (let i = 0; i < 4; i++) {
    await me.cutting(() => me.press(me.button('Surprise')));
    await me.wait(SAVED_MS);
  }
  await me.unfold();
  await me.shot('3-surprise');
  await me.newSheet();
  said('one by Surprise');

  await page.evaluate(ALLOW_PICTURES);

  // The fourth: a window, a set of decorations, a fill, a border brushed on in one place; and rays
  // from the card.
  await me.start(6, 'Plain');
  await me.stamp('circle');
  await me.tool('Decorate');
  await me.press(me.button('Folk'));
  await me.wait(300);
  await me.cutting(() => me.press(me.button('Keep the decoration')));
  await me.press(me.button('Fills'));
  await me.press(me.button('Graded fill'));
  await me.wait(300);
  await me.cutting(() => me.press(me.button('Keep the decoration')));
  await me.press(me.button('Edges'));
  await me.press(me.button('Scallops'));
  await me.wait(300);
  await me.press(me.button('Just here'));
  await me.drag([
    [0.86, 0.1],
    [0.84, 0.3],
  ]);
  await me.wait(500);
  await me.shot('4-brushed');
  await me.cutting(() => me.press(me.button('Keep the decoration')));
  await me.unfold();
  await me.press(me.card.getByRole('button', { name: 'Share', exact: true }));
  await me.wait(300);
  const link = await page.evaluate('navigator.clipboard.readText()');
  await me.press(me.card.locator('.card-more summary'));
  await me.press(me.card.locator('.card-try').getByRole('button', { name: 'Rays', exact: true }));
  await me.wait(500);
  await me.press(me.card.getByRole('button', { name: 'Keep it', exact: true }));
  await me.card.getByRole('textbox', { name: 'Initials', exact: true }).fill(INITIALS);
  await me.wait(DRAWN_MS);
  await me.shot('4-decorated');
  await me.newSheet();
  said('a decorated one');

  // The fifth, without a picture again: one cut on twelve points.
  await page.evaluate(REFUSE_PICTURES);
  await me.start(12, 'Plain');
  await me.snip(RIM);
  await me.unfold();
  await me.newSheet();
  said('one of one cut');

  // A flake opened from its link leaves nothing: Make your own goes back to the sheet that was there.
  const before = JSON.stringify(await readDevice(page));
  await page.goto(`/?debug${new URL(link).hash}`);
  await me.ready();
  await me.mode('present');
  await me.wait(DRAWN_MS);
  await me.shot('5-link');
  await me.press(me.card.getByRole('button', { name: 'Make your own', exact: true }));
  await me.mode('cutting');
  await me.wait(DRAWN_MS);
  if (JSON.stringify(await readDevice(page)) !== before) throw new Error('the link left something');
  said('one from a link: nothing stored');

  // Three papers put away folded: one as it was cut, with the other piece kept, and two with a cut
  // undone.
  await me.start(4, 'Plain');
  await me.snip(NOTCH);
  await me.snip(ACROSS);
  await me.press(me.button('Keep the other piece'));
  await me.wait(SAVED_MS);
  await me.start(5, 'Round');
  await me.snip(RIM);
  await me.stamp('heart');
  await me.undo();
  await me.start(8, 'Plain');
  await me.snip(RIM);
  await me.snip(NOTCH);
  await me.undo();
  await me.start(6, 'Plain');
  await me.shot('6-folded');
  said('three folded papers');

  // The page in a second tab: the newest folded paper is unfolded there, with its undone cut.
  const other = visitor(await context.newPage());
  await other.open();
  await other.wait(OTHER_TAB_MS);
  await other.takeUp(/^Folded paper/);
  await other.mode('cutting');
  await other.page.evaluate(REFUSE_PICTURES);
  await other.unfold();
  await other.newSheet();
  // The last one is deleted: the highest number given stays.
  await other.start(6, 'Plain');
  await other.snip(NOTCH);
  await other.unfold();
  const last = await other.card.locator('.card-name').textContent();
  await other.newSheet();
  await other.takeUp(last);
  await other.mode('present');
  await other.press(other.card.getByRole('button', { name: 'Delete', exact: true }));
  await other.mode('cutting');
  await other.wait(SAVED_MS);
  // A paper is left half cut.
  await other.start(5, 'Pointed');
  await other.snip(NOTCH);
  await other.shot('7-second-tab');
  await other.page.close();
  said('a second tab');

  // The paper on the table, with undone cuts.
  await page.bringToFront();
  await me.snip(RIM);
  await me.snip(LOOP);
  await me.stamp('drop', ['[', '[']);
  await me.tool('Decorate');
  await me.press(me.button('Borders'));
  await me.press(me.button('Eyelets'));
  await me.wait(300);
  await me.cutting(() => me.press(me.button('Keep the decoration')));
  await me.snip(NOTCH);
  await me.snip([
    [0.2, -0.05],
    [0.25, 0.05],
    [0.3, -0.05],
  ]);
  await me.undo();
  await me.undo();
  await me.wait(DRAWN_MS);
  await me.shot('8-table');
  await page.close();
}

/** The paper of the work and of every record, as this release makes it, each in a browser of its own. */
async function papersOf(device) {
  const papers = {};
  for (const id of ['table', ...device.flakes.map((flake) => flake.id)]) {
    const context = await browser.newContext(PLACE);
    const page = await context.newPage();
    const me = visitor(page);
    await openEmptyPage(page);
    await fillDevice(page, device);
    await me.open();
    if (id !== 'table') await page.evaluate(`window.__snow.store.getState().openFlake('${id}')`);
    papers[id] = await paperOf(page);
    await context.close();
  }
  return papers;
}

/** The file Save a copy gives on this device. */
async function copyOf(device) {
  const context = await browser.newContext(PLACE);
  const page = await context.newPage();
  const me = visitor(page);
  await openEmptyPage(page);
  await fillDevice(page, device);
  await me.open();
  await me.press(page.locator('.menu-button'));
  await me.press(me.button('See all'));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    me.press(me.button('Save a copy')),
  ]);
  const text = readFileSync(await download.path(), 'utf8');
  await context.close();
  return text;
}

try {
  const context = await browser.newContext({
    ...PLACE,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await makeEverything(context).catch(async (error) => {
    if (values.shots)
      for (const [i, page] of context.pages().entries())
        await page.screenshot({ path: `${values.shots}/stopped-${i}.png` });
    throw error;
  });
  const empty = await context.newPage();
  await openEmptyPage(empty);
  const device = await readDevice(empty);
  await empty.close();
  const papers = await papersOf(device);
  // One line a record, so the file can be read and stays small.
  const text = `{
"database": ${line(device.database)},
"settings": ${line(device.settings)},
"work": {
${Object.entries(device.work)
  .map(([key, value]) => `${line(key)}: ${line(value)}`)
  .join(',\n')}
},
"flakes": [
${device.flakes.map(line).join(',\n')}
],
"papers": ${line(papers)}
}
`;
  const copy = copyOut && (await copyOf(device));
  writeFileSync(out, text);
  console.log(`${out}: ${(text.length / 1024).toFixed(0)} KB`);
  if (copy) {
    writeFileSync(copyOut, copy);
    console.log(`${copyOut}: ${(copy.length / 1024).toFixed(0)} KB`);
  }
} finally {
  await browser.close();
  await server.close();
}
