// The page asks the main process by the name of a channel. Each name is typed twice: where the
// page asks, in src/preload/index.ts, and where the app answers, in src/main/index.ts.
// TypeScript does not compare the two, and a name that is wrong on one side fails only in the
// running app. These tests read both files and compare the names. Electron is not started.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (file: string) =>
  fs.readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf8');
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((found) => found[1]);

/** The channels that the page can ask on. */
const asked = all(read('preload/index.ts'), /ipcRenderer\.invoke\(\s*'([^']+)'/g);
/** The channels that the main process answers on, each after a check of who asks. */
const answered = all(read('main/index.ts'), /\banswer\(\s*'([^']+)'/g);

describe('the channels between the page and the app', () => {
  it('answers every question that the page can ask, and no other', () => {
    expect(asked.length).toBeGreaterThan(0);
    expect([...answered].sort()).toEqual([...asked].sort());
  });

  it('names no channel twice', () => {
    expect(new Set(asked).size).toBe(asked.length);
    expect(new Set(answered).size).toBe(answered.length);
  });

  // Electron has a way to answer without the check of `answer`. Nothing uses it.
  it('answers only through the check of who asks', () => {
    expect(all(read('main/index.ts'), /ipcMain\.(\w+)\(/g)).toEqual(['handle']);
  });

  it('lets the page ask for the push of a change of Forge, and for the pull request page', () => {
    for (const channel of ['forge:push', 'forge:page']) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  // The app opens an address in the browser of the user in one place only. The engine makes
  // that address, and the page of the app gives no part of it.
  it('opens no address outside the app but the pull request page that the engine names', () => {
    const main = read('main/index.ts');

    expect(all(main, /\bshell\.(\w+)\(/g)).toEqual(['openExternal']);
    expect(main).toMatch(
      /const address = page\(name, id\);\s+if \(!address\) return false;\s+await shell\.openExternal\(address\);/,
    );
  });

  it('lets the page ask for the release switch of a project, and turn it', () => {
    for (const channel of ['release:known', 'release:turn']) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  it('lets the page ask what is known of Beacon, and have it run', () => {
    expect(asked).toContain('beacon:known');
    expect(asked).toContain('beacon:run');
    expect(answered).toContain('beacon:known');
    expect(answered).toContain('beacon:run');
  });
});
