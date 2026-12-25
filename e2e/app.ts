import { expect, type Locator, type Page } from '@playwright/test';
import type { CutSource, FlakeDocument } from '../src/core/document.ts';
import type { History } from '../src/core/history.ts';
import type { Region } from '../src/core/paper.ts';
import type { StampId } from '../src/core/stamps.ts';
import type { SymmetryOrder, Vec2 } from '../src/core/symmetry.ts';
import { paperToScreen, unitPerPixel, type View, type ViewFrame } from '../src/scene/view.ts';

// What the tests that make snowflakes share: opening the page, pressing on the paper where a point of
// it is on the screen, and reading what is on the table. The page is opened with `?debug`, whose
// handle (`window.__snow`) is how the state is read; what a visitor would press is pressed.

export const DESKTOP = { width: 1280, height: 800 };
export const PHONE = { width: 390, height: 844 };

/** Until the page has read what is saved, and its stage draws. */
export async function whenOpen(page: Page): Promise<void> {
  await page.waitForFunction(
    'window.__snow?.stage && window.__snow.store.getState().ready && window.__snow.store.getState().restored',
  );
}

/** Opens the page as a first visit, and collects what goes wrong in it. */
export async function openApp(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('/?debug');
  await whenOpen(page);
  return errors;
}

/** Reads the state: `what` is JavaScript in which `s` is the store's state. */
export const read = <T>(page: Page, what: string): Promise<T> =>
  page.evaluate<T>(`((s) => (${what}))(window.__snow.store.getState())`);

/** Calls one of the store's actions, for what a test needs on the table and does not itself test. */
export const act = (page: Page, call: string): Promise<unknown> =>
  page.evaluate(`(async (s) => { await s.${call}; })(window.__snow.store.getState())`);

export const cutsOf = (page: Page): Promise<CutSource[]> => read(page, 's.history.doc.cuts');
export const cutCount = (page: Page): Promise<number> => read(page, 's.history.doc.cuts.length');
export const redoCount = (page: Page): Promise<number> => read(page, 's.history.redo.length');
export const docOf = (page: Page): Promise<FlakeDocument> => read(page, 's.history.doc');
export const historyOf = (page: Page): Promise<History> => read(page, 's.history');
/** The paper on the table. */
export const paperNow = (page: Page): Promise<Region> => read(page, 's.history.papers.at(-1)');

export const commit = (page: Page, cut: CutSource): Promise<unknown> =>
  act(page, `commitCut(${JSON.stringify(cut)})`);

/** A window in the paper, or a bite out of its edge: a stamp cut at a point of it. */
export const stampAt = (stamp: StampId, x: number, y: number, size: number): CutSource => ({
  tool: 'stamp',
  placement: { stamp, x, y, size, stretch: 1, rotation: 0 },
  keep: 0,
});

/** Puts another sheet on the table, and takes the offer to have the one before back away. */
export async function freshSheet(page: Page, n: SymmetryOrder = 6): Promise<void> {
  await act(page, `startNew(${n}, 'plain')`);
  await act(page, 'dismissNew()');
}

export const inMode = (page: Page, mode: 'cutting' | 'present'): Promise<unknown> =>
  page.waitForFunction(`window.__snow.store.getState().mode === '${mode}'`, undefined, {
    timeout: 25_000,
  });

export const button = (within: Page | Locator, name: string): Locator =>
  within.getByRole('button', { name, exact: true });
/** Undo and Redo of the paper; a message has an Undo of its own. */
export const undo = (page: Page): Locator => button(page.locator('.history'), 'Undo');
export const redo = (page: Page): Locator => button(page.locator('.history'), 'Redo');

export const card = (page: Page): Locator => page.locator('.card');
/** The message at the bottom of the cutting view. */
export const toast = (page: Page): Locator => page.locator('.toast');

/** Presses Unfold and waits for the flake to be open. How long that takes is the reveal's. */
export async function unfold(page: Page): Promise<void> {
  await button(page, 'Unfold').click();
  await inMode(page, 'present');
}

