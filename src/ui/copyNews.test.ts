import { describe, expect, it } from 'vitest';
import { copyFileName, opened } from './copyNews.ts';

const merged = (counts: object) =>
  opened({
    is: 'merged',
    came: 0,
    here: 0,
    refused: 0,
    unread: 0,
    lacking: 0,
    newer: 0,
    ...counts,
  });

describe('what is said of a copy', () => {
  it('names the file by the day', () => {
    expect(copyFileName(new Date(2027, 0, 5, 23, 59))).toBe('snowflakes-2027-01-05.json');
  });

  it('counts what came in, was here and could not be read', () => {
    expect(merged({})).toBe('There is nothing in this copy.');
    expect(merged({ came: 12 })).toBe('12 came in.');
    expect(merged({ here: 1 })).toBe('1 was here already.');
    expect(merged({ came: 2, here: 3, unread: 1, refused: 1 })).toBe(
      '2 came in, 3 were here already, 2 could not be read.',
    );
  });

  it('tells a paper that lacks undone cuts from one that could not be read', () => {
    expect(merged({ came: 1, unread: 1, lacking: 1, newer: 1 })).toBe(
      '1 came in. 1 had undone cuts that could not be read. A newer version of Snowflake can read ' +
        'more of it. Reload the page, then open it again.',
    );
  });

  it('says of a file it did not open that what is saved is safe', () => {
    for (const is of ['newer', 'large', 'broken', 'failed'] as const)
      expect(opened({ is })).toContain('What is saved here has not changed.');
  });

  it('says nothing of what is saved when the opening was cut short: nobody has looked', () => {
    expect(opened({ is: 'stopped' })).toBe(
      'Opening the copy was cut short. Reload the page, then open it again.',
    );
  });

  it('says it of a refusal only when it was read back', () => {
    const [same, not] = [true, false].map((unchanged) => opened({ is: 'refused', unchanged }));
    expect(same).toContain('What is saved here has not changed.');
    expect(not).toContain('What was saved here may be gone');
    expect(not).not.toContain('has not changed');
  });
});
