// What an installed app takes from the manifest is what the page itself says and shows.

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { colors } from '../src/design/tokens.ts';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const manifest = JSON.parse(read('public/manifest.webmanifest')) as Record<string, unknown>;
const page = read('index.html');
const meta = (name: string): string | undefined =>
  new RegExp(`<meta\\s+(?:name|property)="${name}"\\s+content="([^"]*)"`).exec(page)?.[1];

it('the manifest has the colors of the palette, and so has the page', () => {
  expect(manifest).toMatchObject({ background_color: colors.night, theme_color: colors.night });
  expect(meta('theme-color')).toBe(colors.night);
});

it('the manifest has the name and the description of the page', () => {
  const name = meta('og:site_name');
  expect(manifest).toMatchObject({ name, short_name: name, description: meta('description') });
});

it('the installed app opens the address without a link', () => {
  expect(manifest).toMatchObject({ start_url: './', scope: './', display: 'standalone' });
});
