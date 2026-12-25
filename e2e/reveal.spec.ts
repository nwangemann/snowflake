import { expect, test, type Page } from '@playwright/test';
import {
  button,
  card,
  commit,
  cutCount,
  docOf,
  drag,
  inMode,
  line,
  openApp,
  press,
  read,
  stampAt,
  unfold,
} from './app.ts';

// The loop itself: the reveal and how long it takes, the open flake turned in the hand and left
// alone, folded back, unfolded again, and the reveal skipped. Then the same by the keys alone, with
// reduced motion. `app.ts` waits for the reveal; here it is what is measured.

/** Radians. */
const degrees = (n: number): number => (n * Math.PI) / 180;
/** The idle turn about face-on: this far each way, once it has faded in. */
const IDLE = { yaw: degrees(14) + 1e-3, pitch: degrees(5) + 1e-3, fadeMs: 2000 };
const DEGREES_PER_PX = 0.4;
/** Left alone for four seconds, the flake turns back in about one. */
const LEFT_ALONE_MS = 5600;

interface Pose {
  yaw: number;
  pitch: number;
  /** The camera's distance: less is nearer. */
  far: number;
  unfold: number;
  presenting: boolean;
  frames: number;
}

const pose = (page: Page): Promise<Pose> =>
  page.evaluate(`(({ stage }) => ({
    yaw: stage.flakeGroup.rotation.y,
    pitch: stage.flakeGroup.rotation.x,
    far: stage.camera.position.z,
    unfold: stage.getUnfold(),
    presenting: stage.isPresenting(),
    frames: stage.framesDrawn,
  }))(window.__snow)`);

/** How far a yaw is from face-on, whichever way round the flake has been turned. */
const offFace = (yaw: number): number =>
  Math.abs(yaw - Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI);

function expectIdle({ yaw, pitch }: Pose): void {
  expect(offFace(yaw)).toBeLessThanOrEqual(IDLE.yaw);
  expect(Math.abs(pitch)).toBeLessThanOrEqual(IDLE.pitch);
}

/** From here on the page notes when each mode begins, by its own clock. */
const watchModes = (page: Page): Promise<unknown> =>
  page.evaluate(`(() => {
    window.__modes = {};
    window.__snow.store.subscribe((s, before) => {
      if (s.mode !== before.mode) window.__modes[s.mode] = performance.now();
    });
  })()`);
/** Seconds from the start of one mode to the start of the next. */
const seconds = (page: Page, from: string, to: string): Promise<number> =>
  page.evaluate(`(window.__modes['${to}'] - window.__modes['${from}']) / 1000`);

const controls = (page: Page) => page.locator('.chrome');
const pause = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms);

