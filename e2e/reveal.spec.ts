import { expect, test, type Page } from '@playwright/test';
import {
  button,
  card,
  commit,
  cutCount,
  docOf,
  inMode,
  line,
  openApp,
  PHONE,
  press,
  read,
  stampAt,
  unfold,
} from './app.ts';
import type { Vec2 } from '../src/core/symmetry.ts';

// The loop itself: the reveal and how long it takes, the open flake turned in the hand and left
// alone, folded back, unfolded again, and the reveal skipped. Then the open flake by keys, and the
// loop by the keys alone, with reduced motion. `app.ts` waits for the reveal; here it is what is measured.

/** Radians. */
const degrees = (n: number): number => (n * Math.PI) / 180;
/** The idle turn about face-on: this far each way, once it has faded in. */
const IDLE = { yaw: degrees(14) + 1e-3, pitch: degrees(5) + 1e-3, fadeMs: 2000 };
const DEGREES_PER_PX = 0.4;
/** Left alone for four seconds, the flake turns back in about one. */
const LEFT_ALONE_MS = 5600;

/**
 * The turning, on a clock the test moves, in milliseconds: from one frame to the next, from one move
 * of the mouse to the next, and from the last move to the release of a flake that is put down. The
 * app takes a release within 80 ms of the last move for a throw.
 */
const HELD = { frameMs: 40, moveMs: 40, restMs: 120 };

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

/**
 * From here on the page notes when each mode begins, by the time of its frames, which is what the
 * stage plays by. The reveal and the fold back begin with the first frame they draw, which a busy
 * machine may be late with: `waited` has how many frames went by before it.
 */
const watchModes = (page: Page): Promise<unknown> =>
  page.evaluate(`(() => {
    const { store, stage } = window.__snow;
    window.__modes = { waited: {} };
    let begins = null;
    let frames = 0;
    const count = () => {
      frames += 1;
      if (begins) requestAnimationFrame(count);
    };
    store.subscribe((s, before) => {
      if (s.mode === before.mode) return;
      window.__modes[s.mode] = document.timeline.currentTime;
      begins = s.mode === 'revealing' || s.mode === 'folding' ? s.mode : null;
      frames = 0;
      if (begins) requestAnimationFrame(count);
    });
    stage.onReveal(() => {
      if (!begins) return;
      window.__modes[begins] = document.timeline.currentTime;
      window.__modes.waited[begins] = frames;
      begins = null;
    });
  })()`);
/** The most frames that go by from the press to the first of the reveal or the fold back. */
const AT_ONCE_FRAMES = 2;
const waited = (page: Page, mode: string): Promise<number> =>
  page.evaluate(`window.__modes.waited['${mode}']`);
/** Seconds from the start of one mode to the start of the next. */
const seconds = (page: Page, from: string, to: string): Promise<number> =>
  page.evaluate(`(window.__modes['${to}'] - window.__modes['${from}']) / 1000`);

/**
 * Stops the page's clock: frames, timers and the times the mouse carries go on only in `run`. How far
 * a thrown flake coasts, and what it does when left alone, is a matter of its own time; a busy
 * machine delivers a quick throw slowly and leaves out frames.
 */
const holdClock = (page: Page): Promise<unknown> =>
  page.evaluate(`(async () => {
    const own = { frame: requestAnimationFrame, cancel: cancelAnimationFrame, set: setTimeout, clear: clearTimeout };
    const clock = { now: 0, frames: [], timers: new Map(), id: 1e9, own };
    window.__clock = clock;
    window.requestAnimationFrame = (call) => {
      clock.frames.push(Object.assign((now) => call(now), { id: ++clock.id }));
      return clock.id;
    };
    window.cancelAnimationFrame = (id) => {
      const at = clock.frames.findIndex((frame) => frame.id === id);
      if (at >= 0) clock.frames.splice(at, 1);
      else own.cancel.call(window, id);
    };
    window.setTimeout = (call, ms = 0, ...rest) => {
      clock.timers.set(++clock.id, { at: clock.now + ms, call: () => call(...rest) });
      return clock.id;
    };
    window.clearTimeout = (id) => void (clock.timers.delete(id) || own.clear.call(window, id));
    clock.stamp = (event) => Object.defineProperty(event, 'timeStamp', { value: clock.now });
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup'])
      window.addEventListener(type, clock.stamp, true);
    // What was asked for before still comes by the page's own clock: this one starts after it.
    for (let i = 0; i < 2; i++) await new Promise((done) => own.frame.call(window, done));
    clock.now = performance.now();
  })()`);
/** Lets `ms` pass on the stopped clock. */
const run = (page: Page, ms: number): Promise<unknown> =>
  page.evaluate(`{
    const clock = window.__clock;
    for (const end = clock.now + ${ms}; clock.now < end; ) {
      clock.now = Math.min(end, clock.now + ${HELD.frameMs});
      for (const [id, timer] of [...clock.timers])
        if (timer.at <= clock.now && clock.timers.delete(id)) timer.call();
      for (const call of clock.frames.splice(0)) call(clock.now);
    }
  }`);
