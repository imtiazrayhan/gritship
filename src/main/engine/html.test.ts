import { describe, expect, it } from 'vitest';
import { pieces, uncoded, wordsOf } from './html';

/** The tags of a page as short words: `a` opens, `/a` closes. */
const tags = (html: string) =>
  [...pieces(html)].flatMap((one) =>
    one.kind === 'words' ? [] : [one.kind === 'open' ? one.name : `/${one.name}`],
  );
const first = (html: string) => {
  const [one] = pieces(html);
  return one?.kind === 'open' ? one.at : null;
};

describe('pieces', () => {
  it('takes a page apart into tags and words', () => {
    expect([...pieces('<!doctype html><P Class=x>One &amp; two<br/></p>')]).toEqual([
      { kind: 'open', name: 'p', at: { class: 'x' } },
      { kind: 'words', words: 'One & two', of: null },
      { kind: 'open', name: 'br', at: {} },
      { kind: 'close', name: 'p' },
    ]);
  });

  it('reads the attributes of a tag in each form that a page can write them in', () => {
    expect(first(`<meta name="robots" CONTENT='a > b' data-x=1/2 hidden name="other">`)).toEqual({
      name: 'robots',
      content: 'a > b',
      'data-x': '1/2',
      hidden: '',
    });
    expect(first('<a href = "https://example.org/?a=1&amp;b=2" >')).toEqual({
      href: 'https://example.org/?a=1&b=2',
    });
  });

  it('sees no tag in a comment, in a script or in a title, and none in a sum', () => {
    expect(tags('<!-- <b> --><i>')).toEqual(['i']);
    expect(tags('<script>if (a<b) "<p>"</script ><i>')).toEqual(['script', '/script', 'i']);
    expect([...pieces('<title>A <b> &amp; c</title>')][1]).toEqual({
      kind: 'words',
      words: 'A <b> & c',
      of: 'title',
    });
    expect(tags('1 < 2 and <3 <i>')).toEqual(['i']);
  });

  it('leaves out what is cut off in the middle of a tag', () => {
    for (const cut of ['<a href="https://exam', '<!-- a comment', '<style', '<!doc']) {
      expect(wordsOf(`Hello ${cut}`)).toBe('Hello');
    }
    expect(wordsOf('Hello <style>p { color: red')).toBe('Hello');
  });

  it('is not held up by a page that is made for it', () => {
    const many = 300_000;
    for (const page of [
      '<'.repeat(many),
      '<a '.repeat(many),
      '<a b="'.repeat(many),
      `<a ${"b='".repeat(many)}`,
      `<a ${'b '.repeat(many)}`,
      `<a b${' '.repeat(many)}`,
      `x${' '.repeat(many)}x`,
      '<p> '.repeat(many),
      '<!--'.repeat(many),
      '<title>'.repeat(many),
      '&#1'.repeat(many),
    ]) {
      const began = performance.now();
      wordsOf(page);
      expect(performance.now() - began, page.slice(0, 12)).toBeLessThan(2_000);
    }
  });
});

describe('uncoded', () => {
  it('reads the letters that are written as codes, and leaves a code that nobody knows', () => {
    expect(uncoded('Gr&uuml;&szlig;e &#8212; &#x1F600; &quot;hi&quot;&nbsp;!')).toBe(
      'Grüße — 😀 "hi"\u00a0!',
    );
    expect(uncoded('&unknown; &; & a &#0; &#xD800; &#9999999;')).toBe(
      '&unknown; &; & a \ufffd \ufffd \ufffd',
    );
  });
});

describe('wordsOf', () => {
  it('gives the words of a mail line by line, without its styles and scripts', () => {
    const page = `<html><head><title>Invoice</title><style>p { color: red }</style></head>
      <body><div>Hello   Kim,</div><p>your card <b>was</b>
      refused.</p><table><tr><td>Total</td><td>5&nbsp;€</td></tr></table>
      <ul><li>One</li><li>Two</li></ul><script>track("you")</script></body></html>`;

    expect(wordsOf(page)).toBe(
      'Hello Kim,\n\nyour card was refused.\n\nTotal 5\u00a0€\n\nOne\n\nTwo',
    );
  });

  it('makes no tag of words that were written as codes', () => {
    expect(wordsOf('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')).toBe(
      '<script>alert(1)</script>',
    );
  });
});
