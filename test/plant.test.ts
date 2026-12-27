import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { plant, type Fault } from './plant.mjs';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const CODE = `export const add = (a, b) => a + b;\nexport const loose = () => 'nobody tests this';\n`;

/** A small repo with one file of code and one of tests, and the packages of this one. */
function repo(sum = 3) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-planted-')));
  made.push(root);
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  const put = (name: string, text: string) => fs.writeFileSync(path.join(root, name), text);
  put('.gitignore', 'node_modules\n');
  put('package.json', '{ "type": "module" }');
  put('add.js', CODE);
  put(
    'add.test.js',
    `import { expect, it } from 'vitest';
    import { add } from './add.js';
    it('adds', () => expect(add(1, 2)).toBe(${sum}));
    it('ends', () => { if (add(1, 1) === 1) return new Promise(() => {}); }, 50);`,
  );
  fs.symlinkSync(
    path.join(path.dirname(import.meta.dirname), 'node_modules'),
    path.join(root, 'node_modules'),
  );
  return { root, code: () => fs.readFileSync(path.join(root, 'add.js'), 'utf8') };
}

const fault = (name: string, from: string, to: string): Fault => ({
  ...{ name, from, to },
  ...{ file: 'add.js', tests: ['add.test.js'] },
});

it('says which faults a test notices, and never changes the repo', async () => {
  const { root, code } = repo();
  const told: string[] = [];

  const all = await plant(
    [
      fault('wrong sum', 'a + b', 'a - b'),
      fault('untested', 'nobody tests this', 'something else'),
      fault('no such text', 'a * b', 'a'),
      // The first test passes, and the second one runs out of time.
      fault('hangs', 'a + b', 'a === b ? 1 : 3'),
    ],
    root,
    ({ name }) => told.push(name),
  );

  const how = Object.fromEntries(all.map((one) => [one.name, [one.how, one.detail]]));
  expect(how).toEqual({
    'wrong sum': ['caught', 'adds'],
    untested: ['survived', 'no test failed'],
    'no such text': ['unclear', 'the text stands 0 times in add.js'],
    hangs: ['unclear', 'out of time: ends'],
  });
  expect(told.sort()).toEqual(Object.keys(how).sort());
  expect(code()).toBe(CODE);
}, 60_000);

it('plants nothing when the tests fail without a fault', async () => {
  const { root } = repo(4);

  await expect(plant([fault('wrong sum', 'a + b', 'a - b')], root)).rejects.toThrow(
    'Without a fault the tests do not pass: adds',
  );
}, 60_000);

it('removes its copies when it is stopped', async () => {
  const { root } = repo();
  const copies = () => fs.readdirSync(os.tmpdir()).filter((name) => /^gritship-plant-/.test(name));
  const before = copies();
  const stop = new AbortController();

  const run = plant([fault('wrong sum', 'a + b', 'a - b')], root, undefined, 1, stop.signal);
  const own = copies().filter((name) => !before.includes(name));
  stop.abort(new Error('It was stopped.'));

  await expect(run).rejects.toThrow('It was stopped.');
  expect(own.length).toBeGreaterThan(0);
  expect(copies().filter((name) => own.includes(name))).toEqual([]);
}, 60_000);
