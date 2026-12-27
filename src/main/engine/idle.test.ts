// Real git on repos in temporary folders. No server is asked.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Forged, Task } from '../../shared/board';
import { lastCommit } from './idle';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`;
const git = (cwd: string, args: string[], when = at(1)) =>
  execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...{ PATH: process.env['PATH'], HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' },
      ...{ GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when },
    },
  }).trim();

/** A repo with one old commit, and a clone of it as GritShip has one. */
function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-idle-'));
  made.push(dir);
  const from = path.join(dir, 'from');
  fs.mkdirSync(from);
  git(from, ['init', '--quiet', '--initial-branch=main']);
  /** Makes a commit there on a day, on a branch, and names it. */
  const push = (day: number, branch = 'main') => {
    if (branch !== 'main') git(from, ['checkout', '--quiet', '-B', branch]);
    git(from, ['commit', '--quiet', '--allow-empty', '-m', `Day ${day}`], at(day));
    const commit = git(from, ['rev-parse', 'HEAD']);
    if (branch !== 'main') git(from, ['checkout', '--quiet', 'main']);
    return commit;
  };
  push(1);
  const clone = path.join(dir, 'repo');
  git(dir, ['clone', '--quiet', from, clone]);
  return { push, clone, from };
}

const task = (forged: object): Task => ({ id: 1, forged: forged as Forged }) as unknown as Task;
const since = new Date(at(10));

describe('lastCommit', () => {
  it('names the newest commit since a moment, on any branch', async () => {
    const { push, clone } = world();
    expect(await lastCommit(clone, since, [])).toBeNull();

    push(9);
    expect(await lastCommit(clone, since, [])).toBeNull();
    push(12);
    expect(await lastCommit(clone, since, [])).toBe(at(12));
    push(14, 'feature');
    expect(await lastCommit(clone, since, [])).toBe(at(14));
  });

  it('does not count what GritShip pushed, released or undid', async () => {
    const { push, clone } = world();
    const [pushed, released, undone] = [push(12, 'gritship/task-1'), push(13), push(14)];
    const mine = task({
      ok: true,
      pushed: { ok: true, commit: pushed },
      released: { ok: true, commit: released, undo: { ok: true, commit: undone } },
    });

    expect(await lastCommit(clone, since, [mine])).toBeNull();
    expect(await lastCommit(clone, since, [])).toBe(at(14));

    // A person corrected the change on its branch.
    push(11, 'gritship/task-1');
    expect(await lastCommit(clone, since, [mine])).toBe(at(11));
  });

  it('knows a push of GritShip also when its task is gone from the board', async () => {
    const { push, clone } = world();
    const sent = push(12, 'gritship/task-7');
    git(clone, ['fetch', '--quiet', 'origin']);
    git(clone, ['update-ref', 'refs/gritship/pushed/task-7', sent]);

    expect(await lastCommit(clone, since, [])).toBeNull();
  });

  it('fails when the repo cannot be asked', async () => {
    const { clone, from } = world();
    fs.rmSync(from, { recursive: true });

    await expect(lastCommit(clone, since, [])).rejects.toThrow('git could not fetch the repo.');
    await expect(lastCommit(`${clone}-gone`, since, [])).rejects.toThrow();
  });
});
