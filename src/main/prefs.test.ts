import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readPrefs, setCodex, setNotifications } from './prefs';

const made: string[] = [];
const temp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-prefs-')));
  made.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('prefs', () => {
  it('opts into Codex only for a boolean yes and keeps that choice across notification changes', () => {
    const root = temp();
    expect(setCodex('true', root).codex).toBeUndefined();
    setCodex(true, root);
    expect(readPrefs(root)).toEqual({ notifications: true, codex: true });
    setNotifications(false, root);
    expect(readPrefs(root)).toEqual({ notifications: false, codex: true });
    setCodex(false, root);
    expect(readPrefs(root)).toEqual({ notifications: false });
  });

  it('defaults notifications to enabled when no file exists or file is invalid', () => {
    const root = temp();
    expect(readPrefs(root)).toEqual({ notifications: true });

    fs.writeFileSync(path.join(root, 'prefs.json'), 'not json');
    expect(readPrefs(root)).toEqual({ notifications: true });
  });

  it('keeps a change of the notifications in a file that only the user can read', () => {
    const root = temp();
    expect(setNotifications(false, root)).toEqual({ notifications: false });
    expect(readPrefs(root)).toEqual({ notifications: false });
    expect(fs.statSync(path.join(root, 'prefs.json')).mode & 0o777).toBe(0o600);

    expect(setNotifications(true, root)).toEqual({ notifications: true });
    expect(readPrefs(root)).toEqual({ notifications: true });
  });
});
