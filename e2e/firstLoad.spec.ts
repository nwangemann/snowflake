import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { parse } from 'acorn';

// What the built page loads before the app can start, read from the files as they are served.

/** The most JavaScript the first load may hold, in bytes gzipped. */
const FIRST_LOAD_MOST = 350_000;
/**
 * The parts that load late, by the name of their chunk, and the least each weighs in bytes gzipped.
 * A chunk far below what it was has lost its modules to the first load.
 */
const LATE = {
  surprise: 10_000,
  decoratePart: 6_000,
  cardPart: 1_500,
  copyPart: 2_000,
  loupe: 800,
} as const;

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The files a script imports at once, as it names them; not those it imports when asked. */
function importsOf(code: string): string[] {
  const { body } = parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
  return body.flatMap((node) =>
    (node.type === 'ImportDeclaration' ||
      node.type === 'ExportNamedDeclaration' ||
      node.type === 'ExportAllDeclaration') &&
    typeof node.source?.value === 'string'
      ? [node.source.value]
      : [],
  );
}

test('the first load is under its line, and the late parts are not in it', async ({ request }) => {
  const read = async (path: string, type = 'javascript'): Promise<string> => {
    const answer = await request.get(path);
    // A file that is not there is answered with the page itself.
    expect(answer.headers()['content-type'], path).toContain(type);
    return answer.text();
  };
  const html = await read('/', 'html');
  // Scripts, and whatever scripts a link asks for ahead of time.
  const waiting = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+\.js)"/g)].map(
    (found) => found[1]!,
  );
  expect(waiting.length).toBeGreaterThan(0);

  // The folder of the built files, wherever the build is served from.
  const folder = waiting[0]!.slice(0, waiting[0]!.lastIndexOf('/') + 1);

  const first = new Map<string, string>();
  for (let path = waiting.pop(); path !== undefined; path = waiting.pop()) {
    if (first.has(path)) continue;
    const code = await read(path);
    first.set(path, code);
    for (const file of importsOf(code))
      waiting.push(new URL(file, new URL(path, 'http://page')).pathname);
  }

  const names = [...first.keys()].map(nameOf);
  const scripts = [...first.values()].join('\n');
  for (const [part, least] of Object.entries(LATE)) {
    const file = new RegExp(`\\b${part}-[\\w-]+\\.js`).exec(scripts)?.[0];
    expect(file, `${part}: a chunk the first load can ask for`).toBeDefined();
    expect(names, `${part}: not in the first load`).not.toContain(file);
    const size = gzipSync(await read(`${folder}${file}`)).length;
    expect(size, `${part}: bytes gzipped`).toBeGreaterThan(least);
  }

  const total = [...first.values()].reduce((sum, code) => sum + gzipSync(code).length, 0);
  expect(total, `bytes gzipped of ${names.join(', ')}`).toBeLessThanOrEqual(FIRST_LOAD_MOST);
});
