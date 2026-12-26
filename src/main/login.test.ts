import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentFile, agentFor, correct, lasts, startsAtLogin, startsHidden, turn } from './login';

const PROGRAM = '/Applications/GritShip.app/Contents/MacOS/GritShip';

const PLUTIL = '/usr/bin/plutil';

/** Only a Mac has plutil. The checks on GitHub run on Linux, and nothing there reads the file. */
const mac = fs.existsSync(PLUTIL);

/** The file as macOS reads it. */
const readAs = (file: string): unknown =>
  JSON.parse(execFileSync(PLUTIL, ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }));

let home: string;
let file: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-login-'));
  file = path.join(home, 'Library', 'LaunchAgents', 'com.gritship.app.plist');
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('the start at login', () => {
  it('is one file in the folder where macOS looks at login', () => {
    expect(agentFile('/Users/someone')).toBe(
      '/Users/someone/Library/LaunchAgents/com.gritship.app.plist',
    );
  });

  it.skipIf(!mac)(
    'has macOS start the app without a window, once at login, and nothing else',
    () => {
      turn(true, PROGRAM, file);

      // No key that would start it again, such as KeepAlive or StartInterval.
      expect(readAs(file)).toEqual({
        Label: 'com.gritship.app',
        ProgramArguments: [PROGRAM, '--hidden'],
        RunAtLoad: true,
        ProcessType: 'Interactive',
        AssociatedBundleIdentifiers: 'com.gritship.app',
      });
    },
  );

  it.skipIf(!mac)(
    'names the app also when its folder has a sign that the file could misread',
    () => {
      const odd = '/Users/someone/Apps & <more> "ä"/GritShip.app/Contents/MacOS/GritShip';
      turn(true, odd, file);

      expect(readAs(file)).toMatchObject({ ProgramArguments: [odd, '--hidden'] });
    },
  );

  it('is on while the file is there, and turning it off removes the file and nothing else', () => {
    const other = path.join(path.dirname(file), 'com.example.other.plist');
    expect(startsAtLogin(file)).toBe(false);

    turn(true, PROGRAM, file);
    fs.writeFileSync(other, 'of another app');
    expect(startsAtLogin(file)).toBe(true);
    // Nothing else is left behind from the writing.
    expect(fs.readdirSync(path.dirname(file)).sort()).toEqual([
      path.basename(other),
      path.basename(file),
    ]);

    turn(false, PROGRAM, file);
    expect(startsAtLogin(file)).toBe(false);
    expect(fs.readdirSync(path.dirname(file))).toEqual([path.basename(other)]);
    // Off is off: a second time does no harm.
    turn(false, PROGRAM, file);
  });

  it('corrects the file when the app has moved', () => {
    turn(true, '/Users/someone/Downloads/GritShip.app/Contents/MacOS/GritShip', file);

    correct(PROGRAM, file);

    expect(fs.readFileSync(file, 'utf8')).toBe(agentFor(PROGRAM));
  });

  it('leaves the file as it is when it is right, and writes none while the switch is off', () => {
    correct(PROGRAM, file);
    expect(fs.existsSync(file)).toBe(false);

    turn(true, PROGRAM, file);
    fs.utimesSync(file, 1, 1);
    correct(PROGRAM, file);
    expect(fs.statSync(file).mtimeMs).toBe(1000);
  });
});

describe('the place of the app', () => {
  it('lasts on a disk that can be written, also where the user may not write', () => {
    expect(lasts(process.execPath)).toBe(true);
    // A program of macOS is no example of this: its disk can only be read, and not every version
    // of macOS says the same of it.
    const closed = path.join(home, 'program');
    fs.writeFileSync(closed, '');
    fs.chmodSync(closed, 0o555);
    expect(lasts(closed)).toBe(true);
  });

  it('does not last on a disk that can only be read, such as the .dmg of the app', () => {
    // What macOS says of a program on a mounted .dmg.
    vi.spyOn(fs, 'accessSync').mockImplementation(() => {
      throw Object.assign(new Error('EROFS: read-only file system'), { code: 'EROFS' });
    });

    expect(lasts('/Volumes/GritShip 1.2.0/GritShip.app/Contents/MacOS/GritShip')).toBe(false);
  });
});

describe('a start without a window', () => {
  it('is asked for by one argument, and by no other', () => {
    expect(startsHidden([PROGRAM, '--hidden'])).toBe(true);
    expect(startsHidden([PROGRAM])).toBe(false);
    expect(startsHidden([PROGRAM, '--hide', 'hidden', '--hidden=no', '-psn_0_1'])).toBe(false);
  });
});