/** The page has its own clock back, once that has come as far: time never goes backwards. */
const letClockGo = (page: Page): Promise<unknown> =>
  page.evaluate(`(async () => {
    const { own, stamp, ...clock } = window.__clock;
    const behind = clock.now - performance.now();
    if (behind > 0) await new Promise((done) => own.set.call(window, done, behind));
    window.requestAnimationFrame = own.frame;
    window.cancelAnimationFrame = own.cancel;
    window.setTimeout = own.set;
    window.clearTimeout = own.clear;
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup'])
      window.removeEventListener(type, stamp, true);
    for (const { at, call } of clock.timers.values()) setTimeout(call, at - clock.now);
    for (const call of clock.frames) requestAnimationFrame(call);
  })()`);

/**
 * On the stopped clock, drags the flake along a path and lets it go `restMs` after the last move.
 * The answer is how it lay in the hand before it was let go.
 */
async function turnAndLetGo(page: Page, path: readonly Vec2[], restMs: number): Promise<Pose> {
  const [first, ...rest] = path;
  await page.mouse.move(first![0], first![1]);
  await page.mouse.down();
  for (const [x, y] of rest) {
    await run(page, HELD.moveMs);
    await page.mouse.move(x, y);
  }
  await run(page, restMs);
  const held = await pose(page);
  await page.mouse.up();
  return held;
}

const controls = (page: Page) => page.locator('.chrome');
const pause = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms);

/** What has the focus, by its label or its words. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(
    "(document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent).trim()",
  );

/** The key held for `ms` of the stopped clock; how the flake lay before it was let go. */
async function hold(page: Page, key: string, ms: number): Promise<Pose> {
  await page.keyboard.down(key);
  await run(page, ms);
  const held = await pose(page);
  await page.keyboard.up(key);
  return held;
}

/**
 * On the stopped clock, asks for less motion or not. WebKit tells a query the page already holds only
 * as it draws, so two of the page's own frames go by.
 */
async function lessMotion(page: Page, less: boolean): Promise<void> {
  await page.emulateMedia({ reducedMotion: less ? 'reduce' : 'no-preference' });
  await page.evaluate(`(async () => {
    const { frame } = window.__clock.own;
    for (let i = 0; i < 2; i++) await new Promise((done) => frame.call(window, done));
  })()`);
}

/** Opens a flake at rest, on the stopped clock. */
async function openFlake(page: Page): Promise<string[]> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await openApp(page);
  await commit(page, stampAt('circle', 0.5, 0.13, 0.07));
  await commit(page, stampAt('heart', 0.75, 0.2, 0.08));
  await unfold(page);
  await expect.poll(() => focused(page)).toBe('Keep cutting');
  await holdClock(page);
  return errors;
}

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
    expect(await waited(page, 'revealing')).toBeLessThanOrEqual(AT_ONCE_FRAMES);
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
    // Put down after a rest it stays as it was put. Thrown it coasts on, and stops by itself.
    await holdClock(page);
    const path = line([340, 300], [460, 300], 8);
    const put = await turnAndLetGo(page, path, HELD.restMs);
    await run(page, 250);
    expect(Math.abs((await pose(page)).yaw - put.yaw)).toBeLessThan(1e-6);
    const thrown = await turnAndLetGo(page, path, HELD.moveMs);
    await run(page, 250);
    expect((await pose(page)).yaw - thrown.yaw).toBeGreaterThan(0.02);
    await run(page, 3000);
    const stopped = await pose(page);
    await run(page, 200);
    expect(Math.abs((await pose(page)).yaw - stopped.yaw)).toBeLessThan(1e-4);

    // It leans over so far and no farther.
    await turnAndLetGo(page, line([400, 200], [400, 490], 29), HELD.moveMs);
    await run(page, 200);
    const leaning = Math.abs((await pose(page)).pitch);
    expect(leaning).toBeGreaterThan(1);
    expect(leaning).toBeLessThanOrEqual(degrees(65) + 1e-6);

    // The wheel brings it nearer, to a third of the way: the seventh notch gets there. Left alone it
    // turns back to face-on, as near as it was.
    for (let i = 0; i < 7; i++) await page.mouse.wheel(0, -120);
    await expect
      .poll(async () => Math.abs((await pose(page)).far - from.far / 3))
      .toBeLessThan(1e-6);
    const near = (await pose(page)).far;
    await run(page, LEFT_ALONE_MS);
    const rested = await pose(page);
    expectIdle(rested);
    expect(Math.abs(rested.far - near)).toBeLessThan(1e-6);
    // With less motion asked for meanwhile it eases to face-on and keeps still.
    await lessMotion(page, true);
    await run(page, 1500);
    const still = await pose(page);
    expect(Math.max(offFace(still.yaw), Math.abs(still.pitch))).toBeLessThan(1e-3);
    await run(page, 400);
    expect((await pose(page)).frames).toBe(still.frames);
    await lessMotion(page, false);
    // A double click fits it again.
    await page.mouse.dblclick(400, 300);
    await run(page, 1500);
    expect(Math.abs((await pose(page)).far - from.far)).toBeLessThan(1e-3);
    await letClockGo(page);

    const doc = await docOf(page);
    await button(card(page), 'Keep cutting').click();
    expect(await read(page, 's.mode')).toBe('folding');
    await inMode(page, 'cutting');
    const back = await seconds(page, 'folding', 'cutting');
    expect(await waited(page, 'folding')).toBeLessThanOrEqual(AT_ONCE_FRAMES);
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
    expect(await waited(page, 'revealing')).toBeLessThanOrEqual(AT_ONCE_FRAMES);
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

