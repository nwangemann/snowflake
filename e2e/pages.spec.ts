import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import type { Vec2 } from '../src/core/symmetry.ts';
import {
  button,
  card,
  copied,
  cutCount,
  DESKTOP,
  docOf,
  drag,
  inMode,
  line,
  read,
  toScreen,
  unfold,
  whenOpen,
  whenSaved,
  withoutShareSheet,
} from './app.ts';

// The app under a folder of an address, as GitHub Pages serves a project: built for such an address,
// and served by a host that answers 404 for whatever is not there and knows nothing outside the
// folder. `vite preview` answers a missing file with the page, which would hide one.

const FOLDER = '/snowflake/';
/** The address the build is told; its tags name it, wherever the test then serves the files. */
const SITE = `https://example.org${FOLDER}`;
const ROOT = fileURLToPath(new URL('..', import.meta.url));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
};

/** The width and height a PNG file states. */
const sizeOf = (png: Buffer): number[] => [png.readUInt32BE(16), png.readUInt32BE(20)];

test.use({ viewport: DESKTOP, contextOptions: { reducedMotion: 'reduce' } });
// One worker for the file: each engine's build is made once.
test.describe.configure({ mode: 'default' });

let files = '';
let server: Server | undefined;
let home = '';
/** The paths that were asked for and are not there. */
const missing: string[] = [];

test.beforeAll(async () => {
  files = await mkdtemp(join(tmpdir(), 'snowflake-pages-'));
  // Each engine builds into a folder of its own, so they may build at the same time.
  const build = ['build', '--outDir', files, '--emptyOutDir', '--bypass-lock'];
  await promisify(execFile)(process.execPath, ['node_modules/vite/bin/vite.js', ...build], {
    cwd: ROOT,
    env: { ...process.env, SITE_URL: SITE },
  });
  const host = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://host');
    const file = pathname === FOLDER ? 'index.html' : normalize(pathname.slice(FOLDER.length));
    const found =
      pathname.startsWith(FOLDER) && !file.startsWith('..')
        ? readFile(join(files, file))
        : Promise.reject(new Error('outside the folder'));
    found.then(
      (bytes) => {
        response.writeHead(200, {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        });
        response.end(bytes);
      },
      () => {
        missing.push(pathname);
        response.writeHead(404).end();
      },
    );
  });
  server = host;
  await new Promise<void>((done) => host.listen(0, '127.0.0.1', done));
  home = `http://127.0.0.1:${(host.address() as AddressInfo).port}${FOLDER}`;
});

test.beforeEach(() => {
  missing.length = 0;
});

test.afterAll(async () => {
  server?.closeAllConnections();
  await new Promise((done) => (server ? server.close(done) : done(undefined)));
  await rm(files, { recursive: true, force: true });
});

test('under a folder, the paper is cut, unfolded, sent as a link and found after a reload @every-engine', async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await withoutShareSheet(page);
  await page.goto(`${home}?debug`);
  await whenOpen(page);

  const across: [Vec2, Vec2] = [
    [0.75, -0.05],
    [0.97, 0.22],
  ];
  await drag(page, await toScreen(page, line(...across, 20)));
  await expect.poll(() => cutCount(page)).toBe(1);
  const doc = await docOf(page);
  await whenSaved(page);
  await page.reload();
  await whenOpen(page);
  expect(await docOf(page)).toEqual(doc);

  // Decorate and Surprise are files of their own, asked for later.
  await button(page, 'Decorate').click();
  await expect(page.locator('.decor-tiles button').first()).toBeVisible();

  await unfold(page);
  await button(card(page), 'Share').click();
  await expect.poll(async () => (await copied(page)).length).toBe(1);
  const link = (await copied(page))[0]!;
  expect(link.startsWith(`${home}#f=`)).toBe(true);

  const theirs = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce' });
  const other = await theirs.newPage();
  other.on('pageerror', (error) => errors.push(String(error)));
  await other.goto(link.replace('#', '?debug#'));
  for (const again of [false, true]) {
    if (again) await other.reload();
    await whenOpen(other);
    await inMode(other, 'present');
    expect(await read(other, 's.origin')).toBe('shared');
    expect(await docOf(other)).toEqual(doc);
  }
  await theirs.close();

  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});

