import { expect, test, type Locator, type Page } from '@playwright/test';
import { regionArea } from '../src/core/paper.ts';
import type { Vec2 } from '../src/core/symmetry.ts';
import {
  areaOfPath,
  button,
  commit,
  cutCount,
  cutsOf,
  DESKTOP,
  drag,
  drawn,
  historyOf,
  line,
  NOT_DOUBLE_MS,
  openApp,
  paperNow,
  pathOf,
  pointOnScreen,
  press,
  read,
  redo,
  redoCount,
  toScreen,
  undo,
  unfold,
  unitNow,
  whenOpen,
  whenSaved,
} from './app.ts';

// Cutting by hand with the mouse: the scissors, a stamp and a painted patch, and the paper found
// again after a reload.

test.use({ viewport: DESKTOP });

/** Across the rim corner on the lower fold, from outside the paper to outside it. */
const ACROSS: [Vec2, Vec2] = [
  [0.75, -0.05],
  [0.97, 0.22],
];
/** From outside the paper to the middle of it, where it ends. */
const HALFWAY: [Vec2, Vec2] = [
  [0.75, -0.05],
  [0.55, 0.2],
];
/** A hand is never quite steady: this many pixels. */
const WOBBLE_PX = 1.5;
/** The cut is as wide as a blade: what falls is a little less than what goes. */
const PREVIEW_SHARE = 0.1;
/** A target that is easy to hit, in pixels. */
const TARGET_PX = 44;

const wobbled = (path: readonly Vec2[]): Vec2[] =>
  path.map(([x, y], i) =>
    i === 0 ? [x, y] : [x + Math.sin(i * 1.7) * WOBBLE_PX, y + Math.cos(i * 1.3) * WOBBLE_PX],
  );

test('a first stroke that stops in the paper is carried on, and a later one is not', async ({
  page,
}) => {
  await openApp(page);
  await drag(page, await toScreen(page, line(...HALFWAY, 20)));
  await expect.poll(() => cutCount(page)).toBe(1);
  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(0);
  await drag(page, await toScreen(page, line(...HALFWAY, 20)));
  await expect(page.getByText('Cut all the way across, or close a loop.')).toBeVisible();
  expect(await cutCount(page)).toBe(0);
});

test('the scissors cut across the paper, miss halfway, and are taken back @every-engine', async ({
  page,
}) => {
  const errors = await openApp(page);
  const whole = regionArea(await paperNow(page));
  const shade = page.locator('svg.overlay g.scissors path').first();

  // What would fall is shaded while the mouse is down, and that is what falls.
  await press(page, wobbled(await toScreen(page, line(...ACROSS, 30))));
  expect(await cutCount(page)).toBe(0);
  const unit = await unitNow(page);
  const shaded = areaOfPath(await pathOf(shade)) * unit * unit;
  await page.mouse.up();
  await expect.poll(() => cutCount(page)).toBe(1);
  const left = regionArea(await paperNow(page));
  expect(whole - left).toBeGreaterThan(0);
  expect(Math.abs(whole - left - shaded)).toBeLessThan((whole - left) * PREVIEW_SHARE);
  expect(await cutsOf(page)).toEqual([expect.objectContaining({ tool: 'scissors' })]);

  // A stroke that ends in the paper cuts nothing, says why, and its line goes.
  await drag(page, await toScreen(page, line(...HALFWAY, 20)));
  await expect(page.getByText('Cut all the way across, or close a loop.')).toBeVisible();
  expect(await cutCount(page)).toBe(1);
  expect(regionArea(await paperNow(page))).toBe(left);
  await expect(page.locator('svg.overlay g.scissors path[d]:not([d=""])')).toHaveCount(0);

  // A loop inside the paper cuts a window.
  const loop = Array.from({ length: 25 }, (_, i): Vec2 => {
    const turn = (i / 24) * 2 * Math.PI;
    return [0.5 + 0.06 * Math.cos(turn), 0.14 + 0.06 * Math.sin(turn)];
  });
  await drag(page, await toScreen(page, loop));
  await expect.poll(() => cutCount(page)).toBe(2);
  expect((await cutsOf(page))[1]).toMatchObject({ tool: 'scissors', closed: true });
  const windowed = await paperNow(page);
  expect(regionArea(windowed)).toBeLessThan(left);

  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(1);
  expect(regionArea(await paperNow(page))).toBe(left);
  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(0);
  expect(regionArea(await paperNow(page))).toBe(whole);
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  await redo(page).click();
  await redo(page).click();
  await expect.poll(() => cutCount(page)).toBe(2);
  expect(await paperNow(page)).toEqual(windowed);
  await expect(redo(page)).toHaveAttribute('aria-disabled', 'true');
  expect(errors).toEqual([]);
});

