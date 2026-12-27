// No window is opened here. The camera of these tests makes the points of a page from its text. What
// the real one does with a page was looked at by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  altered,
  beforeOf,
  keep,
  ofTask,
  pairs,
  part,
  picture,
  SHOWN,
  siteOf,
  sweep,
  TALL,
  TRIED,
  type Camera,
  type Shot,
} from './pictures';

const made: string[] = [];
const temp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-pictures-')));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const one of made.splice(0)) fs.rmSync(one, { recursive: true, force: true });
});

/** Writes files into a folder, and returns it. */
const put = (files: Record<string, string>, dir = temp()) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};
const tree = (dir: string) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => path.relative(dir, path.join(one.parentPath, one.name)))
    .sort();

describe('keep', () => {
  it('copies the website that a build left, from the usual places', async () => {
    for (const place of ['dist', 'out', 'build', '.vercel/output/static']) {
      const repo = put({
        [`${place}/index.html`]: 'home',
        [`${place}/a/b.css`]: 'x',
        'src.ts': '',
      });
      const to = path.join(temp(), 'site');
      expect(await keep(repo, to), place).toBe(true);
      expect(tree(to)).toEqual(['a/b.css', 'index.html']);
      expect(fs.readdirSync(path.dirname(to))).toEqual(['site']);
    }
  });

  it('finds none in a repo whose build is no website', async () => {
    const repo = put({ 'dist/index.js': '', 'build/icon.png': '', 'index.html': 'a source' });
    const to = path.join(temp(), 'site');
    expect(await keep(repo, to)).toBe(false);
    expect(fs.existsSync(to)).toBe(false);
  });

  // The build is code that an AI or a stranger wrote, and what it leaves is shown as a picture.
  it('follows no link out of the copy', async () => {
    const secret = put({ 'index.html': 'home', key: 'the secret of the user' });
    const repo = put({ 'dist/index.html': 'home' });
    fs.symlinkSync(path.join(secret, 'key'), path.join(repo, 'dist', 'key.html'));
    fs.symlinkSync(secret, path.join(repo, 'dist', 'all'));
    const to = path.join(temp(), 'site');
    expect(await keep(repo, to)).toBe(true);
    expect(tree(to)).toEqual(['index.html']);

    const linked = put({ 'package.json': '{}' });
    fs.symlinkSync(secret, path.join(linked, 'dist'));
    expect(await keep(linked, path.join(temp(), 'site'))).toBe(false);
  });
});

describe('altered', () => {
  const page = (text: string, style = 'a1b2') =>
    `<link href="/_astro/index.${style}.css"><p>${text}</p>`;

  it('names the pages whose text differs and the new ones, those near the front page first', async () => {
    const before = put({
      'index.html': page('home'),
      'blog/one/index.html': page('one'),
      'about.html': page('about'),
      'gone.html': page('gone'),
      '404.html': page('lost'),
    });
    const after = put({
      'index.html': page('home'),
      'blog/one/index.html': page('one, better'),
      'about.html': page('about us'),
      'new/index.html': page('new'),
      '404.html': page('lost and found'),
    });
    expect(await altered(before, after)).toEqual([
      { page: '/about', was: true, itself: true },
      { page: '/new/', was: false, itself: true },
      { page: '/blog/one/', was: true, itself: true },
    ]);
    expect(await altered(before, before)).toEqual([]);
  });

  // One changed style gives the file of all styles another name, and so every page another text.
  it('puts a page whose own text differs before those that only name another file', async () => {
    const before = put({
      '_astro/index.a1b2.css': 'p{}',
      'index.html': page('home'),
      'about.html': page('about'),
      'blog/one/index.html': page('one'),
    });
    const after = put({
      '_astro/index.c3d4.css': 'p{color:red}',
      'index.html': page('home', 'c3d4'),
      'about.html': page('about', 'c3d4'),
      'blog/one/index.html': page('one, better', 'c3d4'),
    });
    expect((await altered(before, after)).map((one) => [one.page, one.itself])).toEqual([
      ['/blog/one/', true],
      ['/', false],
      ['/about', false],
    ]);
  });

  it('counts a page that loads a file which kept its name and got another content', async () => {
    const [before, after] = ['p{}', 'b{}'].map((style) =>
      put({
        'style.css': style,
        'index.html': '<link href="/style.css">',
        'plain.html': '<p>nothing</p>',
      }),
    );
    expect(await altered(before ?? '', after ?? '')).toEqual([
      { page: '/', was: true, itself: false },
    ]);
  });
});

/** A page of one color, 32 points wide, on which `draw` can set the value of some points. */
const shot = (
  height: number,
  draw: (set: (x: number, y: number, to: number) => void) => void = () => {},
  more: Partial<Shot> = {},
): Shot => {
  const width = 32;
  const pixels = Buffer.alloc(width * height * 4, 0xff);
  draw((x, y, to) => pixels.fill(to, (y * width + x) * 4, (y * width + x) * 4 + 3));
  return { pixels, width, height, images: [], bare: false, away: false, ...more };
};

