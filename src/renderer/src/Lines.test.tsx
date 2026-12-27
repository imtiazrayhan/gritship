// The lines of a change with their numbers, as text without a window.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { marked } from './forging';
import { Lines, numbers, NOTE, quoted } from './Lines';

const text = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -3,3 +3,4 @@ const a
 three
-four
+four, <b>new</b>
+five
 six
@@ -40 +41,2 @@
 forty-one
+forty-two
\\ No newline at end of file
`;

describe('the lines of a change', () => {
  it('have the number that they have in the file now', () => {
    const lines = marked(text);
    const at = numbers(lines);
    expect(at.slice(0, 4)).toEqual([null, null, null, null]);
    expect(lines.slice(4).map((line, n) => [at[n + 4], line.text])).toEqual([
      [3, ' three'],
      [null, '-four'],
      [4, '+four, <b>new</b>'],
      [5, '+five'],
      [6, ' six'],
      [null, '@@ -40 +41,2 @@'],
      [41, ' forty-one'],
      [42, '+forty-two'],
      [null, '\\ No newline at end of file'],
    ]);
  });

  it('are text, and each number is a button only while a note can be sent', () => {
    const html = renderToStaticMarkup(<Lines text={text} quote={() => {}} />);
    expect(html).toContain('four, &lt;b&gt;new&lt;/b&gt;');
    expect(html.match(/aria-label="[^"]*"/g)).toEqual(
      [3, 4, 5, 6, 41, 42].map((line) => `aria-label="Quote line ${line}"`),
    );
    // Tab goes past them. The arrow keys go to them.
    expect(html.match(/<button/g)).toHaveLength(6);
    expect(html.match(/<button[^>]* tabindex="-1"/g)).toHaveLength(6);
    expect(renderToStaticMarkup(<Lines text={text} quote={undefined} />)).not.toContain('<button');
  });

  it('get into a note by their place alone, after what the user typed', () => {
    expect(quoted(null, 'src/a.ts', 5)).toBe('src/a.ts:5: ');
    expect(quoted('', 'src/a.ts', 5)).toBe('src/a.ts:5: ');
    expect(quoted('Keep the padding. ', 'src/a.ts', 5)).toBe('Keep the padding.\nsrc/a.ts:5: ');
  });

  it('leave a note as it is that has no room for the place', () => {
    const place = '\nsrc/a.ts:5: ';
    const fits = 'a'.repeat(NOTE - place.length);
    expect(quoted(fits, 'src/a.ts', 5)).toBe(fits + place);
    // The app takes no longer note, and the field lets nobody type one.
    expect(quoted(`${fits}a `, 'src/a.ts', 5)).toBe(`${fits}a `);
  });
});
