import { expect, test, type Page } from '@playwright/test';

// A visitor never meets a blank page: what stands in `index.html` says what is wrong, whatever broke,
// and stays away while the app runs.

const APP_SCRIPT = /\/assets\/index-[^/]+\.js$/;
const SAVED = 'Your saved snowflakes are still here.';
/** Longer than the stage waits for a lost context. */
const LOST_WAIT_MS = 10_000;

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

test('without WebGL the page says so', async ({ page }) => {
  await refuseWebGL(page);
  await page.goto('/');
  await expect(fault(page)).toContainText('Snowflake needs WebGL');
  await expect(reload(page)).toBeFocused();
  // Nothing was saved, so nothing is promised, and looking for it stores nothing.
  await expect(page.getByText('still here')).toBeHidden();
});

test('a script that does not load, and then does', async ({ page }) => {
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
  test(`a script that ${what}`, async ({ page }) => {
    await page.route(APP_SCRIPT, (route) =>
      route.fulfill({ contentType: 'text/javascript', body }),
    );
    await page.goto('/');
    await expect(fault(page)).toContainText('Something went wrong.');
    await expect(reload(page)).toBeVisible();
  });

test('an error in the interface shows the page and keeps the last cut', async ({ page }) => {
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

test('one bad frame is not seen, and a run of them shows the page', async ({ page }) => {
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

test('a lost WebGL context shows the page until it is back', async ({ page }) => {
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
  test('the page says so', async ({ page }) => {
    await page.goto('/');
    await expect(fault(page)).toContainText('Snowflake needs JavaScript');
    await expect(page.getByText(SAVED)).toBeHidden();
  });
});