/** What has the focus, by its label or its words. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(
    "(document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent).trim()",
  );

test.describe('with the mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('unfold, turn the flake, fold it back, unfold again', async ({ page }) => {
    test.slow();
    const errors = await openApp(page);
    await watchModes(page);
    await commit(page, stampAt('circle', 0.5, 0.13, 0.07));
    await commit(page, stampAt('heart', 0.75, 0.2, 0.08));
    await button(page, 'Unfold').click();
    expect(await read(page, 's.mode')).toBe('revealing');
    await expect(controls(page)).toHaveCSS('opacity', '0');
    expect(await read(page, '(s.undo(), s.mode)')).toBe('revealing');
    expect(await cutCount(page)).toBe(2);
    await inMode(page, 'present');
    const first = await seconds(page, 'revealing', 'present');
    expect(first).toBeGreaterThan(5);
    expect(first).toBeLessThan(6.4);
    await expect(card(page)).toHaveAttribute('data-open', 'true');
    await expect(button(page, 'Unfold')).toBeHidden();

    // It turns slowly about face-on by itself.
    await pause(page, IDLE.fadeMs);
    const idle = await pose(page);
    expect(idle).toMatchObject({ unfold: 1, presenting: true });
    expectIdle(idle);
    await expect
      .poll(async () => {
        const later = await pose(page);
        expectIdle(later);
        return Math.hypot(later.yaw - idle.yaw, later.pitch - idle.pitch);
      })
      .toBeGreaterThan(0.02);

    // It follows the mouse, coasts on when it is let go, and stops.
    const from = await pose(page);
    await press(page, line([340, 300], [460, 300], 12));
    const held = await pose(page);
    expect(Math.abs(held.yaw - from.yaw - degrees(120 * DEGREES_PER_PX))).toBeLessThan(0.1);
    await page.mouse.up();
    // On a busy machine the last move can come too long before the release to be a fling: another
    // is made then.
    await expect(async () => {
      await page.mouse.move(340, 300);
      await page.mouse.down();
      for (const [x, y] of line([340, 300], [460, 300], 8)) {
        await page.mouse.move(x, y);
        await pause(page, 8);
      }
      await page.mouse.up();
      const thrown = await pose(page);
      await pause(page, 250);
      expect((await pose(page)).yaw - thrown.yaw).toBeGreaterThan(0.02);
    }).toPass({ timeout: 10_000 });
    await expect(async () => {
      const slowing = await pose(page);
      await pause(page, 200);
      expect(Math.abs((await pose(page)).yaw - slowing.yaw)).toBeLessThan(1e-4);
    }).toPass({ timeout: 10_000, intervals: [100] });

    // It leans over so far and no farther.
    await drag(page, line([400, 200], [400, 490], 29));
    const leaning = Math.abs((await pose(page)).pitch);
    expect(leaning).toBeGreaterThan(1);
    expect(leaning).toBeLessThanOrEqual(degrees(65) + 1e-6);

    // The wheel brings it nearer. Left alone it turns back to face-on, as near as it was.
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -120);
    await pause(page, 200);
    const near = (await pose(page)).far;
    expect(near).toBeLessThan(from.far * 0.8);
    expect(near).toBeGreaterThanOrEqual(from.far / 3 - 1e-6);
    await pause(page, LEFT_ALONE_MS);
    const rested = await pose(page);
    expectIdle(rested);
    expect(Math.abs(rested.far - near)).toBeLessThan(1e-6);
    // With less motion asked for meanwhile it eases to face-on and keeps still.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect
      .poll(async () => {
        const { yaw, pitch } = await pose(page);
        return Math.max(offFace(yaw), Math.abs(pitch));
      })
      .toBeLessThan(1e-3);
    await pause(page, 500);
    const { frames } = await pose(page);
    await pause(page, 400);
    expect((await pose(page)).frames).toBe(frames);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // A double click fits it again.
    await page.mouse.dblclick(400, 300);
    await expect.poll(async () => Math.abs((await pose(page)).far - from.far)).toBeLessThan(1e-3);

    const doc = await docOf(page);
    await button(card(page), 'Keep cutting').click();
    expect(await read(page, 's.mode')).toBe('folding');
    await inMode(page, 'cutting');
    const back = await seconds(page, 'folding', 'cutting');
    expect(back).toBeGreaterThan(0.7);
    expect(back).toBeLessThan(1.5);
    expect(await pose(page)).toMatchObject({ unfold: 0, presenting: false });
    expect(await docOf(page)).toEqual(doc);
    await expect(controls(page)).toHaveCSS('opacity', '1');
    await expect(button(page, 'Unfold')).toBeVisible();

    // Another cut, and the quicker reveal.
    await commit(page, stampAt('circle', 0.3, 0.08, 0.05));
    await unfold(page);
    const again = await seconds(page, 'revealing', 'present');
    expect(again).toBeGreaterThan(1.9);
    expect(again).toBeLessThan(3);
    expect((await pose(page)).unfold).toBe(1);
    expect(await cutCount(page)).toBe(3);

    await button(card(page), 'New snowflake').click();
    await inMode(page, 'cutting');
    expect(await read(page, '[s.history.doc.cuts.length, s.revealedThisSession]')).toEqual([
      0,
      false,
    ]);
    expect((await pose(page)).unfold).toBe(0);
    expect(errors).toEqual([]);
  });

  test('a key or a click skips the reveal, and the flake stays open', async ({ page }) => {
    const errors = await openApp(page);
    await watchModes(page);
    await commit(page, stampAt('circle', 0.5, 0.13, 0.07));
    // Held, the key repeats, and Keep cutting has the focus as soon as the card is open.
    await button(page, 'Unfold').click();
    await pause(page, 300);
    for (let i = 0; i < 10; i++) {
      await page.keyboard.down('Enter');
      await pause(page, 40);
    }
    await page.keyboard.up('Enter');
    await inMode(page, 'present');
    expect(await seconds(page, 'revealing', 'present')).toBeLessThan(1.5);
    await pause(page, 500);
    expect(await read(page, 's.mode')).toBe('present');
    expect((await pose(page)).unfold).toBe(1);
    expect(await focused(page)).toBe('Keep cutting');
    const at = (await button(card(page), 'New snowflake').boundingBox())!;
    await button(card(page), 'Keep cutting').click();
    await inMode(page, 'cutting');

    // The click is where a button of the card comes up.
    await button(page, 'Unfold').click();
    await pause(page, 300);
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await inMode(page, 'present');
    expect(await seconds(page, 'revealing', 'present')).toBeLessThan(1.5);
    await pause(page, 500);
    expect(await read(page, '[s.mode, s.history.doc.cuts.length]')).toEqual(['present', 1]);
    expect(errors).toEqual([]);
  });
});

test.describe('by the keys alone, with reduced motion', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
    contextOptions: { reducedMotion: 'reduce' },
  });

  test('cut, unfold, fold back and start another @every-engine', async ({ page, browserName }) => {
    // Safari's Tab stops at buttons only with Option held.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const tabTo = async (name: string): Promise<void> => {
      for (let i = 0; i < 60; i++) {
        if ((await focused(page)) === name) return;
        await page.keyboard.press(tab);
      }
      throw new Error(`Tab does not reach ${name}`);
    };
    const errors = await openApp(page);
    await watchModes(page);
    await page.keyboard.press('t');
    await tabTo('heart');
    // The first press places the stamp and the second cuts it.
    await page.keyboard.press('Enter');
    await expect(button(page, 'Cut the stamp')).toBeVisible();
    expect(await cutCount(page)).toBe(0);
    await page.keyboard.press('Enter');
    await expect.poll(() => cutCount(page)).toBe(1);
    const doc = await docOf(page);

    await tabTo('Unfold');
    await page.keyboard.press('Enter');
    await inMode(page, 'present');
    // A fade in place of the reveal.
    expect(await seconds(page, 'revealing', 'present')).toBeLessThan(1.5);
    await expect.poll(() => focused(page)).toBe('Keep cutting');
    // It faces the visitor and keeps still: nothing is drawn for it.
    await pause(page, 1000);
    const still = await pose(page);
    expect(still).toMatchObject({ unfold: 1, presenting: true });
    expect(offFace(still.yaw)).toBeLessThan(1e-3);
    expect(Math.abs(still.pitch)).toBeLessThan(1e-3);
    await pause(page, 500);
    expect((await pose(page)).frames).toBe(still.frames);

    await page.keyboard.press('Enter');
    await inMode(page, 'cutting');
    await expect.poll(() => focused(page)).toBe('Unfold');
    expect(await docOf(page)).toEqual(doc);
    expect((await pose(page)).unfold).toBe(0);

    await page.keyboard.press('Enter');
    await inMode(page, 'present');
    await expect.poll(() => focused(page)).toBe('Keep cutting');
    await tabTo('New snowflake');
    await page.keyboard.press('Enter');
    await inMode(page, 'cutting');
    expect(await cutCount(page)).toBe(0);
    expect(errors).toEqual([]);
  });
});