test.describe('the open flake by keys', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  const STEP = degrees(10);

  test('the arrows turn it, + and - zoom and 0 sends it home @every-engine', async ({ page }) => {
    const errors = await openFlake(page);
    const from = await pose(page);

    // A tap turns it one step, the way the arrow points, and with less motion it stays there.
    const steps = [
      ['ArrowRight', 1, 0],
      ['ArrowDown', 0, 1],
      ['ArrowLeft', -1, 0],
      ['ArrowUp', 0, -1],
    ] as const;
    for (const [key, x, y] of steps) {
      const before = await pose(page);
      await page.keyboard.press(key);
      await run(page, 600);
      const after = await pose(page);
      expect(after.yaw - before.yaw).toBeCloseTo(x * STEP, 5);
      expect(after.pitch - before.pitch).toBeCloseTo(y * STEP, 5);
    }

    // Held it goes on turning. With less motion it stops as the key comes up.
    const slow = await hold(page, 'ArrowRight', 800);
    expect(slow.yaw - from.yaw).toBeGreaterThan(degrees(45));
    await run(page, 400);
    expect((await pose(page)).yaw).toBeCloseTo(slow.yaw, 6);

    // Without that it coasts on a little and stops; after a tap it does not.
    await lessMotion(page, false);
    const tapped = await pose(page);
    await page.keyboard.press('ArrowRight');
    await run(page, 600);
    expect((await pose(page)).yaw - tapped.yaw).toBeCloseTo(STEP, 5);
    const thrown = await hold(page, 'ArrowRight', 800);
    await run(page, 3000);
    const coasted = await pose(page);
    expect(coasted.yaw - thrown.yaw).toBeGreaterThan(degrees(10));
    expect(coasted.yaw - thrown.yaw).toBeLessThan(degrees(60));

    await page.keyboard.press('+');
    expect((await pose(page)).far).toBeCloseTo(from.far / 1.25, 5);
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    expect((await pose(page)).far).toBeCloseTo(from.far * 1.25, 5);
    await lessMotion(page, true);
    await page.keyboard.press('0');
    await run(page, 1500);
    const home = await pose(page);
    expect(home.far).toBeCloseTo(from.far, 5);
    expect(offFace(home.yaw)).toBeLessThan(1e-3);
    await letClockGo(page);

    // Folded back, the same keys are the cutting view's again.
    await page.keyboard.press('Enter');
    await inMode(page, 'cutting');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('+');
    expect((await pose(page)).presenting).toBe(false);
    expect(errors).toEqual([]);
  });

  test('a control keeps the keys it uses @every-engine', async ({ page }) => {
    const errors = await openFlake(page);
    await letClockGo(page);
    const from = await pose(page);
    const dots = page.getByRole('slider', { name: 'How it grew' });
    await dots.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(dots).toHaveAttribute('aria-valuenow', '1');
    await page.locator('.card-more > summary').click();
    const field = page.getByRole('textbox', { name: 'Initials' });
    await field.focus();
    await page.keyboard.press('0');
    await page.keyboard.press('-');
    await page.keyboard.press('ArrowLeft');
    await expect(field).toHaveValue('0-');
    await pause(page, 400);
    const { yaw, pitch, far } = await pose(page);
    expect([yaw, pitch, far]).toEqual([from.yaw, from.pitch, from.far]);
    expect(errors).toEqual([]);
  });

  test('a row that scrolls keeps the arrows along it @every-engine', async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize(PHONE);
    const errors = await openFlake(page);
    await letClockGo(page);
    const from = await pose(page);
    await page.locator('.card-more > summary').click();
    const row = page.locator('.card-try-tiles');
    await expect(row).toBeVisible();
    if (browserName === 'firefox') {
      // Its Tab stops at the row itself.
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        if (await row.evaluate((el) => el.matches(':focus'))) break;
      }
    } else {
      await row.evaluate((el) => {
        el.tabIndex = 0;
        el.focus();
      });
    }
    await expect(row).toBeFocused();
    await page.keyboard.press('ArrowRight');
    // WebKit scrolls no such row by keys, given the focus by a script; there it only must not turn.
    if (browserName !== 'webkit')
      await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await pause(page, 400);
    expect((await pose(page)).yaw).toBe(from.yaw);
    // It has nothing to scroll up or down, so those turn the flake.
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await pose(page)).pitch - from.pitch).toBeCloseTo(STEP, 5);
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
