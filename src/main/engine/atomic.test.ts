import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { write } from './atomic';

const made: string[] = [];
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-atomic-'));
  made.push(dir);
  return dir;
};
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const modeOf = (file: string) => fs.statSync(file).mode & 0o777;

describe('write', () => {
  it('writes a value as JSON that only the user of this Mac can read', () => {
    const file = path.join(temp(), 'board.json');

    write(file, { tasks: [1] });

    expect(fs.readFileSync(file, 'utf8')).toBe('{\n  "tasks": [\n    1\n  ]\n}\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fs.readdirSync(path.dirname(file))).toEqual(['board.json']);
  });

  it('closes a file that others could read', () => {
    const file = path.join(temp(), 'board.json');
    fs.writeFileSync(file, '{}', { mode: 0o644 });

    write(file, { on: true });

    expect(modeOf(file)).toBe(0o600);
  });

  it('has the text on the disk before the file gets its name', () => {
    const file = path.join(temp(), 'board.json');
    const did: string[] = [];
    const real = { sync: fs.fsyncSync, rename: fs.renameSync };
    vi.spyOn(fs, 'fsyncSync').mockImplementation((at) => {
      did.push('flush');
      real.sync(at);
    });
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      did.push('name');
      real.rename(from, to);
    });

    write(file, {});

    expect(did).toEqual(['flush', 'name']);
  });

  it('leaves the old file and no draft when it cannot write the new one', () => {
    const file = path.join(temp(), 'board.json');
    fs.writeFileSync(file, 'old');
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw new Error('no room');
    });

    expect(() => write(file, {})).toThrow('no room');

    expect(fs.readFileSync(file, 'utf8')).toBe('old');
    expect(fs.readdirSync(path.dirname(file))).toEqual(['board.json']);
  });

  // The user who may open every file cannot make one that is shut.
  it.skipIf(process.getuid?.() === 0)('writes over no file that it may not open', () => {
    const file = path.join(temp(), 'board.json');
    fs.writeFileSync(file, 'old', { mode: 0o000 });

    expect(() => write(file, {})).toThrow('The file board.json cannot be read.');

    fs.chmodSync(file, 0o600);
    expect(fs.readFileSync(file, 'utf8')).toBe('old');
    expect(fs.readdirSync(path.dirname(file))).toEqual(['board.json']);
  });
});
