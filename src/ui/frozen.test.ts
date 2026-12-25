import { describe, expect, it } from 'vitest';
import { LABEL } from './constants.ts';
import { BELL_CHIMES } from './sound.ts';

// A flake picks its line and its bell by the remainder of its hash by how many there are, so one
// more or one fewer gives snowflakes already saved and sent another line or another bell. A
// failure here means that: put the list back, do not change the number.
describe('the lists a flake picks from', () => {
  it('holds three lines for the card', () => {
    expect(LABEL.lines).toHaveLength(3);
  });

  it('holds ten bells, in a fixed order', () => {
    expect(BELL_CHIMES.map((places) => places.join(''))).toEqual([
      '012',
      '013',
      '014',
      '023',
      '024',
      '034',
      '123',
      '124',
      '134',
      '234',
    ]);
  });
});
