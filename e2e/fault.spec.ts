import { expect, test, type Page, type Route } from '@playwright/test';

// A visitor never meets a blank page: what stands in `index.html` says what is wrong, whatever broke,
// and stays away while the app runs.

const APP_SCRIPT = /\/assets\/index-[^/]+\.js$/;
const SAVED = 'Your saved snowflakes are still here.';
/** Longer than the stage waits for a lost context. */
const LOST_WAIT_MS = 10_000;
/** How long after the app's script a late style sheet fails. */
const LATE_MS = 900;
/** Longer than the app takes to be on the page once it is told to open. */
const MOUNT_MS = 500;

/** The amber ring round a button that has the focus. */
const RING = /(?=.*rgb\(242, 165, 65\))(?=.*solid)(?=.*2px)/;

const fault = (page: Page) => page.locator('#fault');
const reload = (page: Page) => page.getByRole('button', { name: 'Reload', exact: true });

async function openApp(page: Page): Promise<void> {
  await page.goto('/?debug');
  await page.waitForFunction('window.__snow?.stage && window.__snow.store.getState().ready');
}

const refuseWebGL = (page: Page) =>
  page.addInitScript(`{
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return type.startsWith('webgl') ? null : getContext.call(this, type, ...rest);
    };
  }`);

test('without WebGL the page says so @every-engine', async ({ page }) => {
  await refuseWebGL(page);
  await page.goto('/');
  await expect(fault(page)).toContainText('Snowflake needs WebGL');
  await expect(reload(page)).toBeFocused();
  // Nothing was saved, so nothing is promised, and looking for it stores nothing.
  await expect(page.getByText('still here')).toBeHidden();
});

