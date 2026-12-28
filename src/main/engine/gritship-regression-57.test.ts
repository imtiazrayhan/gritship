import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import type { Task } from '../../shared/board';
import { edit } from './board';
import { apart } from './diffGate';
import { configure, refresh } from './sentinel';
import type { Remote } from './sentinelGit';
import type { review } from './sentinelReview';

it('does not credit a replacement test with a focused pass while fetching the diff', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-'));
  try {
    const folder = path.join(root, 'demo');
    fs.mkdirSync(folder);
    const at = '2026-12-01T00:00:00.000Z';
    const first = 'npm test -- a.test.ts';
    const replacement = 'npm test -- b.test.ts';
    const pr: Remote = {
      number: 12,
      head: 'a'.repeat(40),
      base: 'b'.repeat(40),
      branch: 'gritship/task-1',
      target: 'main',
      main: true,
      title: 'Update link',
      author: 'dev',
      body: 'Fix broken link',
      files: 1,
      additions: 1,
      deletions: 1,
      fork: false,
      draft: false,
      approval: 'none',
      merge: 'clean',
      method: 'merge',
      ci: 'passed',
      state: 'OPEN',
    };
    const steps = [{ name: 'test', ok: false, alone: true as const, secs: 1, out: null }];
    const task: Task = {
      id: 1,
      title: pr.title,
      key: 'link',
      why: 'Broken',
      evidence: '404',
      todo: 'Fix it',
      done: first,
      priority: 'p2',
      auto: true,
      by: 'claude',
      added: at,
      forged: {
        ok: true,
        at,
        by: 'claude',
        branch: pr.branch,
        folder: 'work/task-1',
        more: 0,
        files: [{ path: 'ui.ts', added: 1, removed: 1 }],
        checks: { ran: true, at, steps, left: [] },
        held: [{ stops: 'release', said: apart(steps) }],
        pushed: { ok: true, at, commit: pr.head, base: pr.target },
        opened: { ok: true, number: pr.number, at, routed: pr.head },
      },
    };
    const project = { repo: 'https://github.com/owner/demo', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    fs.writeFileSync(path.join(folder, 'services.json'), JSON.stringify({ github: true }));
    fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify({ tasks: [task] }));
    configure('demo', { mode: 'autonomous', requirePull: true }, root);
    const reviewer = vi.fn<typeof review>().mockResolvedValue({
      at,
      by: 'codex',
      summary: 'Fixes the link.',
      findings: [],
      owner: false,
    });
    const remote = {
      list: async () => [pr],
      view: async () => pr,
      diff: async () => ({ patch: 'private patch', owner: false }),
      merge: async () => 'c'.repeat(40),
    };
    await refresh('demo', {
      root,
      remote,
      review: reviewer,
      automatic: () => true,
      recheck: async () => ({
        ran: true,
        at,
        left: [],
        steps: [{ name: first, ok: true, secs: 1, out: null }],
      }),
    });
    remote.diff = async () => {
      edit('demo', task.id, { done: replacement }, root);
      return { patch: 'private patch', owner: false };
    };
    await refresh('demo', { root, remote, review: reviewer });
    expect(reviewer.mock.calls.map((call) => [call[3]?.done, call[4]])).toEqual([
      [first, undefined],
      [replacement, undefined],
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
