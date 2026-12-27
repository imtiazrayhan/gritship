import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AGAIN, crashes, crashLog, EACH, KEPT, told } from './crash';

describe('told', () => {
  it('says what kind of error it was and where in the code', () => {
    const said = told(new TypeError('x is not a function'));

    expect(said).toMatchObject({ name: 'TypeError', text: 'x is not a function' });
    expect(said.at[0]).toMatch(/^at .*crash\.test\.ts/);
  });

  it('leaves out the words of an error that can hold a secret or a mail', () => {
    const secret = 'abcdefghijklmnop';
    const error = Object.assign(new Error(`535 refused\n    at ${secret}\nfor me@example.com`), {
      code: 'EAUTH',
    });
    const said = told(error);

    expect(said).toMatchObject({ name: 'Error', code: 'EAUTH' });
    expect(said).not.toHaveProperty('text');
    expect(JSON.stringify(said)).not.toContain(secret);
    expect(JSON.stringify(said)).not.toContain('example.com');
    // JSON.parse puts a piece of what it read into its error.
    let broken: unknown;
    try {
      JSON.parse(secret);
    } catch (caught) {
      broken = caught;
    }
    expect(JSON.stringify(told(broken))).not.toContain(secret.slice(0, 6));
  });

  it('takes what is no error at all, and says nothing of what is in it', () => {
    expect(told('a password')).toEqual({ name: 'string', at: [] });
    expect(told(undefined)).toEqual({ name: 'undefined', at: [] });
  });

  it('does not name the home folder', () => {
    const error = new TypeError('no');
    error.stack = `TypeError: no\n    at run (${os.homedir()}/app/index.js:1:2)`;

    expect(told(error).at).toEqual(['at run (~/app/index.js:1:2)']);
  });
});

describe('crashLog', () => {
  let folder: string;
  beforeEach(() => {
    folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-crash-')));
  });
  afterEach(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const lines = (file: string) =>
    fs
      .readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  it('adds a line for each thing that went wrong, in a file that only the user can read', () => {
    const file = path.join(folder, 'GritShip', 'crashes.jsonl');
    const note = crashLog(file, '1.2.3');

    note('page', { reason: 'oom', exitCode: 5 });
    note('error', told(new TypeError('no')));

    expect(lines(file)).toMatchObject([
      { version: '1.2.3', what: 'page', reason: 'oom', exitCode: 5 },
      { version: '1.2.3', what: 'error', name: 'TypeError' },
    ]);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it('stays small: a fault that comes again and again fills no disk', () => {
    const file = path.join(folder, 'crashes.jsonl');
    for (let start = 0; start < 4; start += 1) {
      const note = crashLog(file, String(start));
      for (let n = 0; n < EACH * 3; n += 1) note('promise', { n });
    }

    const kept = lines(file);
    expect(kept).toHaveLength(KEPT);
    expect(kept.at(-1)).toMatchObject({ version: '3', n: EACH - 1 });
    expect(kept.filter(({ version }) => version === '3')).toHaveLength(EACH);
  });

  it('is no reason for a second error when the file cannot be written', () => {
    fs.writeFileSync(path.join(folder, 'file'), '');

    expect(() => crashLog(path.join(folder, 'file', 'x'), '1')('error', {})).not.toThrow();
  });
});

describe('crashes', () => {
  it('has the page loaded again a few times, and then has the owner asked', () => {
    const next = crashes(() => 1000);

    expect(Array.from({ length: AGAIN.times + 1 }, next)).toEqual(['load', 'load', 'load', 'ask']);
    // The owner asked for one more try.
    expect(next()).toBe('load');
  });

  it('does not count a crash of long ago', () => {
    let now = 0;
    const next = crashes(() => now);
    for (let n = 0; n < 10; n += 1) {
      expect(next()).toBe('load');
      now += AGAIN.within / 2;
    }
  });
});