test('a line scribbled over one spot is not cut, and the page goes on', async ({ page }) => {
  const errors = await openApp(page);
  const [x, y] = await pointOnScreen(page, [0.6, 0.12]);
  // Smooth would make a clean ring of it; Exact follows every stroke of the hand.
  await page.keyboard.press('e');
  const scribble = Array.from({ length: 160 }, (_, i): Vec2 => [
    x + 14 * Math.sin(i * 2.399),
    y + 14 * Math.sin(i * 1.731 + 1),
  ]);
  await drag(page, scribble);
  await expect(page.getByText('Too detailed to cut.')).toBeVisible();
  expect(await cutCount(page)).toBe(0);
  await drag(page, await toScreen(page, line(...ACROSS, 30)));
  await expect.poll(() => cutCount(page)).toBe(1);
  expect(errors).toEqual([]);
});

test('a reload brings back the paper with cuts of every tool, and the undone cut @every-engine', async ({
  page,
}) => {
  const errors = await openApp(page);
  await drag(page, await toScreen(page, line(...ACROSS, 30)));
  await expect.poll(() => cutCount(page)).toBe(1);
  for (let made = 1; made <= 8; made++) {
    const before = await read<number>(page, 's.history.doc.cuts.length + s.surpriseMisses');
    await button(page, 'Surprise').click();
    await expect
      .poll(() => read(page, 's.history.doc.cuts.length + s.surpriseMisses'))
      .toBeGreaterThan(before);
  }
  await commit(page, {
    tool: 'scissors',
    closed: true,
    points: [
      [0.5, 0.05],
      [0.6, 0.05],
      [0.55, 0.12],
    ],
    keep: 0,
  });
  await commit(page, {
    tool: 'stamp',
    placement: { stamp: 'moon', x: 0.4, y: 0.1, size: 0.1, stretch: 1.3, rotation: 2.2 },
    keep: 0,
  });
  await commit(page, {
    tool: 'pattern',
    spec: {
      motif: 'stars',
      density: 0.6,
      angle: 0.3,
      patches: [{ shape: 'square', x: 0.6, y: 0.15, size: 0.12 }],
    },
    keep: 0,
  });
  await commit(page, {
    tool: 'scissors',
    closed: false,
    points: [
      [0.2, -0.05],
      [0.3, 0.2],
    ],
    keep: 1,
  });
  await undo(page).click();
  await expect.poll(() => redoCount(page)).toBe(1);
  const before = await historyOf(page);
  const tools = before.doc.cuts.map(({ tool }) => tool);
  expect(tools).toEqual(expect.arrayContaining(['scissors', 'stamp', 'pattern']));
  await whenSaved(page);

  await page.reload();
  await whenOpen(page);
  const after = await historyOf(page);
  expect(after.doc).toEqual(before.doc);
  expect(after.redo).toEqual(before.redo);
  expect(after.papers).toEqual(before.papers);
  expect(errors).toEqual([]);
});

