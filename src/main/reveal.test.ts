import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { launchWorktree, worktreePath } from './reveal';

const mac = vi.hoisted(() => ({ openPath: vi.fn<(folder: string) => Promise<string>>() }));
vi.mock('electron', () => ({ shell: { openPath: mac.openPath } }));

const made: string[] = [];
const temp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-reveal-')));
  made.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('worktreePath', () => {
  it('returns the task worktree path only for a valid repo project whose folder exists', () => {
    const root = temp();
    fs.mkdirSync(path.join(root, 'thing', 'work', 'task-7'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'thing', 'project.json'),
      JSON.stringify({ repo: 'https://github.com/o/thing', site: null }),
    );
    fs.mkdirSync(path.join(root, 'example.com'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'example.com', 'project.json'),
      JSON.stringify({ repo: null, site: 'https://example.com/' }),
    );

    expect(worktreePath('thing', 7, root)).toBe(path.join(root, 'thing', 'work', 'task-7'));
    expect(worktreePath('thing', 8, root)).toBeNull();
    expect(worktreePath('thing', -1, root)).toBeNull();
    expect(worktreePath('thing', '7', root)).toBeNull();
    expect(worktreePath('../thing', 7, root)).toBeNull();
    expect(worktreePath('example.com', 7, root)).toBeNull();
  });
});

describe('launchWorktree', () => {
  it('tells a folder that is gone from one that macOS did not open', async () => {
    const root = temp();
    const folder = path.join(root, 'thing', 'work', 'task-7');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(root, 'thing', 'project.json'),
      JSON.stringify({ repo: 'https://github.com/o/thing', site: null }),
    );

    mac.openPath.mockResolvedValueOnce('');
    expect(await launchWorktree('thing', 7, root)).toBe(true);
    expect(mac.openPath).toHaveBeenLastCalledWith(folder);
    expect(await launchWorktree('thing', 8, root)).toBe(false);
    mac.openPath.mockResolvedValueOnce('No application can open it.');
    await expect(launchWorktree('thing', 7, root)).rejects.toThrow('No application can open it.');
  });
});
