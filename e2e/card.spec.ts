import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { decode } from '../src/core/codec.ts';
import type { FlakeDocument } from '../src/core/document.ts';
import { flakeSvg } from '../src/core/drawing.ts';
import { currentPaper, historyFromDocument } from '../src/core/history.ts';
import { nameOf } from '../src/core/naming.ts';
import { toRings, unfold as unfoldPaper, type Region } from '../src/core/paper.ts';
import {
  act,
  button,
  card,
  commit,
  copied,
  DESKTOP,
  docOf,
  inMode,
  openApp,
  PHONE,
  read,
  stampAt,
  toast,
  unfold,
  whenSaved,
  withoutShareSheet,
} from './app.ts';

// The card that comes with the open flake: what it says and offers at three sizes, the dots and the
// points dial, and the files it gives. Reduced motion shortens the reveal, which `reveal.spec.ts`
// measures.

test.use({ contextOptions: { reducedMotion: 'reduce' } });

/** Five cuts, each a window of its own. */
const CUTS = [
  stampAt('circle', 0.25, 0.07, 0.05),
  stampAt('circle', 0.42, 0.11, 0.07),
  stampAt('heart', 0.6, 0.12, 0.08),
  stampAt('circle', 0.62, 0.28, 0.05),
  stampAt('circle', 0.8, 0.2, 0.08),
];

/** Opens the page and unfolds a sheet of six points with those cuts. */
async function openFlake(page: Page): Promise<{ errors: string[]; doc: FlakeDocument }> {
  await withoutShareSheet(page);
  const errors = await openApp(page);
  for (const cut of CUTS) await commit(page, cut);
  const doc = await docOf(page);
  await unfold(page);
  await expect(card(page)).toHaveAttribute('data-open', 'true');
  return { errors, doc };
}

const playWithIt = async (page: Page): Promise<void> => {
  await card(page).locator('.card-more > summary').click();
  // The other orders are worked out one after another.
  await expect
    .poll(() => read(page, 's.orders?.of === s.history && Object.keys(s.orders.made).length'))
    .toBe(4);
};
const saveThisOne = (page: Page): Locator => button(card(page), 'Save this one');
const message = (page: Page): Locator => page.locator('.share-message[data-shown="true"]');
const shownStep = (page: Page): Promise<number | null> => read(page, 's.step');

/** Turns the dial, and gives the document then on show. */
async function dialTo(page: Page, n: number): Promise<FlakeDocument> {
  await button(card(page), `${n} points`).click();
  await expect.poll(() => read(page, '(s.variant ?? s.history).doc.n')).toBe(n);
  return read(page, '(s.variant ?? s.history).doc');
}

async function expectNamed(page: Page, doc: FlakeDocument): Promise<void> {
  const { name, label } = nameOf(doc);
  await expect(card(page).locator('.card-name')).toHaveText(name);
  await expect(card(page).locator('.card-number')).toHaveText(label);
}

