// Everything here is in temporary folders of the test. None of the places that the app uses is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DRAFTS, sweep, TEMP } from './sweep';

const made: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const HOUR = 60 * 60_000;

/** A temporary folder, a folder of projects, and the ledger of a start that runs alone. */
function mac(starts: readonly (number | string)[] = [process.pid]) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-sweep-')));
  made.push(home);
  const io = {
    temp: path.join(home, 'T'),
    root: path.join(home, 'projects'),
    ledger: path.join(home, 'pids'),
    start: Date.now(),
  };
  for (const dir of [io.temp, io.root, io.ledger]) fs.mkdirSync(dir);
  for (const name of starts) fs.mkdirSync(path.join(io.ledger, String(name)));
  /** Makes a folder with a file in it that was last changed so many hours ago. */
  const old = (dir: string, hours = 25) => {
    fs.mkdirSync(path.join(dir, 'box'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'box', 'file'), 'x');
    const at = new Date(Date.now() - hours * HOUR);
    fs.utimesSync(dir, at, at);
    return dir;
  };
  return { home, io, old };
}

describe('sweep', () => {
  it('removes each kind of folder that a crash left, and returns which', async () => {
    const { io, old } = mac();
    const left = [
      ...TEMP.map((name) => old(path.join(io.temp, `${name}aB3xYz`))),
      ...DRAFTS.map((name) => old(path.join(io.root, `${name}aB3xYz`))),
    ];
    old(path.join(io.root, 'thing'));

    expect(await sweep(io)).toEqual(left);

    expect(fs.readdirSync(io.temp)).toEqual([]);
    expect(fs.readdirSync(io.root)).toEqual(['thing']);
  });

  it('knows each name that the engine gives a folder of its own', () => {
    const names = fs
      .readdirSync(__dirname)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'sweep.ts')
      .flatMap((name) => [
        ...fs
          .readFileSync(path.join(__dirname, name), 'utf8')
          .matchAll(/(?:mkdtemp(?:Sync)?\(|\bbox\()[^;]*?'([^']+-)'/g),
      ])
      .map(([, name]) => name);

    expect(new Set(names)).toEqual(new Set([...TEMP, ...DRAFTS]));
  });

  it('leaves what is not older than a day before this start', async () => {
    const { io, old } = mac();
    const young = old(path.join(io.temp, 'gritship-check-aB3xYz'), 23);

    expect(await sweep(io)).toEqual([]);
    // The app has run for two days now. What it made in the first hour can still be in use.
    const long = { ...io, start: Date.now() - 48 * HOUR };
    old(young, 47);
    expect(await sweep(long)).toEqual([]);

    expect(fs.existsSync(path.join(young, 'box', 'file'))).toBe(true);
  });

  it('leaves a name that is not made by the app, also when it begins like one', async () => {
    const { io, old } = mac();
    const names = [
      ...[
        'gritship-check-',
        'gritship-check-mine',
        'gritship-check-aB3xYz-2',
        'gritship-check-aB3x.z',
      ],
      ...['my-gritship-check-aB3xYz', 'gritship-notes-aB3xYz', '.adding-aB3xYz'],
    ];
    for (const name of names) old(path.join(io.temp, name));
    // The other way round too: this name is ours in the temporary folder alone.
    old(path.join(io.root, 'gritship-check-aB3xYz'));

    expect(await sweep(io)).toEqual([]);

    expect(fs.readdirSync(io.temp).sort()).toEqual([...names].sort());
  });

  it('follows no link out of the place, and does not remove one', async () => {
    const { home, io, old } = mac();
    const mine = old(path.join(home, 'mine'));
    const link = path.join(io.temp, 'gritship-check-aB3xYz');
    fs.symlinkSync(mine, link);
    const at = new Date(Date.now() - 25 * HOUR);
    fs.lutimesSync(link, at, at);
    // A link in a folder that goes is removed as a link.
    const left = old(path.join(io.temp, 'gritship-job-aB3xYz'));
    fs.symlinkSync(mine, path.join(left, 'mine'));
    fs.utimesSync(left, at, at);
    // A file with such a name is none of the folders either.
    fs.writeFileSync(path.join(io.temp, 'gritship-limits-aB3xYz'), 'x');
    fs.utimesSync(path.join(io.temp, 'gritship-limits-aB3xYz'), at, at);

    expect(await sweep(io)).toEqual([left]);

    expect(fs.readFileSync(path.join(mine, 'box', 'file'), 'utf8')).toBe('x');
    expect(fs.readdirSync(io.temp).sort()).toEqual([
      'gritship-check-aB3xYz',
      'gritship-limits-aB3xYz',
    ]);
  });

  it('finds them where the place itself is behind a link', async () => {
    const { home, io, old } = mac();
    const left = old(path.join(io.temp, 'gritship-check-aB3xYz'));
    const link = path.join(home, 'link');
    fs.symlinkSync(io.temp, link);

    expect(await sweep({ ...io, temp: link })).toEqual([left]);
  });

  it('removes nothing while another GritShip runs, or when nobody knows that', async () => {
    const all = [[process.pid, process.pid + 1], [process.pid + 1], []];
    for (const starts of all) {
      const { io, old } = mac(starts);
      const dir = old(path.join(io.temp, 'gritship-check-aB3xYz'));

      expect(await sweep(io), String(starts)).toEqual([]);
      expect(fs.existsSync(dir)).toBe(true);
    }
    const { home, io, old } = mac();
    old(path.join(io.temp, 'gritship-check-aB3xYz'));
    expect(await sweep({ ...io, ledger: path.join(home, 'none') })).toEqual([]);
  });

  it('goes on when one cannot be removed, or a place is not there', async () => {
    const { home, io, old } = mac();
    old(path.join(io.temp, 'gritship-audit-aB3xYz'));
    const other = old(path.join(io.temp, 'gritship-check-aB3xYz'));
    vi.spyOn(fs.promises, 'rm').mockRejectedValueOnce(new Error('EACCES'));

    expect(await sweep({ ...io, root: path.join(home, 'none') })).toEqual([other]);
  });
});
