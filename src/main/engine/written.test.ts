import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { agreed, wroteIn } from './written';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A folder with these files. */
function folder(files: Record<string, string | Buffer>): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-written-')));
  made.push(dir);
  for (const [file, held] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), held);
  return dir;
}

describe('what a run without the change wrote', () => {
  it('is kept as a text up to 1 MB, and never for a picture', async () => {
    const files = {
      'a.txt': 'a',
      'most.txt': 'x'.repeat(1_000_000),
      'more.txt': 'x'.repeat(1_000_001),
      'late.bin': Buffer.concat([Buffer.alloc(100_000, 'x'), Buffer.from([0])]),
    };
    const dir = folder(files);
    fs.symlinkSync('a.txt', path.join(dir, 'link.txt'));

    const all = await wroteIn(dir, [...Object.keys(files), 'link.txt']);

    expect([...all].map(([file, { raw, text }]) => [file, raw, text?.length ?? null])).toEqual([
      ['a.txt', false, 1],
      ['most.txt', false, 1_000_000],
      ['more.txt', false, null],
      ['late.bin', true, null],
      ['link.txt', false, null],
    ]);
    expect(all.get('link.txt')?.hash).toBe('');
  });

  it('is kept for 20 MB of texts in all', async () => {
    const names = Array.from({ length: 22 }, (_, n) => `${n}.txt`);
    const dir = folder(Object.fromEntries(names.map((name) => [name, 'x'.repeat(1_000_000)])));

    const kept = [...(await wroteIn(dir, names)).values()];

    expect(kept.filter((one) => one.text)).toHaveLength(20);
    // The others are still known by their hash.
    expect(new Set(kept.map((one) => one.hash)).size).toBe(1);
  });

  it('counts only where two runs agree', async () => {
    const one = await wroteIn(folder({ a: 'a', b: 'b', c: 'c' }), ['a', 'b', 'c']);
    const two = await wroteIn(folder({ a: 'a', b: 'another', d: 'd' }), ['a', 'b', 'd']);

    const both = agreed(one, two);

    expect(both.get('a')?.text?.toString()).toBe('a');
    expect([both.get('b'), both.get('c'), both.get('d')]).toEqual([null, null, null]);
    expect(both.has('e')).toBe(false);
  });
});
