import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { invented, locations, sourceBytes } from './places';

const files = [
  'README.md',
  'apps/web/app/(marketing)/pricing/page.tsx',
  'apps/web/app/blog/[slug]/page.tsx',
  'apps/web/lib/menu.ts',
  'src/routes/+page.svelte',
  'src/routes/users.$id.tsx',
];

describe('repository evidence', () => {
  const roots: string[] = [];
  function source() {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-places-')));
    roots.push(dir);
    const repo = path.join(dir, 'repo');
    fs.mkdirSync(repo);
    fs.writeFileSync(path.join(repo, 'main.ts'), 'first\nsecond\n');
    return { dir, repo };
  }
  afterEach(() => {
    for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  it('reads only small regular text files within the given directory', () => {
    const { dir, repo } = source();
    fs.writeFileSync(path.join(dir, 'outside.ts'), 'private');
    fs.symlinkSync(dir, path.join(repo, 'parent'));
    fs.writeFileSync(path.join(repo, '.env.local'), 'private');
    fs.writeFileSync(path.join(repo, 'binary.ts'), '\x00');
    fs.writeFileSync(path.join(repo, 'invalid.ts'), Buffer.from([0xff, 0xfe]));
    for (const file of [
      'invalid.ts',
      '.env.local',
      'binary.ts',
      'parent/outside.ts',
      '../outside.ts',
      'parent',
      './main.ts',
    ]) {
      expect(sourceBytes(repo, file, 100)).toBeNull();
    }
    expect(sourceBytes(repo, 'main.ts', 5)).toBeNull();
    expect(sourceBytes(repo, 'main.ts', 100)?.toString()).toBe('first\nsecond\n');
  });

  it('checks ranges, reversed or zero lines and repeated citations separately', () => {
    const { repo } = source();
    const files = locations(repo)!;
    expect(files.verified('Line 2 of MAIN.ts.', true)).toBe(true);
    expect(files.verified('main.ts#L1-L2.')).toBe(true);
    for (const text of [
      'main.ts:0',
      'main.ts#L1-L3',
      'main.ts:2-1',
      'main.ts:1 and main.ts:3',
      'main.ts:1 and leaf.ts:2',
      'main.ts:1 and lines 2 to 8 of main.ts.',
      'main.ts:1 and main.ts lines 2, 7',
    ]) {
      expect(files.verified(text)).toBe(false);
    }
    expect(files.verified('No missing.ts supplied.')).toBe(true);
    expect(files.verified('No missing.ts supplied.', true)).toBe(false);
  });
});

describe('the files that a finding names and that the repo does not have', () => {
  it.each([
    ['src/server/orders.ts:42 takes the price from the browser.'],
    ['In `src/server/orders.ts`, line 42, the price comes from the browser.'],
    ['The price comes from the browser (src/server/orders.ts line 42).'],
    ['See src/server/orders.ts#L42.'],
    ['Lines 42 to 48 of `src/server/orders.ts` trust the browser.'],
    ['./src/server/orders.ts (lines 42-48) trusts the browser.'],
  ])('are found however the line is written: %s', (evidence) => {
    expect(invented(evidence, files)).toEqual(['src/server/orders.ts']);
  });

  it.each([
    ['apps/web/lib/menu.ts:3 sorts by name.'],
    ['`apps/web/app/(marketing)/pricing/page.tsx`, line 12, names an old price.'],
    ['`apps/web/app/blog/[slug]/page.tsx:7` has no title.'],
    ['src/routes/+page.svelte:7 and src/routes/users.$id.tsx:9 differ.'],
    // Named from the folder of the package, or by its name alone.
    ['app/blog/[slug]/page.tsx:7 has no title.'],
    ['Line 3 of menu.ts sorts by name.'],
    ['Apps/Web/lib/Menu.ts:3 sorts by name.'],
    // As the log of a failed run on GitHub has it.
    ['The run stops at /home/runner/work/menuwise/menuwise/apps/web/lib/menu.ts:3.'],
  ])('are not the ones that it has: %s', (evidence) => {
    expect(invented(evidence, files)).toEqual([]);
  });

  // One wrong name beside a right one is a slip. The finding is still about the product.
  it('are none when one of the files is there', () => {
    expect(invented('src/server/orders.ts:42 and apps/web/lib/menu.ts:3.', files)).toEqual([]);
  });

  it.each([
    ['There is no apps/web/app/robots.ts, so a robot finds no sitemap.'],
    ['Add a page at apps/web/app/compare/page.tsx.'],
    ['The page https://menuwise.example/assets/app.js:12 fails.'],
    ['menuwise.example:443 does not answer, and v1.2.rc:3 is out.'],
    ['The check printed:\n```\nnode_modules/vite/dist/node/cli.js:12\n```\nNothing else.'],
    [''],
  ])('are none where no line of a file is named: %s', (evidence) => {
    expect(invented(evidence, files)).toEqual([]);
  });

  it('are found in a long text without a long wait', () => {
    const start = performance.now();
    invented('a.'.repeat(20_000) + '/b'.repeat(20_000) + ' line 1', files);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
