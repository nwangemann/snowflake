// The title and a pasted link say what the opening screen says, word for word.

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

it('the title and the title of a pasted link hold the opening line', () => {
  const line = /ARRIVAL = \{\s*line: '([^']+)'/.exec(read('src/ui/constants.ts'))?.[1];
  expect(line).toBeTruthy();
  const page = read('index.html');
  const title = `Snowflake: ${line}`;
  expect(/<title>([^<]*)</.exec(page)?.[1]).toBe(title);
  expect(/property="og:title"\s+content="([^"]*)"/.exec(page)?.[1]).toBe(title);
});
