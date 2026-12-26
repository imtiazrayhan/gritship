import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { worktreePath } from './reveal';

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