describe('part', () => {
  it('is nothing for a page that looks the same', () => {
    expect(part(shot(3000), shot(3000))).toBeNull();
    expect(part(shot(7), shot(7))).toBeNull();
  });

  it('is the rows around the difference, also for one point', () => {
    const now = shot(3000, (set) => set(31, 2000, 250));
    expect(part(shot(3000), now)).toEqual({ from: 1880, to: 2360 });
    const two = shot(3000, (set) => (set(0, 1000, 0), set(0, 1700, 0)));
    expect(part(shot(3000), two)).toEqual({ from: 872, to: 1832 });
    // A long one is cut, and the picture begins at its start.
    const all = shot(3000, (set) => (set(0, 500, 0), set(0, 2900, 0)));
    expect(part(shot(3000), all)).toEqual({ from: 376, to: 376 + TALL });
    const end = shot(3000, (set) => set(0, 2999, 0));
    expect(part(shot(3000), end)).toEqual({ from: 2872, to: 3000 });
  });

  it('begins where a page got longer or shorter', () => {
    expect(part(shot(1000), shot(1600))).toEqual({ from: 872, to: 1600 });
    expect(part(shot(1600), shot(1000))).toEqual({ from: 872, to: 1600 });
  });

  it('lets a picture in the page be drawn a little otherwise, and nothing outside of it', () => {
    const images = [{ left: 0, top: 100, right: 20, bottom: 200 }];
    // Some points are far off, and the mean of the square is not.
    const noise = (set: (x: number, y: number, to: number) => void) => {
      for (let n = 0; n < 8; n += 1) set(n, 120 + n, 205);
    };
    expect(part(shot(400), shot(400, noise, { images }))).toBeNull();
    expect(part(shot(400), shot(400, noise))).not.toBeNull();
    const other = shot(
      400,
      (set) => {
        for (let n = 0; n < 256; n += 1) set(n % 16, 112 + (n >> 4), 240);
      },
      { images },
    );
    expect(part(shot(400), other)).not.toBeNull();
  });
});

/** Draws a page as rows that hold the numbers of its text. */
const camera = (more: (page: string) => Partial<Shot> | null = () => ({})) => {
  const taken: string[] = [];
  const own: Camera = {
    take: async (site, page) => {
      taken.push(`${path.basename(site)} ${page}`);
      const extra = more(page);
      if (!extra) return null;
      const file = [page + '.html', page + 'index.html'].find((one) =>
        fs.existsSync(path.join(site, one)),
      );
      const text = fs.readFileSync(path.join(site, file ?? ''), 'utf8').replace(/<[^>]*>/g, '');
      return shot(
        600,
        (set) => [...text].forEach((one, x) => set(x, 300, one.charCodeAt(0))),
        extra,
      );
    },
    jpeg: (pixels, width, height) => {
      expect(pixels).toHaveLength(width * height * 4);
      return Buffer.from(`${width} x ${height}`);
    },
  };
  return { own, taken };
};
/** Two websites with these pages, in folders named before and after. */
const sites = (then: Record<string, string>, now: Record<string, string>) => {
  const dir = temp();
  return [put(then, path.join(dir, 'before')), put(now, path.join(dir, 'after'))] as const;
};

describe('picture', () => {
  it('writes the pages that look different, and leaves out one that only has another text', async () => {
    const [before, after] = sites(
      { 'index.html': 'home', 'a.html': '<i id="1">same</i>' },
      { 'index.html': 'house', 'a.html': '<i id="2">same</i>', 'new.html': 'new' },
    );
    const to = path.join(temp(), 'task-4');

    const did = await picture(before, after, to, camera().own);

    expect(did).toEqual({
      ok: true,
      at: expect.any(String) as string,
      pages: [
        // From 120 rows above the first difference to the end of the page.
        { page: '/', before: true, width: 32, height: 432 },
        { page: '/new', before: false, width: 32, height: 600 },
      ],
      more: 0,
    });
    expect(tree(to)).toEqual(['0-after.jpg', '0-before.jpg', '1-after.jpg']);
    expect(fs.statSync(path.join(to, '0-after.jpg')).mode & 0o777).toBe(0o600);
  });

  it('shows a few pages, looks at a few more, and counts the rest', async () => {
    const names = Array.from({ length: 12 }, (_, n) => `p${String(n).padStart(2, '0')}.html`);
    const all = (text: string) => Object.fromEntries(names.map((name) => [name, text]));
    const [before, after] = sites(all('one'), all('two'));
    const seen = camera();
    const did = await picture(before, after, temp(), seen.own);
    expect(did.ok && [did.pages.length, did.more]).toEqual([SHOWN, 12 - SHOWN]);

    const [same, other] = sites(all('<i id="1">x</i>'), all('<i id="2">x</i>'));
    const none = camera();
    expect(await picture(same, other, temp(), none.own)).toMatchObject({ ok: false, why: 'same' });
    expect(none.taken).toHaveLength(2 * TRIED);
  });

  it('says that nothing looks different when no page does, and opens no window for that', async () => {
    const [before, after] = sites({ 'index.html': 'home' }, { 'index.html': 'home' });
    const { own, taken } = camera();
    expect(await picture(before, after, temp(), own)).toMatchObject({ ok: false, why: 'same' });
    expect(taken).toEqual([]);
  });

  it('shows no page without its styles, except when the change took them', async () => {
    const [before, after] = sites({ 'index.html': 'home' }, { 'index.html': 'house' });
    const bare = camera(() => ({ bare: true }));
    expect(await picture(before, after, temp(), bare.own)).toMatchObject({ why: 'failed' });
    let n = 0;
    const lost = camera(() => ({ bare: (n += 1) === 1 }));
    expect(await picture(before, after, temp(), lost.own)).toMatchObject({ ok: true });
    const none = camera(() => null);
    expect(await picture(before, after, temp(), none.own)).toMatchObject({ why: 'failed' });
  });

  it('says when a page wanted something from another host', async () => {
    const [before, after] = sites({ 'index.html': 'home' }, { 'index.html': 'house' });
    const { own } = camera(() => ({ away: true }));
    expect(await picture(before, after, temp(), own)).toMatchObject({ ok: true, away: true });
  });

  it('ends between two pages when the owner stopped the project', async () => {
    const [before, after] = sites(
      { 'a.html': 'a', 'b.html': 'b' },
      { 'a.html': 'c', 'b.html': 'd' },
    );
    const { own, taken } = camera();
    const goes = vi.fn(() => taken.length === 0);
    await picture(before, after, temp(), own, goes);
    expect(taken).toEqual(['after /a', 'before /a']);
  });
});