/** The middle of an element on the screen. */
async function middleOf(element: Locator): Promise<Vec2> {
  const box = (await element.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
}
const between = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const apart = (a: Vec2, b: Vec2): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** `by` pixels further from `from` than `p` is. */
const further = (from: Vec2, p: Vec2, by: number): Vec2 => {
  const share = by / apart(from, p);
  return [p[0] + (p[0] - from[0]) * share, p[1] + (p[1] - from[1]) * share];
};

test('a stamp is put on the paper, shaped by its handles, and cut', async ({ page }) => {
  const errors = await openApp(page);
  const handle = (id: string) => middleOf(page.locator(`[data-handle="${id}"]`));
  const sides = async (): Promise<Vec2> => [
    apart(await handle('w'), await handle('e')),
    apart(await handle('n'), await handle('s')),
  ];
  const centre = async () => between(await handle('ne'), await handle('sw'));
  /** The path that stands for the line the stamp is held on. */
  const guides = page.locator('svg.overlay .stamp-guides');

  await button(page.locator('.tools'), 'Stamps').click();
  await button(page.locator('.stamp-tray'), 'heart').click();
  await expect(page.locator('.stamp-handle:visible')).toHaveCount(9);
  expect(await cutCount(page)).toBe(0);

  // A corner keeps the proportions.
  const placed = await sides();
  const corner = await handle('se');
  await drag(page, line(corner, further(await centre(), corner, 30), 10));
  const grown = await sides();
  expect(grown[0]).toBeGreaterThan(placed[0] * 1.1);
  expect(Math.abs(grown[0] / grown[1] - placed[0] / placed[1])).toBeLessThan(0.05);
  // A side changes the width alone, and the top the height alone.
  const east = await handle('e');
  await drag(page, line(east, further(await handle('w'), east, 25), 10));
  const wider = await sides();
  expect(wider[0]).toBeGreaterThan(grown[0] * 1.1);
  expect(Math.abs(wider[1] - grown[1])).toBeLessThan(2);
  const top = await handle('n');
  await drag(page, line(top, further(await handle('s'), top, 25), 10));
  const taller = await sides();
  expect(taller[1]).toBeGreaterThan(wider[1] * 1.1);
  expect(Math.abs(taller[0] - wider[0])).toBeLessThan(3);

  // The handle on the stalk turns it, by about as much as it is moved.
  const about = await centre();
  const stalk = await handle('rotate');
  const angle = (p: Vec2): number => Math.atan2(p[1] - about[1], p[0] - about[0]);
  const reach = apart(about, stalk);
  const to = angle(stalk) + (37 * Math.PI) / 180;
  await drag(
    page,
    line(stalk, [about[0] + reach * Math.cos(to), about[1] + reach * Math.sin(to)], 10),
  );
  const turned = ((angle(await handle('rotate')) - angle(stalk)) * 180) / Math.PI;
  expect((turned + 360) % 360).toBeGreaterThanOrEqual(29);
  expect((turned + 360) % 360).toBeLessThanOrEqual(40);

  // The keys make it larger.
  const beforeKeys = await sides();
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await drawn(page);
  expect((await sides())[1]).toBeGreaterThan(beforeKeys[1] * 1.05);

  // Dragged near a fold it is held there, with a dashed line while it is.
  const [foldX, foldY] = await pointOnScreen(page, [0.55, 0]);
  await press(page, line(await centre(), [foldX, foldY + 5], 10));
  expect(await pathOf(guides)).not.toBe('');
  await page.mouse.up();
  await drawn(page);
  await expect(guides).toBeHidden();

  // The check cuts it out as it lies; one Undo puts the paper back.
  const whole = regionArea(await paperNow(page));
  const hole = areaOfPath(await pathOf(page.locator('svg.overlay g.stamp path').first()));
  const unit = await unitNow(page);
  await button(page, 'Cut the stamp').click();
  await expect.poll(() => cutCount(page)).toBe(1);
  await expect(page.locator('.stamp-handle:visible')).toHaveCount(0);
  const [cut] = await cutsOf(page);
  expect(cut).toMatchObject({ tool: 'stamp', placement: { stamp: 'heart' } });
  const gone = whole - regionArea(await paperNow(page));
  expect(gone).toBeGreaterThan(0);
  expect(Math.abs(gone - hole * unit * unit)).toBeLessThan(gone * PREVIEW_SHARE);
  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(0);
  expect(regionArea(await paperNow(page))).toBe(whole);
  expect(errors).toEqual([]);
});

const right = (p: Vec2, by: number): Vec2 => [p[0] + by, p[1]];

/** Decorate, its Fills, Paint a patch. */
async function paintAPatch(page: Page): Promise<void> {
  await button(page.locator('.tools'), 'Decorate').click();
  await page.locator('.decor-options .segment', { hasText: 'Fills' }).click();
  await button(page, 'Paint a patch').click();
  await expect.poll(() => read(page, 's.tool')).toBe('pattern');
}

test('patches are painted, changed and cut as one', async ({ page }) => {
  const errors = await openApp(page);
  const holes = page.locator('svg.overlay g.pattern path').first();
  const outlines = page.locator('svg.overlay g.pattern path').nth(1);
  const patches = async () => (await pathOf(outlines)).split('M').length - 1;
  const actions = page.locator('.pattern-actions');

  await paintAPatch(page);
  await expect(button(page.locator('.tools'), 'Decorate')).toHaveAttribute('aria-pressed', 'true');
  const swatches = page.locator('.swatches').getByRole('button');
  await expect(swatches).toHaveCount(8);
  const knob = page.getByRole('slider', { name: 'Pattern angle' });
  for (const target of [...(await swatches.all()), knob]) {
    const box = (await target.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(TARGET_PX);
    expect(box.height).toBeGreaterThanOrEqual(TARGET_PX);
  }
  const honeycomb = button(page, 'honeycomb');
  await honeycomb.click();
  await expect(honeycomb).toHaveAttribute('aria-pressed', 'true');

  // The angle goes by steps of 15 degrees, by the mouse and by the keys.
  const [x, y] = await middleOf(knob);
  await drag(page, line([x + 20, y], [x + 20 * Math.cos(0.7), y - 20 * Math.sin(0.7)], 4));
  await expect(knob).toHaveAttribute('aria-valuenow', '45');
  await knob.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(knob).toHaveAttribute('aria-valuenow', '30');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(knob).toHaveAttribute('aria-valuenow', '0');
  await page.getByRole('slider', { name: 'Density' }).focus();
  await page.keyboard.press('Home');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  expect(await read(page, 's.patternDensity')).toBeCloseTo(0.5, 6);
  await expect(button(page, 'Round')).toHaveAttribute('aria-pressed', 'true');

  // A drag on the paper lays a patch as large as the drag, with the holes it will make.
  const px = 1 / (await unitNow(page));
  const first = await pointOnScreen(page, [0.6, 0.15]);
  await drag(page, line(first, right(first, 0.12 * px), 14));
  expect(await patches()).toBe(1);
  await expect(actions).toBeVisible();
  const one = await pathOf(holes);
  expect(one.length).toBeGreaterThan(10);
  const second = await pointOnScreen(page, [0.8, 0.12]);
  await drag(page, line(second, right(second, 0.12 * px), 14));
  expect(await patches()).toBe(2);
  expect(await pathOf(holes)).not.toBe(one);
  // From inside, a drag moves a patch; from its edge it makes it larger.
  const laid = await pathOf(outlines);
  const grabbed = right(second, 5);
  await drag(page, line(grabbed, [grabbed[0], grabbed[1] + 0.03 * px], 14));
  const moved = await pathOf(outlines);
  expect(moved).not.toBe(laid);
  expect(await patches()).toBe(2);
  const middle: Vec2 = [second[0], second[1] + 0.03 * px];
  await drag(page, line(right(middle, 0.12 * px), right(middle, 0.14 * px), 14));
  expect(await pathOf(outlines)).not.toBe(moved);
  expect(await patches()).toBe(2);
  const round = await pathOf(outlines);
  await button(page, 'Square').click();
  await drawn(page);
  expect(await pathOf(outlines)).not.toBe(round);
  await button(page, 'Round').click();
  await drawn(page);
  expect(await pathOf(outlines)).toBe(round);

  // The check makes one cut of both, and Undo and Redo take it as one.
  await button(page, 'Cut the pattern').click();
  await expect.poll(() => cutCount(page)).toBe(1);
  const [cut] = await cutsOf(page);
  expect(cut).toMatchObject({ tool: 'pattern', spec: { motif: 'honeycomb', angle: 0 } });
  expect(cut?.tool === 'pattern' && cut.spec.patches).toHaveLength(2);
  await expect(actions).toBeHidden();
  expect(await patches()).toBe(0);
  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(0);
  await redo(page).click();
  await expect.poll(() => cutCount(page)).toBe(1);

  // A patch beside the paper has no holes: Enter drops it and cuts nothing.
  const wedge = await read<Vec2[]>(page, 's.history.plan.wedge');
  const rim = between(wedge[1]!, wedge[2]!);
  const beside = await pointOnScreen(page, [rim[0] * 1.25, rim[1] * 1.25]);
  await page.mouse.click(...beside);
  await drawn(page);
  expect(await patches()).toBe(1);
  expect(await pathOf(holes)).toBe('');
  await page.keyboard.press('Enter');
  await expect.poll(patches).toBe(0);
  expect(await cutCount(page)).toBe(1);

  // Esc drops one, and another tool cuts it.
  const spot = await pointOnScreen(page, [0.3, 0.1]);
  await page.mouse.click(...spot);
  await expect.poll(patches).toBe(1);
  await page.keyboard.press('Escape');
  await expect.poll(patches).toBe(0);
  await page.waitForTimeout(NOT_DOUBLE_MS);
  await page.mouse.click(...spot);
  await expect.poll(async () => (await pathOf(holes)).length).toBeGreaterThan(10);
  await button(page.locator('.tools'), 'Scissors').click();
  await expect.poll(() => cutCount(page)).toBe(2);

  // Unfold cuts one that is still waiting.
  await paintAPatch(page);
  await page.mouse.click(...(await pointOnScreen(page, [0.7, 0.33])));
  await expect.poll(async () => (await pathOf(holes)).length).toBeGreaterThan(10);
  expect(await cutCount(page)).toBe(2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await unfold(page);
  expect(await cutCount(page)).toBe(3);
  expect(errors).toEqual([]);
});
