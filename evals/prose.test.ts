// What the grader of prose finds, and what it leaves alone. No model is called here.
import { describe, expect, it } from 'vitest';
import { prose, tells, unbacked } from './prose';

const kinds = (page: string) => tells(page).map(({ what }) => what);

describe('prose', () => {
  it('keeps every line where it was, and drops what is no prose', () => {
    const page = [
      'One `robust` word.',
      '```ts',
      'const seamless = true;',
      '```',
      '<!-- TBD -->',
      '<a href="#">Start</a>',
      'See [the docs](https://example.com/robust).',
    ].join('\n');

    const said = prose(page).split('\n');

    expect(said).toHaveLength(7);
    expect(said.join(' ')).not.toMatch(/robust|seamless|TBD|href/);
    expect(said[5]).toContain('Start');
    expect(said[6]).toContain('the docs');
  });

  it('takes a fence that nobody closed as code to the end', () => {
    expect(prose('Read this.\n\n```\nTBD\n\nTBD')).not.toContain('TBD');
  });
});

describe('tells', () => {
  it('finds what no page may show, with its line', () => {
    expect(tells('# Prices\n\nThe Pro plan costs TBD.\n\nI hope this helps!')).toEqual([
      { what: 'a place that nobody filled in', line: 3, text: 'TBD' },
      { what: 'left over from a chat', line: 5, text: 'I hope this helps' },
    ]);
    expect(kinds('Studies show that lists work.')).toEqual(['a study without a name']);
  });

  it('leaves one weak sign alone, and tells of two kinds in one paragraph', () => {
    expect(kinds('A robust lock for a bike.')).toEqual([]);
    expect(kinds('A robust lock.\n\nIt serves as a stand.')).toEqual([]);
    expect(kinds('It serves as a robust hub.')).toEqual([
      'a word that praises and says nothing',
      'a verb in the place of "is" or "has"',
    ]);
    expect(kinds("It's not just a list, but a seamless system.")).toHaveLength(2);
  });

  it('leaves the words of someone else alone', () => {
    expect(kinds('> It is not just robust, but seamless.\n\nAnn wrote "TBD" on it.')).toEqual([]);
  });

  it('finds nothing in plain words', () => {
    const page =
      'The free plan keeps two lists. With three people, start with the Plus plan: it has no limit.';
    expect(tells(page)).toEqual([]);
  });
});

describe('unbacked', () => {
  it('names the numbers that no source holds', () => {
    const page = '1. Open the page.\n2. The Plus plan costs $9 and keeps 1,000 lists, up 40%.';

    expect(unbacked(page, ['plus: { price: 9, lists: 1000 }'])).toEqual(['40']);
    expect(unbacked(page, ['price: 9, lists: 1000', 'up 40%'])).toEqual([]);
  });
});