test('a script that does not load, and then does @every-engine', async ({ page }) => {
  await page.route(APP_SCRIPT, (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await expect(fault(page)).toContainText('Snowflake did not load all the way.');
  await page.unroute(APP_SCRIPT);
  await reload(page).click();
  await expect(page.getByRole('button', { name: 'Unfold', exact: true })).toBeVisible();
  await expect(fault(page)).toBeHidden();
});

for (const [what, body] of [
  ['cannot be read', 'let = = 1'],
  ['stops on an error', 'throw new Error("stopped")'],
] as const)
  test(`a script that ${what} @every-engine`, async ({ page }) => {
    await page.route(APP_SCRIPT, (route) =>
      route.fulfill({ contentType: 'text/javascript', body }),
    );
    await page.goto('/');
    await expect(fault(page)).toContainText('Something went wrong.');
    await expect(reload(page)).toBeVisible();
  });

test("files that something else adds and that fail are not the app's @every-engine", async ({
  page,
}) => {
  // The app's script waits until both have failed and a third has loaded.
  const held: Route[] = [];
  await page.route(APP_SCRIPT, (route) => {
    held.push(route);
  });
  await page.route('**/extra.*', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/?debug', { waitUntil: 'commit' });
  await page.waitForSelector('#fault', { state: 'attached' });
  await page.evaluate(`Promise.all([
    ['link', { rel: 'stylesheet', href: '/extra.css' }],
    ['script', { type: 'module', src: '/extra.js' }],
    ['script', { type: 'module', src: 'data:text/javascript,window.extra=1' }],
  ].map(([tag, values]) => new Promise((settled) => {
    const added = Object.assign(document.createElement(tag), values);
    added.onload = added.onerror = settled;
    document.body.append(added);
  })))`);
  await expect(fault(page)).toBeHidden();
  await expect.poll(() => held.length).toBe(1);
  await held[0]?.continue();
  await expect(page.getByRole('button', { name: 'Unfold', exact: true })).toBeVisible();
  await expect(fault(page)).toBeHidden();
});

for (const [what, fail] of [
  ['is missing', (route: Route) => route.fulfill({ status: 404, body: '' })],
  ['is cut off', (route: Route) => route.abort('connectionreset')],
  [
    'fails late',
    async (route: Route) => {
      await new Promise((late) => setTimeout(late, LATE_MS));
      await route.fulfill({ status: 500, body: '' });
    },
  ],
] as const)
  test(`a style sheet that ${what} @every-engine`, async ({ page }) => {
    // Set for good if the app is ever put on the page, however briefly.
    await page.addInitScript(`new MutationObserver(() => {
      if (document.querySelector('#root > *')) window.mounted = true;
    }).observe(document, { childList: true, subtree: true })`);
    await page.route(/\/assets\/index-[^/]+\.css$/, fail);
    // The app's script has run by the time the page has loaded.
    await page.goto('/', { waitUntil: 'load' });
    await expect(fault(page)).toContainText('Snowflake did not load all the way.');
    // React would mount the app a moment after it was told to.
    await page.waitForTimeout(MOUNT_MS);
    expect(await page.evaluate('window.mounted === true')).toBe(false);
    await expect(page.locator('#root')).toBeEmpty();
    await expect(fault(page)).toBeVisible();
  });

test('an error in the interface shows the page and keeps the last cut @every-engine', async ({
  page,
}) => {
  await openApp(page);
  await page.evaluate('window.__snow.store.getState().surprise()');
  await page.waitForFunction('window.__snow.store.getState().history.doc.cuts.length > 0');
  // A value that React cannot put on the page.
  await page.evaluate('window.__snow.store.setState({ toolNames: Object.create(null) })');
  await expect(fault(page)).toContainText('Something went wrong.');
  await expect(page.getByText('Your paper is still here.')).toBeVisible();
  await reload(page).click();
  await page.waitForFunction('window.__snow?.store?.getState().history.doc.cuts.length > 0');
  await expect(fault(page)).toBeHidden();
});

/** What the device holds as the paper on the table and as papers set aside, as text. */
const keptWork = (page: Page) =>
  page.evaluate(`new Promise((resolve) => {
    const open = indexedDB.open('snowflake');
    open.onsuccess = () => {
      const work = open.result.transaction('work').objectStore('work');
      const [current, rescue] = ['current', 'rescue'].map((key) => work.get(key));
      work.transaction.oncomplete = () => {
        open.result.close();
        resolve([current, rescue].map(({ result }) => JSON.stringify(result) ?? null));
      };
    };
  })`) as Promise<[string | null, string | null]>;

test('a paper that breaks the page each time it opens can be set aside @every-engine', async ({
  page,
  browserName,
}) => {
  const newSheet = page.getByRole('button', { name: 'Open a new sheet', exact: true });
  await openApp(page);
  await page.evaluate('window.__snow.store.getState().surprise()');
  await expect.poll(async () => (await keptWork(page))[0]).toContain('"tool"');
  const [paper] = await keptWork(page);
  // From here on the page breaks as soon as a paper with a cut is on the table.
  await page.addInitScript(`{
    const look = setInterval(() => {
      const store = window.__snow?.store;
      if (!store) return;
      clearInterval(look);
      const breakIt = ({ history }) => {
        if (history.doc.cuts.length > 0) store.setState({ toolNames: Object.create(null) });
      };
      const stop = store.subscribe((state) => {
        if (state.history.doc.cuts.length > 0) stop();
        breakIt(state);
      });
      breakIt(store.getState());
    }, 1);
  }`);
  await page.reload();
  await expect(fault(page)).toContainText('Something went wrong.');
  await expect(page.getByText('Your paper is still here.')).toBeVisible();
  // Once may be chance: loading the page again is all there is to try.
  await expect(newSheet).toBeHidden();
  await reload(page).click();
  await expect(newSheet).toBeVisible();
  await expect(page.getByText('Your paper may be the cause.')).toBeVisible();
  await expect(reload(page)).toBeFocused();
  // Whoever goes from one button to the other with the keys sees which one is meant.
  // In Safari the Option key makes Tab stop at buttons too.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press(tab);
  await expect(newSheet).toBeFocused();
  await expect(newSheet).toHaveCSS('outline', RING);
  await page.keyboard.press(`Shift+${tab}`);
  await expect(reload(page)).toBeFocused();
  await expect(reload(page)).toHaveCSS('outline', RING);
  expect(await keptWork(page)).toEqual([paper, null]);
  await newSheet.click();
  await page.waitForFunction('window.__snow?.store?.getState().restored');
  await expect(page.getByRole('button', { name: 'Unfold', exact: true })).toBeVisible();
  await expect(fault(page)).toBeHidden();
  expect(await keptWork(page)).toEqual([null, paper]);
  // And it stays so.
  await page.reload();
  await page.waitForFunction('window.__snow?.store?.getState().restored');
  await expect(fault(page)).toBeHidden();
  expect(await keptWork(page)).toEqual([null, paper]);
});

test('a saved snowflake that breaks the page never costs the paper on the table @every-engine', async ({
  page,
}) => {
  await openApp(page);
  const store = 'window.__snow.store';
  // One snowflake is saved, and another paper is on the table.
  await page.evaluate(`${store}.getState().surprise()`);
  await page.waitForFunction(`${store}.getState().history.doc.cuts.length > 0`);
  await page.evaluate(`${store}.getState().keepOnShelf(${store}.getState().history.doc, null)`);
  await page.waitForFunction(`${store}.getState().shelf?.length === 1`);
  await page.evaluate(`${store}.getState().startNew(8)`);
  await page.evaluate(`${store}.getState().surprise()`);
  await expect.poll(async () => (await keptWork(page))[0]).toMatch(/"n":8.*"tool"/);
  const [paper] = await keptWork(page);
  for (const time of ['first', 'second', 'third']) {
    await page.evaluate(`${store}.getState().openFlake(${store}.getState().shelf[0].id)`);
    await page.waitForFunction(`${store}.getState().origin === 'shelf'`);
    await page.evaluate(`${store}.setState({ toolNames: Object.create(null) })`);
    await expect(fault(page), time).toContainText('Something went wrong.');
    await expect(page.getByText(SAVED), time).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open a new sheet' }), time).toBeHidden();
    await reload(page).click();
    // Loading the page again is the way past it: the paper is back.
    await page.waitForFunction('window.__snow?.stage && window.__snow.store.getState().restored');
    await expect(fault(page), time).toBeHidden();
    expect(await page.evaluate(`${store}.getState().history.doc.n`), time).toBe(8);
    expect(await keptWork(page), time).toEqual([paper, null]);
  }
});

test('one bad frame is not seen, and a run of them shows the page @every-engine', async ({
  page,
}) => {
  await openApp(page);
  const failFrames = (frames: number) =>
    page.evaluate(`{
      const { stage } = window.__snow;
      const { render } = stage.renderer;
      let left = ${frames};
      stage.renderer.render = function (...all) {
        left -= 1;
        if (left >= 0) throw new Error('not drawn');
        return render.apply(this, all);
      };
      window.drawn = stage.framesDrawn;
      stage.invalidate();
    }`);
  await failFrames(1);
  await page.waitForFunction('window.__snow.stage.framesDrawn > window.drawn');
  await expect(fault(page)).toBeHidden();
  await failFrames(1000);
  await expect(fault(page)).toContainText('Something went wrong.');
});

test('a lost WebGL context shows the page until it is back @every-engine', async ({ page }) => {
  await openApp(page);
  await page.evaluate(`{
    const gl = window.__snow.stage.renderer.getContext();
    window.lost = gl.getExtension('WEBGL_lose_context');
    window.lost.loseContext();
  }`);
  await expect(fault(page)).toContainText('This device stopped drawing the paper.', {
    timeout: LOST_WAIT_MS,
  });
  await page.evaluate('window.lost.restoreContext()');
  await expect(fault(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Unfold', exact: true })).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the page says so @every-engine', async ({ page }) => {
    await page.goto('/');
    await expect(fault(page)).toContainText('Snowflake needs JavaScript');
    await expect(page.getByText(SAVED)).toBeHidden();
  });
});
