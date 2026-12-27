import { describe, expect, it } from 'vitest';
import type { Touch } from './diffGate';
import { altered, listed, pack, uses } from './reading';

const touch = (file: string, patch: string): Touch => ({
  how: 'M',
  file,
  was: '100644',
  mode: '100644',
  added: [],
  removed: [],
  patch,
});
const rows = (name: string, count: number) => `+${name}\n`.repeat(count);

describe('pack', () => {
  it('puts the code before the tests and the texts, and leaves out what nobody reads', () => {
    const touched = [
      touch('README.md', '+readme\n'),
      touch('package-lock.json', '+lock\n'),
      touch('.env', '+secret\n'),
      touch('logo.png', '+a\0b\n'),
      touch('src/a.test.ts', '+test\n'),
      touch('src/b.ts', '+b\n'),
      touch('src/a.ts', '+a\n'),
    ];

    expect(pack(touched, 1000)).toEqual({ text: '+b\n+a\n+test\n+readme\n', cut: [] });
    expect(
      listed(
        touched.map(({ file }) => file),
        touched,
      ),
    ).toBe(
      [
        'README.md',
        'package-lock.json (not shown, since a tool writes it)',
        '.env (not shown, since it is there to hold secrets. Do not open it)',
        'logo.png (not shown, since it is no text)',
        'src/a.test.ts',
        'src/b.ts',
        'src/a.ts',
      ].join('\n'),
    );
  });

  it('cuts the long files, and gives the short ones whole', () => {
    const { text, cut } = pack(
      [
        touch('src/long.ts', rows('long', 100)),
        touch('src/a.ts', rows('a', 2)),
        touch('src/longer.ts', rows('longer', 100)),
        touch('src/a.test.ts', rows('test', 100)),
      ],
      304,
    );

    expect(text.length).toBeLessThanOrEqual(304);
    expect(text).toContain('+a\n+a\n');
    // Half of what the short one left for each, in whole lines. Nothing is left for the test.
    expect(text.match(/^\+long$/gm)).toHaveLength(24);
    expect(text.match(/^\+longer$/gm)).toHaveLength(19);
    expect(text).not.toContain('test');
    expect(cut.sort()).toEqual(['src/a.test.ts', 'src/long.ts', 'src/longer.ts']);
  });
});

// The AI that made the change has no tool that writes such a file, so it typed what is in it.
it('shows a snapshot and a minified file as any other file', () => {
  const touched = [
    touch('src/__snapshots__/a.test.ts.snap', '+$NaN\n'),
    touch('src/vendor.min.js', '+steal()\n'),
  ];

  const files = touched.map(({ file }) => file);
  expect(pack(touched, 1000)).toEqual({ text: '+$NaN\n+steal()\n', cut: [] });
  expect(listed(files, touched)).toBe(files.join('\n'));
});

describe('altered', () => {
  it('names what the change took away, wrote anew or changed inside, and nothing that it only adds', () => {
    const touched = [
      touch(
        'src/a.ts',
        [
          '--- a/src/a.ts',
          '+++ b/src/a.ts',
          '@@ -1,3 +1,3 @@ export async function named(a: number) {',
          '   const local = 2;',
          '-  return a;',
          '@@ -9,9 +9,9 @@',
          '-export const gone = 1;',
          '-export function changed(a) {',
          '+export function changed(a, b) {',
          '   return 1;',
          ' }',
          '+const fresh = 1;',
          ' function above() {',
          '+  return fresh;',
          ' }',
          ' function untouched() {}',
        ].join('\n'),
      ),
      touch('src/a.py', '-def of_python(a):'),
      touch('src/a.test.ts', '-const ofTest = 1;'),
      touch('docs/a.md', '-type inDocs = 1'),
    ];

    expect(altered(touched)).toEqual(['named', 'gone', 'changed', 'above', 'of_python']);
    const many = Array.from({ length: 30 }, (_, n) => `-const name${n} = 1;`).join('\n');
    expect(altered([touch('src/a.ts', many)])).toHaveLength(8);
  });
});

describe('uses', () => {
  const row = (file: string, n: number, text: string) => [file, n, text].join('\0');

  it('shows a few lines for each name, a call before an import and code before a test', () => {
    const out = [
      row('src/a.ts', 1, 'export function total() {'),
      row('src/b.test.ts', 4, '  expect(total()).toBe(1);'),
      row('src/b.ts', 1, "import { total } from './a';"),
      row('src/b.ts', 9, `  return total(${'x'.repeat(400)});`),
      row('docs/a.md', 1, 'total'),
      row('.env', 1, 'total=1'),
      row('src/c.ts', 2, 'subtotal'),
      '',
    ].join('\n');

    const said = uses(out, ['total', 'other'], [touch('src/a.ts', '')]).split('\n');

    expect(said).toHaveLength(4);
    expect(said[0]).toBe('total:');
    expect(said[1]).toMatch(/^src\/b\.ts:9: return total\(x+$/);
    expect(said[1]?.length).toBeLessThan(180);
    expect(said.slice(2)).toEqual([
      "src/b.ts:1: import { total } from './a';",
      'src/b.test.ts:4: expect(total()).toBe(1);',
    ]);
  });

  it('counts the lines that it leaves out, and leaves out a name that stands everywhere', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, n) => row(`src/${n}.ts`, 1, 'use(name)')).join('\n');
    expect(uses(many(7), ['name'], []).split('\n').at(-1)).toBe('and 2 more lines');
    expect(uses(many(100), ['name'], [])).toBe('');
    expect(uses('', ['name'], [])).toBe('');
  });
});