/** The document in the link that was copied last. */
async function copiedDoc(page: Page): Promise<FlakeDocument | null> {
  const link = new URL((await copied(page)).at(-1)!);
  expect(link.origin + link.pathname).toBe(new URL('./', page.url()).href);
  return decode(link.hash.replace(/^#f=/, ''));
}

/** `snowflake-quiet-pine` for "Quiet Pine". */
const fileOf = (doc: FlakeDocument): string =>
  `snowflake-${nameOf(doc)
    .name.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}`;

async function fileFrom(page: Page, press: () => Promise<unknown>): Promise<Download> {
  const [file] = await Promise.all([page.waitForEvent('download'), press()]);
  return file;
}

/** The flake fills this share of half a picture's shorter side. */
const PICTURE_FILL = 0.78;

/** Whether a point lies inside a region's outlines, by the even-odd rule. */
function insideOf(region: Region): (x: number, y: number) => boolean {
  const rings = toRings(region).map((ring) => {
    const heights = ring.map(([, y]) => y);
    return { ring, low: Math.min(...heights), high: Math.max(...heights) };
  });
  return (x, y) => {
    let inside = false;
    for (const { ring, low, high } of rings) {
      if (y < low || y > high) continue;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[i]!;
        const [bx, by] = ring[j]!;
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
    }
    return inside;
  };
}

/** How much of the flake's paper is bright in a picture of it, and how much of its holes is dark. */
async function lookAt(page: Page, file: Download, doc: FlakeDocument) {
  const history = historyFromDocument(doc);
  const isOnSheet = insideOf(unfoldPaper(history.plan, history.papers[0]!));
  const isOnFlake = insideOf(unfoldPaper(history.plan, currentPaper(history)));
  // Points on a grid whose neighbors are the same, so that they are clear of every edge, where the
  // picture's shading and rounding do not reach. What is dark round the sheet is not a hole.
  const step = 0.012;
  const reach = 80;
  const across = Array.from({ length: 2 * reach + 1 }, (_, i) => (i - reach) * step);
  const grid = across.map((x) =>
    across.map((y) => (isOnSheet(x, y) ? (isOnFlake(x, y) ? 'paper' : 'hole') : 'outside')),
  );
  const points = across.flatMap((x, i) =>
    across.flatMap((y, j) => {
      const what = grid[i]![j]!;
      const around = [grid[i - 1]?.[j], grid[i + 1]?.[j], grid[i]![j - 1], grid[i]![j + 1]];
      if (what === 'outside' || around.some((next) => next !== what)) return [];
      // In a picture an arm points straight up.
      return [{ x: -y, y: -x, paper: what === 'paper' }];
    }),
  );
  expect(points.filter(({ paper }) => !paper).length).toBeGreaterThan(40);
  const base64 = (await readFile(await file.path())).toString('base64');
  return page.evaluate<{
    width: number;
    height: number;
    paper: number;
    holes: number;
  }>(`(async () => {
    const points = ${JSON.stringify(points)};
    const image = new Image();
    image.src = 'data:image/png;base64,${base64}';
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const at = canvas.getContext('2d');
    at.drawImage(image, 0, 0);
    const { data } = at.getImageData(0, 0, width, height);
    const reach = (Math.min(width, height) / 2) * ${PICTURE_FILL};
    const share = (paper, asked) => {
      const all = points.filter((p) => p.paper === paper);
      const good = all.filter((p) => {
        const i = 4 * (Math.round(height / 2 + p.y * reach) * width + Math.round(width / 2 + p.x * reach));
        return asked((data[i] + data[i + 1] + data[i + 2]) / 3);
      });
      return good.length / all.length;
    };
    return { width, height, paper: share(true, (v) => v > 150), holes: share(false, (v) => v < 120) };
  })()`);
}

async function expectPictureOf(
  page: Page,
  file: Download,
  doc: FlakeDocument,
  size: { width: number; height: number },
): Promise<void> {
  expect(file.suggestedFilename()).toBe(`${fileOf(doc)}.png`);
  const { paper, holes, ...is } = await lookAt(page, file, doc);
  expect(is).toEqual(size);
  expect(paper).toBeGreaterThan(0.98);
  // The snow of the window falls in the holes.
  expect(holes).toBeGreaterThan(0.9);
}

const SIZES = {
  desktop: DESKTOP,
  phone: PHONE,
  'phone on its side': { width: 844, height: 390 },
};

for (const [size, viewport] of Object.entries(SIZES))
  test.describe(size, () => {
    test.use({ viewport });

    test('the card names the flake, offers its actions and opens Play with it', async ({
      page,
    }) => {
      const { errors, doc } = await openFlake(page);
      await expectNamed(page, doc);
      const here = card(page);
      await expect(here.locator('.card-over')).toHaveText('Your first snowflake');
      await expect(here.locator('.card-date')).toContainText(String(new Date().getFullYear()));
      await expect(here.locator('.card-facts')).toContainText('6 points · 5 cuts');
      await expect(here.locator('.card-line')).toHaveText(/\w/);
      await expect(here.locator('.card-actions .card-tile')).toHaveText([
        'Save picture',
        'Share',
        'Keep cutting',
        'New snowflake',
      ]);
      await expect(here.locator('.card-tile[data-primary="true"]')).toHaveText('Save picture');
      await expect(button(here, 'Keep cutting')).toBeFocused();
      await expect(page.locator('dialog[open]')).toHaveCount(0);

      // The card has come to rest, whole on the screen, and leaves the middle of the flake clear.
      await expect(here).toHaveCSS('transform', /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
      const box = (await here.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
      if (size === 'phone') expect(box.height).toBeLessThanOrEqual(viewport.height * 0.4 + 1);
      const middle = await page.evaluate<{ x: number; y: number }>(
        '(({ x, y }) => ({ x, y }))(window.__snow.stage.openCentre())',
      );
      const under =
        middle.x > box.x &&
        middle.x < box.x + box.width &&
        middle.y > box.y &&
        middle.y < box.y + box.height;
      expect(under).toBe(false);

      // Put away and brought back, by the keys.
      await button(here, 'Hide card').press('Enter');
      await expect(here).toHaveAttribute('data-open', 'false');
      await expect(button(page, 'Show card')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(here).toHaveAttribute('data-open', 'true');
      await expect(button(here, 'Keep cutting')).toBeFocused();

      // With reduced motion it comes and goes at once.
      await expect(here).toHaveCSS('transition-duration', '0s');
      await button(here, 'Hide card').click();
      await expect(here).toHaveAttribute('data-open', 'false');
      await expect(here).toHaveCSS('transition-duration', '0s');
      await page.locator('.card-reopen').click();
      await expect(here).toHaveAttribute('data-open', 'true');

      // By a drag: down on its top, up on the small handle, and one too short that is let go still.
      const drag = async (on: Locator, dy: number) => {
        const at = (await on.boundingBox())!;
        const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + dy / 2);
        await page.mouse.move(x, y + dy);
        await page.waitForTimeout(300);
        await page.mouse.up();
      };
      const handle = page.locator('.card-reopen');
      await expect(here).toHaveCSS('transform', /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
      await drag(button(here, 'Hide card'), 90);
      await expect(here).toHaveAttribute('data-open', 'false');
      await expect(handle).toHaveCSS('opacity', '1');
      await drag(handle, -30);
      await expect(handle).toHaveAttribute('data-dragging', 'false');
      await expect(here).toHaveAttribute('data-open', 'false');
      await expect(handle).toHaveCSS('transform', 'none');
      await drag(handle, -90);
      await expect(here).toHaveAttribute('data-open', 'true');
      await expect(button(here, 'Keep cutting')).toBeFocused();

      await playWithIt(page);
      await expect(here.locator('.card-dial .points-tile')).toHaveCount(5);
      await expect(button(here, '6 points')).toHaveAttribute('aria-pressed', 'true');
      await expect(saveThisOne(page)).toHaveAttribute('aria-disabled', 'true');
      await expect(here.getByRole('switch', { name: 'Twin' })).toHaveAttribute(
        'aria-checked',
        'false',
      );
      for (const name of ['Save wallpaper', 'Print template', 'Save drawing (SVG)'])
        await expect(button(here, name)).toHaveCount(1);
      // Each control can be brought into view, is large enough for a finger, and holds its words.
      const wrong = await page.evaluate(`(() => {
        const body = document.querySelector('.card-body');
        const wrong = [];
        for (const one of body.querySelectorAll('.card-tile, .card-dial button, .card-row')) {
          one.scrollIntoView({ block: 'nearest' });
          const at = one.getBoundingClientRect();
          const room = body.getBoundingClientRect();
          const name = one.getAttribute('aria-label') ?? one.textContent;
          if (at.width < 44 || at.height < 44) wrong.push(name + ' is small');
          if (at.left < room.left - 1 || at.right > room.right + 1) wrong.push(name + ' is cut off');
          if (at.top < room.top - 1 || at.bottom > room.bottom + 1) wrong.push(name + ' is out of view');
          if (one.scrollWidth > one.clientWidth + 1) wrong.push(name + ' holds too much');
        }
        return wrong;
      })()`);
      expect(wrong).toEqual([]);
      await expect(here.locator('.card-name')).toBeInViewport({ ratio: 1 });
      expect(errors).toEqual([]);
    });
  });

test.describe('on a wide screen', () => {
  test.use({ viewport: DESKTOP });

  test('with an earlier step on show, the picture and the link are the finished flake', async ({
    page,
  }) => {
    const { errors, doc } = await openFlake(page);
    await whenSaved(page);
    const dots = card(page).getByRole('slider', { name: 'How it grew' });
    await expect(dots).toHaveAttribute('aria-valuemax', '5');
    await expect(dots).toHaveAttribute('aria-valuenow', '5');
    await expect(dots.locator('.card-step[data-made="true"]')).toHaveCount(5);

    await dots.focus();
    for (const [key, step] of [
      ['ArrowLeft', 4],
      ['ArrowLeft', 3],
      ['ArrowRight', 4],
      ['Home', 1],
      ['Escape', null],
      ['Home', 1],
      ['End', null],
    ] as const) {
      await page.keyboard.press(key);
      await expect.poll(() => shownStep(page), key).toBe(step);
      await expect(dots).toHaveAttribute('aria-valuenow', String(step ?? 5));
      await expect(dots.locator('.card-step[data-made="true"]')).toHaveCount(step ?? 5);
    }
    // The mouse shows a step where it comes to rest, and leaving shows the flake finished.
    const third = (await dots.locator('.card-step').nth(2).boundingBox())!;
    await page.mouse.move(third.x + third.width / 2, third.y + third.height / 2);
    await expect.poll(() => shownStep(page)).toBe(3);
    await expect(dots).toHaveAttribute('aria-valuetext', 'after cut 3 of 5');
    await expectNamed(page, doc);
    await page.mouse.move(300, 300);
    await expect.poll(() => shownStep(page)).toBe(null);

    // A press by script moves neither the mouse nor the focus, so the step is still on show at it.
    const pressAtStepOne = async (name: string): Promise<void> => {
      await dots.focus();
      await page.keyboard.press('Home');
      await expect.poll(() => shownStep(page)).toBe(1);
      await button(card(page), name).dispatchEvent('click');
    };
    const file = await fileFrom(page, () => pressAtStepOne('Save picture'));
    await expectPictureOf(page, file, doc, { width: 2048, height: 2048 });
    await pressAtStepOne('Share');
    await expect(message(page)).toHaveText('Link copied');
    expect(await copiedDoc(page)).toEqual(doc);

    await pressAtStepOne('Keep cutting');
    await inMode(page, 'cutting');
    expect(await shownStep(page)).toBe(null);
    expect(await docOf(page)).toEqual(doc);
    expect(errors).toEqual([]);
  });

  test('a print template that cannot be fetched says so, then says to load the page again', async ({
    page,
  }) => {
    await page.route(/\/cardPart-[^/]*\.js/, (route) => route.abort());
    await page.addInitScript('window.printed = 0; window.print = () => { window.printed += 1; };');
    await openFlake(page);
    await playWithIt(page);
    const press = () => button(card(page), 'Print template').click();
    await press();
    await expect(message(page)).toHaveText('The template did not load. Try it again.');
    await press();
    await expect(message(page)).toHaveText('Reload the page to get the template.');
    expect(await page.evaluate('window.printed')).toBe(0);
  });

  test('Save this one makes the kept order the paper, and Undo brings the first one back', async ({
    page,
  }) => {
    const { errors, doc } = await openFlake(page);
    await expect.poll(() => read(page, 's.shelf.filter((f) => f.thumb).length')).toBe(1);
    await playWithIt(page);
    for (const n of [4, 8, 12, 6]) {
      const shown = await dialTo(page, n);
      await expectNamed(page, shown);
      expect(await docOf(page)).toEqual(doc);
      await expect(button(card(page), `${n} points`)).toHaveAttribute('aria-pressed', 'true');
      await expect(saveThisOne(page)).toHaveAttribute('aria-disabled', String(n === 6));
    }
    // An order that is only looked at is saved nowhere.
    expect(await read(page, 's.shelf.length')).toBe(1);

    const kept = await dialTo(page, 12);
    await expectNamed(page, kept);
    // Storage as it is at the moment "Saved." is said.
    await page.evaluate(`(() => {
      const spot = document.querySelector('.share-message');
      const look = new MutationObserver(() => {
        if (spot.dataset.shown !== 'true' || window.__atSaved) return;
        window.__atSaved = new Promise((resolve) => {
          const open = indexedDB.open('snowflake');
          open.onsuccess = () => {
            const all = open.result.transaction('flakes').objectStore('flakes').getAll();
            all.onsuccess = () => {
              open.result.close();
              resolve({
                said: spot.textContent,
                points: all.result.filter((f) => f.thumb).map((f) => f.doc.n).sort((a, b) => a - b),
              });
            };
          };
        });
      });
      look.observe(spot, { attributes: true, childList: true, characterData: true, subtree: true });
    })()`);
    await saveThisOne(page).click();
    await expect(message(page)).toHaveText('Saved.');
    expect(await page.evaluate('window.__atSaved')).toEqual({ said: 'Saved.', points: [6, 12] });
    expect(await read(page, '[s.mode, s.variant]')).toEqual(['present', null]);
    expect(await docOf(page)).toEqual(kept);
    await expectNamed(page, kept);
    await expect(card(page).locator('.card-over')).toHaveText('Your first snowflake');
    await expect(saveThisOne(page)).toHaveAttribute('aria-disabled', 'true');
    await whenSaved(page);

    await button(card(page), 'Keep cutting').click();
    await inMode(page, 'cutting');
    expect(await docOf(page)).toEqual(kept);
    await expect(toast(page)).toContainText('Now cutting the 12-point one.');
    await button(toast(page), 'Undo').click();
    await expect.poll(() => docOf(page)).toEqual(doc);
    await expect(toast(page)).toHaveCount(0);
    await whenSaved(page);
    // Both stay saved, neither of them as a folded paper.
    const saved = await read<{ doc: FlakeDocument; folded?: true }[]>(
      page,
      's.shelf.map(({ doc, folded }) => ({ doc, folded }))',
    );
    expect(saved.filter(({ folded }) => folded)).toEqual([]);
    expect(saved.map((flake) => flake.doc)).toHaveLength(2);
    expect(saved.map((flake) => flake.doc)).toEqual(expect.arrayContaining([doc, kept]));
    expect(errors).toEqual([]);
  });

  test('the card gives a picture, a wallpaper and a drawing of the flake on show', async ({
    page,
  }) => {
    const { errors, doc } = await openFlake(page);
    const press = (name: string) => () => button(card(page), name).click();
    await expectPictureOf(page, await fileFrom(page, press('Save picture')), doc, {
      width: 2048,
      height: 2048,
    });
    await playWithIt(page);
    // Another order on the dial is the one that is drawn.
    const eight = await dialTo(page, 8);
    await expectPictureOf(page, await fileFrom(page, press('Save wallpaper')), eight, {
      width: 1290,
      height: 2796,
    });
    const drawing = await fileFrom(page, press('Save drawing (SVG)'));
    expect(drawing.suggestedFilename()).toBe(`${fileOf(eight)}.svg`);
    const history = historyFromDocument(eight);
    // An arm of the drawing points straight up, as in the pictures.
    expect(await readFile(await drawing.path(), 'utf8')).toBe(
      flakeSvg(history.plan, currentPaper(history), Math.PI / 2, '#FFFFFF'),
    );
    await button(card(page), 'Share').click();
    await expect(message(page)).toHaveText('Link copied');
    expect(await copiedDoc(page)).toEqual(eight);
    await act(page, 'keepCutting()');
    expect(errors).toEqual([]);
  });

  test('initials typed on the card are kept, and end the label of a saved picture', async ({
    page,
  }) => {
    const { errors, doc } = await openFlake(page);
    const { name, label } = nameOf(doc);
    // What a picture's label is set in, piece by piece.
    await page.evaluate(`(() => {
      window.__set = '';
      const { fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
        window.__set += text;
        return fillText.call(this, text, ...rest);
      };
    })()`);
    const labelOf = async (press: string): Promise<string> => {
      await page.evaluate(`window.__set = ''`);
      const file = await fileFrom(page, () => button(card(page), press).click());
      expect(file.suggestedFilename()).toBe(`${fileOf(doc)}.png`);
      return page.evaluate<string>('window.__set');
    };
    const plain = name + label.toUpperCase();
    expect(await labelOf('Save picture')).toBe(plain);

    await playWithIt(page);
    const field = card(page).getByRole('textbox', { name: 'Initials' });
    await expect(field).toHaveValue('');
    // Letters that are keys of the app elsewhere (sound, unfold) are only letters here.
    const sound = await page.evaluate(`localStorage.getItem('snowflake.sound')`);
    await field.click();
    await page.keyboard.type('m uRst');
    await expect(field).toHaveValue('muR');
    expect(await read(page, 's.mode')).toBe('present');
    expect(await page.evaluate(`localStorage.getItem('snowflake.sound')`)).toBe(sound);
    await page.keyboard.press('Enter');
    await expect(field).not.toBeFocused();
    expect(await labelOf('Save picture')).toBe(`${plain} · muR`);
    expect(await labelOf('Save wallpaper')).toBe(`${plain} · muR`);
    // They are on the pictures alone.
    await button(card(page), 'Share').click();
    await expect(message(page)).toHaveText('Link copied');
    expect(await copiedDoc(page)).toEqual(doc);

    await field.fill('אבגד');
    await expect(field).toHaveValue('אבג');
    expect(await labelOf('Save picture')).toBe(`${plain} · אבג`);
    // The group shut and opened again shows what is kept.
    await card(page).locator('.card-more > summary').click();
    await expect(field).toHaveCount(0);
    await card(page).locator('.card-more > summary').click();
    await expect(field).toHaveValue('אבג');

    await field.fill('');
    expect(await page.evaluate(`localStorage.getItem('snowflake.initials')`)).toBe(null);
    expect(await labelOf('Save picture')).toBe(plain);
    expect(errors).toEqual([]);
  });
});
