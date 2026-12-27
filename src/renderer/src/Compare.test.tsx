// The pictures of a change, drawn as text without a window.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Pictures } from '../../shared/board';
import { Compare, Pairs } from './Compare';
import { caption, TAKING } from './picturing';

const at = '2026-12-25T10:00:00.000Z';
const page = { page: '/', before: true, width: 1280, height: 640 };
const some: Extract<Pictures, { ok: true }> = { ok: true, at, pages: [page], more: 0 };
const src = (one: string) => `data:image/jpeg;base64,${one}`;
const drawn = (pictures: Pictures | undefined, taking = false) =>
  renderToStaticMarkup(
    <Compare id={4} pictures={pictures} taking={taking} ask={() => Promise.resolve([])} />,
  );

describe('Pairs', () => {
  const pages = [page, { ...page, page: '/new', before: false }];
  const of = (pairs: { before: string | null; after: string }[]) =>
    renderToStaticMarkup(<Pairs pictures={{ ...some, pages }} pairs={pairs} large={false} />);

  it('shows a page before and after, and a new page alone', () => {
    const html = of([
      { before: src('a'), after: src('b') },
      { before: null, after: src('c') },
    ]);
    expect([...html.matchAll(/<figcaption>([^<]*)/g)].map(([, one]) => one)).toEqual([
      'Before',
      'After',
      'New page',
    ]);
    expect([...html.matchAll(/ src="([^"]*)"/g)].map(([, one]) => one)).toEqual(
      ['a', 'b', 'c'].map(src),
    );
    expect(html).toContain('alt="Before: /"');
  });

  it('keeps the room of each picture free until it is there', () => {
    const html = of([]);
    expect(html).not.toContain('<img');
    expect(html.match(/aspect-ratio:1280 \/ 640/g)).toHaveLength(3);
  });
});

describe('Compare', () => {
  it('draws nothing for a change without pictures', () => {
    expect(drawn(undefined)).toBe('');
  });

  it('says that they are taken, and has a button only when there is something to enlarge', () => {
    expect(drawn(undefined, true)).toContain(TAKING);
    expect(drawn(some, true)).not.toContain('<figure');
    expect(drawn(some)).toContain('Show larger');
    const none = drawn({ ok: false, at, why: 'same', detail: null });
    expect(none).toContain('No page of your website looks different with this change.');
    expect(none).not.toContain('<button');
  });
});

describe('caption', () => {
  it('counts the pages, and says what is missing in the pictures', () => {
    expect(caption(some)).toBe('This page looks different with the change.');
    expect(caption({ ...some, pages: [page, page], more: 1 })).toBe(
      'These pages look different with the change. The change touches 1 more page.',
    );
    expect(caption({ ...some, more: 8, away: true })).toBe(
      'This page looks different with the change. The change touches 8 more pages. GritShip took the pictures without the internet, so pictures, fonts and styles from other hosts are missing in them.',
    );
  });

  it('gives a reason for each way in which there are none', () => {
    const why = (one: 'before' | 'pages' | 'failed', detail: string | null = null) =>
      caption({ ok: false, at, why: one, detail });
    expect(why('before')).toMatch(/could not be built without this change/);
    expect(why('pages')).toMatch(/needs a build that writes HTML files/);
    expect(why('failed')).toBe('GritShip could not take pictures of this change.');
    expect(why('failed', 'no room')).toBe(
      'GritShip could not take pictures of this change: "no room".',
    );
  });
});
