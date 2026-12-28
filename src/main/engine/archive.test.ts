import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, afterEach } from 'vitest';
import type { Task } from '../../shared/board';
import { calendar, inventory } from './archive';

const temp: string[] = [];
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grit-archive-'));
  temp.push(dir);
  const write = (file: string, text: string) => {
    const where = path.join(dir, file);
    fs.mkdirSync(path.dirname(where), { recursive: true });
    fs.writeFileSync(where, text);
    return where;
  };
  return { dir, write };
}
afterEach(() => {
  for (const dir of temp.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

it('maps static links in both directions across markdown, HTML and named routes', async () => {
  const { dir, write } = repo();
  write(
    'content/blog/a.md',
    '---\ntitle: "A guide"\ndate: 2022-01-04\nlastmod: 2026-10-08\n---\n[Next](b.mdx#try)\n[Next](/guide/?q=x)\n~~~\n[Home](/)\n~~~\n![Image](/)',
  );
  write(
    'content/blog/b.mdx',
    '---\npermalink: /guide/\n---\n# Another guide\n<a href="https://example.com/blog/a/">Return</a>',
  );
  write(
    'site/index.html',
    '<title>Site &amp; blog</title><a href="/blog/a">A</a><a href="https://example.net/guide">B</a>',
  );
  write('src/app/learn/page.tsx', '<h1>Learn</h1><a href="/guide/">Go</a>');
  const { pages, partial } = await inventory(dir, 'https://example.com/');
  expect(partial).toBe(false);
  expect(pages).toMatchObject([
    { title: 'A guide', date: '2026-10-08', route: '/blog/a', outgoing: ['/guide'] },
    { title: 'Another guide', route: '/guide', outgoing: ['/blog/a'] },
    { title: 'Site & blog', route: '/', incoming: [], outgoing: ['/blog/a'] },
    { title: 'Learn', route: '/learn', outgoing: ['/guide'] },
  ]);
  expect(pages[0]?.incoming.sort()).toEqual(['/', '/guide']);
  expect(pages[1]?.incoming.sort()).toEqual(['/blog/a', '/learn']);
});

it('resolves a relative homepage link and ignores draft or commented links', async () => {
  const { dir, write } = repo();
  write('index.md', '# Home\n[Learn](guide/)\n<!-- [old](/archive)');
  write('content/guide/index.md', '# Reader guide');
  write('content/archive.md', '# Archive');
  write('content/next.md', '---\ndraft: true\n---\n# Next');
  const report = await inventory(dir, null);
  expect(report.pages.find((p) => p.route === '/')?.outgoing).toEqual(['/guide']);
  expect(report.pages).toHaveLength(3);
  fs.unlinkSync(path.join(dir, 'index.md'));
  write('site/index.html', '<title>Home</title><a href="guide/">Learn</a>');
  expect((await inventory(dir, null)).pages.find((p) => p.route === '/')?.outgoing).toEqual([
    '/guide',
  ]);
});

it('avoids drafts, private or unindexed pages, ambiguous destinations and file links', async () => {
  const { dir, write } = repo();
  write('content/a.md', '# A');
  write('pages/a.mdx', '# A2');
  write('index.html', '<title>Home</title><a href="/a">A</a>');
  for (const field of ['draft: true', 'published: false', 'robots: noindex', 'private: true'])
    write('blog/' + field.split(':')[0] + '.md', '---\n' + field + '\n---\n# Secret draft');
  write('public/hide.html', '<h1>Invisible</h1><meta name="robots" content="nofollow, noindex">');
  write('pages/[id].tsx', '<h1>Dynamic</h1>');
  write('blog/jumbo.md', '# Jumbo\n' + 'x'.repeat(300000));
  const hidden = write('private/not-for-display.md', '# Hidden');
  fs.symlinkSync(hidden, path.join(dir, 'pages/link.md'));
  fs.symlinkSync(path.dirname(hidden), path.join(dir, 'pages/escape'));
  fs.linkSync(hidden, path.join(dir, 'pages/hard.md'));
  expect(await inventory(dir, null)).toMatchObject({
    partial: true,
    pages: [
      { ambiguous: true, incoming: [] },
      { title: 'Home', outgoing: [] },
      { ambiguous: true, incoming: [] },
    ],
  });
  const other = repo();
  fs.symlinkSync(dir, path.join(other.dir, 'link'));
  expect((await inventory(path.join(other.dir, 'link'), null)).pages).toEqual([]);
});

it('covers more than the prompt sample and plans only distinct reviews, with weak evidence labelled', async () => {
  const { dir, write } = repo();
  for (let n = 1; n <= 310; n++) write('src/content/guides/' + n + '.md', '# Topic ' + n);
  const { pages } = await inventory(dir, null);
  expect(pages).toHaveLength(310);
  const weeks = calendar(pages, { changes: [], results: [] }, [], new Date(2026, 11, 30));
  expect(weeks.map((w) => w.start)).toEqual([
    '2026-12-28',
    '2027-01-04',
    '2027-01-11',
    '2027-01-18',
  ]);
  expect(new Set(weeks.map((w) => w.file)).size).toBe(4);
  expect(weeks[0]?.why).toContain('No incoming static link found');
});

it('prioritizes urgent tasks and measured changes, learns from releases and leaves quiet weeks empty', async () => {
  const { dir, write } = repo();
  for (const name of ['follow', 'wait', 'covered', 'old'])
    write('content/' + name + '.md', '---\ndate: 2022-12-01\n---\n# ' + name);
  write('index.html', '<title>Home</title><a href="/old">Old</a>');
  const { pages } = await inventory(dir, null);
  const changes = ['follow', 'wait'].map((name) => ({
    page: 'https://example.com/' + name,
    end: '2026-12-25',
    before: { clicks: 14, impressions: 190, position: 5 },
    after: { clicks: 5, impressions: 210, position: 6 },
  }));
  const results = changes.map((c, i) => ({
    ...c,
    task: i + 1,
    event: i ? '2026-12-16' : '2026-10-01',
  }));
  const added = '2026-12-10T12:00:00Z';
  const task: Task = {
    id: 7,
    key: 'repair',
    title: 'Repair',
    kind: 'content',
    priority: 'p1',
    by: 'you',
    added,
    auto: false,
    why: '',
    evidence: '',
    todo: '',
    done: '',
  };
  const tasks: Task[] = [
    task,
    {
      ...task,
      id: 8,
      key: 'covered',
      closed: { as: 'unwanted', at: added },
      evidence: 'content/covered.md:1',
    },
    { ...task, id: 9, key: 'outside', outside: { able: true } },
    {
      ...task,
      id: 1,
      key: 'previous',
      closed: { as: 'done', at: added },
      evidence: 'content/follow.md:3',
    },
  ];
  expect(calendar(pages, { changes, results }, tasks, new Date(2026, 11, 29))).toMatchObject([
    { task: 7 },
    { file: 'content/follow.md', why: expect.stringContaining('different approach from task #1') },
    { file: 'content/old.md', title: expect.stringContaining('Verify accuracy') },
  ]);
});