describe('the pictures of a project', () => {
  const at = '2026-12-25T10:00:00.000Z';
  const page = { page: '/', before: true, width: 32, height: 480 };
  const project = (pictures: object, more: object = {}) => {
    const root = temp();
    const forged = {
      ...{ ok: true, at, by: 'claude', branch: 'gritship/task-4', folder: '~/x', more: 0 },
      files: [{ path: 'a', added: 1, removed: 1 }],
      pictures,
    };
    const words = { key: 'k', title: 'T', why: '', evidence: '', todo: '', done: '' };
    const task = { id: 4, ...words, priority: 'p2', auto: true, added: at, by: 'claude', forged };
    put(
      {
        'project.json': JSON.stringify({ repo: 'https://github.com/owner/thing', site: null }),
        'board.json': JSON.stringify({ tasks: [{ ...task, ...more }], last: null }),
      },
      path.join(root, 'thing'),
    );
    return root;
  };

  it('come to the page of the app as texts, by the number that each has', () => {
    const pages = [page, { ...page, page: '/../../secret', before: false }];
    const root = project({ ok: true, at, pages, more: 0 });
    const dir = ofTask(path.join(root, 'thing'), 4);
    put({ '0-before.jpg': 'a', '0-after.jpg': 'b', '1-after.jpg': 'c' }, dir);
    const as = (text: string) => `data:image/jpeg;base64,${Buffer.from(text).toString('base64')}`;
    expect(pairs('thing', 4, root)).toEqual([
      { before: as('a'), after: as('b') },
      { before: null, after: as('c') },
    ]);
    fs.rmSync(dir, { recursive: true });
    expect(pairs('thing', 4, root)).toEqual([]);
    expect(pairs('thing', 5, root)).toEqual([]);
    expect(pairs('../thing', 4, root)).toEqual([]);
  });

  it('are left out of a task when their record does not show', () => {
    for (const bad of [
      { ok: true, at, pages: [], more: 0 },
      { ok: true, at, pages: [{ ...page, height: 0 }], more: 0 },
      { ok: true, at, pages: [page, { ...page, width: 1e9 }], more: 0 },
      { ok: true, at: 'soon', pages: [page], more: 0 },
      { ok: false, at, why: 'other', detail: null },
    ]) {
      const root = project(bad);
      put({ '0-before.jpg': 'a', '0-after.jpg': 'b' }, ofTask(path.join(root, 'thing'), 4));
      expect(pairs('thing', 4, root), JSON.stringify(bad)).toEqual([]);
    }
  });

  it('go when nothing needs them, and an unchanged website goes a week after its last use', async () => {
    const folder = temp();
    const [used, old] = ['a'.repeat(40), 'b'.repeat(40)].map((one) => beforeOf(folder, one));
    put({ 'index.html': '' }, used);
    put({ 'index.html': '' }, old);
    const then = new Date(Date.now() - 8 * 24 * 60 * 60_000);
    fs.utimesSync(old ?? '', then, then);
    put({ 'index.html': '' }, siteOf(folder, 3));
    put({ '0-after.jpg': '' }, ofTask(folder, 4));
    put({ 'mine.txt': '' }, path.join(folder, 'pictures', 'notes'));

    await sweep(folder, (id) => id === 4);

    expect(tree(path.join(folder, 'pictures'))).toEqual([
      `before/${'a'.repeat(40)}/index.html`,
      'notes/mine.txt',
      'task-4/0-after.jpg',
    ]);
    await sweep(temp(), () => true);
  });
});
