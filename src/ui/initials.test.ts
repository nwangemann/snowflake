import { afterEach, describe, expect, it, vi } from 'vitest';
import { INITIALS_KEY } from '../state/constants.ts';
import { INITIALS } from './constants.ts';
import { keepInitials, keptInitials, lettersOf, tidyInitials } from './initials.ts';

const FAMILY = '👨‍👩‍👧‍👦';
const FLAG = '🇳🇴';
const WAVE = '👋🏽';

/** Runs `check` with the browser's own splitting, then without it. */
function bothWays(check: () => void): void {
  check();
  vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
  check();
  vi.unstubAllGlobals();
}

function fail(): never {
  throw new Error('no storage');
}

afterEach(() => vi.unstubAllGlobals());

describe('tidyInitials', () => {
  it('keeps up to three letters as they were typed', () => {
    bothWays(() => {
      expect(tidyInitials('')).toBe('');
      expect(tidyInitials('jRs')).toBe('jRs');
      expect(tidyInitials('JRSmith')).toBe('JRS');
      expect(tidyInitials(' J R\tS\n')).toBe('JRS');
    });
  });

  it('counts letters as a reader does, in any script', () => {
    bothWays(() => {
      expect(tidyInitials('E\u0301A\u030aO\u0308U')).toBe('ÉÅÖ');
      expect(tidyInitials('אבגד')).toBe('אבג');
      expect(tidyInitials('معن')).toBe('معن');
      expect(tidyInitials('김민준서')).toBe('김민준');
      expect(tidyInitials('𠮷田茂子')).toBe('𠮷田茂');
      expect(tidyInitials(`${FAMILY}${FLAG}${WAVE}A`)).toBe(`${FAMILY}${FLAG}${WAVE}`);
      expect(lettersOf(`${FAMILY}${FLAG}${WAVE}`)).toHaveLength(3);
    });
  });

  it('drops what has no shape, and marks piled on a letter', () => {
    bothWays(() => {
      expect(tidyInitials('\u202eA\u200b\u2066B\u0000')).toBe('AB');
      expect(tidyInitials('\u200d\u0301')).toBe('');
      const piled = tidyInitials(`x${'\u0335'.repeat(60)}y`);
      expect(piled).toBe(`x${'\u0335'.repeat(INITIALS.marks)}y`);
      expect([...tidyInitials(`x${'\u200d'.repeat(150)}`)].length).toBeLessThanOrEqual(
        INITIALS.points,
      );
    });
  });

  it('says the same of what it has tidied', () => {
    for (const text of ['J. R.', 'क् ष', `${FAMILY}${FLAG}`, `x${'\u0335'.repeat(60)}`]) {
      const once = tidyInitials(text);
      expect(tidyInitials(once)).toBe(once);
    }
  });
});

describe('the initials kept on the device', () => {
  it('are there for the next picture, and leave nothing behind when emptied', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    });
    expect(keptInitials()).toBe('');
    keepInitials('JRSmith');
    expect([...kept]).toEqual([[INITIALS_KEY, 'JRS']]);
    expect(keptInitials()).toBe('JRS');
    // What is in storage is not trusted.
    kept.set(INITIALS_KEY, 'far too long\n');
    expect(keptInitials()).toBe('far');
    keepInitials(' ');
    expect(kept.size).toBe(0);
  });

  it('hold until the page closes where storage takes nothing', () => {
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail });
    expect(keptInitials()).toBe('');
    keepInitials('AB');
    expect(keptInitials()).toBe('AB');
    keepInitials('');
    expect(keptInitials()).toBe('');
  });
});
