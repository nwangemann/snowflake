import { parse } from 'acorn';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';

// The fault page speaks to browsers older than the app can run in, so what the build makes of it must
// still be read by them: one word of newer syntax and they show a blank page. The minifier may
// write a newer form than the source has (`inset` for four edges), hence the built page.

/** Every CSS property the page uses. All of them are older than module scripts. */
const OLD_PROPERTIES = new Set(
  `
  background border border-radius box-sizing color cursor display font font-size font-weight
  height left margin margin-bottom margin-top max-width min-height outline outline-offset
  overflow padding position text-align top width z-index
`
    .trim()
    .split(/\s+/),
);
/** Forms of selectors, values and rules that a browser of that time drops, with the whole rule. */
const NEW_CSS =
  /:is\(|:where\(|:has\(|:not\([^)]*,|min\(|max\(|clamp\(|var\(|env\(|@|&|#[\da-f]{8}\b/i;

/** Where `text` stands in the page, which holds it once. */
function onlyPlace(html: string, text: string): number {
  expect(html.split(text)).toHaveLength(2);
  return html.indexOf(text);
}

describe('the fault page as built', () => {
  let html = '';
  beforeAll(async () => {
    const built = await build({ logLevel: 'silent', build: { write: false } });
    const files = [built].flat().flatMap((one) => ('output' in one ? one.output : []));
    const page = files.find((file) => file.fileName === 'index.html');
    html = page?.type === 'asset' ? String(page.source) : '';
  }, 60_000);

  it('has a script that is ES5', () => {
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(scripts).toHaveLength(1);
    expect(() => parse(scripts[0]?.[1] ?? '', { ecmaVersion: 5 })).not.toThrow();
  });

  it('has a style that is as old', () => {
    const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((found) => found[1] ?? '');
    expect(styles).toHaveLength(2);
    for (const css of styles) {
      expect(css).not.toMatch(NEW_CSS);
      const names = [...css.matchAll(/[{;]\s*([a-z-]+)\s*:/g)].map((found) => found[1] ?? '');
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((name) => !OLD_PROPERTIES.has(name))).toEqual([]);
    }
  });

  it('comes before the style sheet, which would hold it back, and knows both files', () => {
    expect(onlyPlace(html, 'data-app="script"')).toBeGreaterThan(onlyPlace(html, '<script>'));
    expect(onlyPlace(html, 'rel="stylesheet"')).toBeGreaterThan(onlyPlace(html, 'id="fault"'));
    expect(onlyPlace(html, 'data-app="style"')).toBeGreaterThan(onlyPlace(html, 'id="fault"'));
  });
});
