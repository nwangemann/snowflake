import { describe, expect, it } from 'vitest';
import { hypot } from './vec.ts';

const sources = import.meta.glob<string>('../**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('hypot', () => {
  it('is the square root of the sum of squares', () => {
    expect(hypot(3, 4)).toBe(5);
    expect(hypot(0.1, 0.2)).toBe(Math.sqrt(0.1 * 0.1 + 0.2 * 0.2));
    expect(hypot(-6, 8)).toBe(10);
  });

  it('is the only way core measures a length', () => {
    const callers = Object.entries(sources)
      .filter(([path]) => !path.endsWith('.test.ts'))
      .filter(([, text]) => /Math\.hypot\s*\(/.test(text))
      .map(([path]) => path);
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(callers).toEqual([]);
  });
});