test('the page names its icons and the picture of a pasted link, and they are there', async ({
  request,
}) => {
  const html = await (await request.get(home)).text();
  const property = (name: string): string | undefined =>
    new RegExp(`<meta\\s+property="${name}"\\s+content="([^"]*)"`).exec(html)?.[1];
  expect(property('og:url')).toBe(SITE);
  expect(property('og:image')).toBe(`${SITE}social-card.jpg`);
  for (const name of ['og:type', 'og:site_name', 'og:title', 'og:image:alt'])
    expect(property(name), name).toBeTruthy();
  expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');

  const icons = [
    ...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]* href="([^"]+)"/g),
  ].map((found) => found[1]!);
  expect(icons).toEqual(
    ['favicon-32.png', 'favicon.svg', 'apple-touch-icon.png'].map((name) => FOLDER + name),
  );
  for (const path of [...icons, `${FOLDER}social-card.jpg`]) {
    const answer = await request.get(new URL(path, home).href);
    expect(answer.status(), path).toBe(200);
    if (path.endsWith('.png'))
      expect(sizeOf(await answer.body()), path).toEqual(
        path.includes('32') ? [32, 32] : [180, 180],
      );
  }
});

interface Manifest {
  start_url: string;
  scope: string;
  icons: { src: string; sizes: string; purpose?: string }[];
}

test('the web manifest and its icons are there, and it opens the page without a link @every-engine', async ({
  page,
  request,
}) => {
  await page.goto(home);
  const address = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(address).toBe(`${FOLDER}manifest.webmanifest`);
  const answer = await request.get(new URL(address!, home).href);
  expect(answer.status()).toBe(200);
  const manifest = (await answer.json()) as Manifest;
  // Every address in it is read from the manifest's own.
  const full = (path: string): string => new URL(path, answer.url()).href;
  expect(full(manifest.start_url)).toBe(home);
  expect(full(manifest.scope)).toBe(home);

  expect(manifest.icons.map(({ sizes, purpose }) => [sizes, purpose ?? 'any'])).toEqual([
    ['192x192', 'any'],
    ['512x512', 'any'],
    ['512x512', 'maskable'],
  ]);
  for (const { src, sizes } of manifest.icons) {
    const icon = await request.get(full(src));
    expect(icon.status(), src).toBe(200);
    expect(sizeOf(await icon.body()).join('x'), src).toBe(sizes);
  }
});

test('Chromium finds nothing that keeps the page from being installed', async ({
  playwright,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium says what it asks of an installed app');
  // The whole browser, with a profile of its own: a private window can install nothing, and the
  // small headless build does not look.
  const context = await playwright.chromium.launchPersistentContext('', { channel: 'chromium' });
  try {
    const page = await context.newPage();
    await page.goto(home);
    const devtools = await context.newCDPSession(page);
    const { url, errors } = await devtools.send('Page.getAppManifest');
    expect(url).toBe(`${home}manifest.webmanifest`);
    expect(errors).toEqual([]);
    expect(await devtools.send('Page.getInstallabilityErrors')).toEqual({
      installabilityErrors: [],
    });
  } finally {
    await context.close();
  }
});

test('the license texts of the libraries in the scripts are beside the page', async ({
  request,
}) => {
  const answer = await request.get(`${home}licenses.txt`);
  expect(answer.status()).toBe(200);
  const text = await answer.text();
  for (const name of ['three', 'react', 'react-dom', 'zustand', 'clipper2-ts', 'earcut'])
    expect(text, name).toMatch(new RegExp(`^${name} \\d`, 'm'));
  expect(text).toContain('Permission is hereby granted');
});

test('a build that is not told its address names none', async ({ request }) => {
  test.skip(!!process.env.SITE_URL, 'the build under test was told one');
  const html = await (await request.get('/')).text();
  expect(html).toContain('property="og:title"');
  expect(html).not.toMatch(/og:(url|image)|link-preview|example\.org/);
});