/** From the next load on there is no share sheet, and what is copied is kept for `copied`. */
export const withoutShareSheet = (page: Page): Promise<unknown> =>
  page.addInitScript(`
    delete Navigator.prototype.share;
    delete Navigator.prototype.canShare;
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => void window.__copied.push(text) },
    });
  `);
/** What has been copied since the page loaded. */
export const copied = (page: Page): Promise<string[]> => page.evaluate('window.__copied');

const look = (page: Page): Promise<{ frame: ViewFrame; view: View }> =>
  page.evaluate(
    `(({ stage }) => ({ frame: stage.getFrame(), view: stage.getView() }))(window.__snow)`,
  );

/** Until the decorations picked for the sheet have joined the row of tiles, which moves the others. */
export const whenPicked = (page: Page): Promise<void> =>
  expect(page.locator('.decor-picks button').first()).toBeVisible();

/** Where points of the paper are on the screen now. */
export async function toScreen(page: Page, points: readonly Vec2[]): Promise<Vec2[]> {
  const { frame, view } = await look(page);
  return points.map((p) => paperToScreen(frame, view, p));
}

export async function pointOnScreen(page: Page, point: Vec2): Promise<Vec2> {
  const [at] = await toScreen(page, [point]);
  return at!;
}

/** Paper units to a pixel. */
export async function unitNow(page: Page): Promise<number> {
  const { frame, view } = await look(page);
  return unitPerPixel(frame, view);
}

/** Until the page has drawn what it was last told. */
export const drawn = (page: Page): Promise<unknown> =>
  page.evaluate(
    'new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => d(0))))',
  );

/** `count + 1` points on the way from one to another. */
export const line = (a: Vec2, b: Vec2, count: number): Vec2[] =>
  Array.from({ length: count + 1 }, (_, i): Vec2 => [
    a[0] + ((b[0] - a[0]) * i) / count,
    a[1] + ((b[1] - a[1]) * i) / count,
  ]);

/** The mouse pressed at the first point and moved through the others; it is still down after. */
export async function press(page: Page, path: readonly Vec2[]): Promise<void> {
  const [first, ...rest] = path;
  await page.mouse.move(first![0], first![1]);
  await page.mouse.down();
  for (const [i, p] of rest.entries()) {
    await page.mouse.move(p[0], p[1]);
    if (i % 4 === 3) await drawn(page);
  }
  await drawn(page);
}

export async function drag(page: Page, path: readonly Vec2[]): Promise<void> {
  await press(page, path);
  await page.mouse.up();
  await drawn(page);
}

/** For what must go at once: sooner than a message goes by itself. */
export const AT_ONCE = { timeout: 1000 };

/** Longer than two presses at one place are taken for a double tap, which fits the view. */
export const NOT_DOUBLE_MS = 450;

export const pathOf = async (path: Locator): Promise<string> =>
  (await path.getAttribute('d')) ?? '';

/** The area inside an outline drawn on the screen, in square pixels. */
export function areaOfPath(d: string): number {
  let total = 0;
  for (const ring of d.split('M').filter(Boolean)) {
    const points = ring
      .replace('Z', '')
      .split('L')
      .map((p) => p.split(' ').map(Number) as [number, number]);
    const twice = points.reduce((sum, [x, y], i) => {
      const [nextX, nextY] = points[(i + 1) % points.length]!;
      return sum + x * nextY - nextX * y;
    }, 0);
    total += Math.abs(twice) / 2;
  }
  return total;
}

/** Until the paper has been written to storage with as many cuts as it has, and as many undone. */
export async function whenSaved(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(`new Promise((resolve, reject) => {
        const { doc, redo } = window.__snow.store.getState().history;
        const open = indexedDB.open('snowflake');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const work = open.result.transaction('work').objectStore('work').get('current');
          work.onsuccess = () => {
            open.result.close();
            const kept = work.result;
            resolve(JSON.stringify([kept?.doc, kept?.redo ?? []]) === JSON.stringify([doc, redo]));
          };
        };
      })`),
    )
    .toBe(true);
}
