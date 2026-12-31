import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { branchOf, discard } from './forge';
import { statusOf } from './one';

it('pauses Find one bug on disk when its reviewed local fix is discarded', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-discard-'));
  const folder = path.join(root, 'thing');
  const at = '2026-12-25T10:05:00.000Z';
  const file = 'gritship-regression-1.test.ts';
  const task = {
    id: 1,
    key: 'docs-link',
    title: 'Fix the docs link',
    priority: 'p2',
    kind: 'code',
    defect: true,
    auto: true,
    why: 'The link returns a 404.',
    evidence: 'README.md links to /doc.',
    todo: 'Change the link to /docs.',
    done: 'The link opens the docs.',
    added: at,
    by: 'claude',
    forged: {
      ok: true,
      at,
      by: 'claude',
      branch: branchOf(1),
      folder: 'work/task-1',
      files: [
        { path: 'README.md', added: 1, removed: 1 },
        { path: file, added: 1, removed: 0 },
      ],
      more: 0,
      regression: { file, blob: 'a'.repeat(40) },
      checks: {
        ran: true,
        at,
        steps: [{ name: 'test', ok: true, secs: 1, out: null, regressions: [file] }],
        left: [],
      },
      review: { read: true, at, by: 'claude', tree: 'b'.repeat(40), found: [] },
    },
  };
  const run = {
    goal: 'Follow a docs link',
    task: 1,
    limit: 6,
    used: 4,
    phase: 'review',
    detail: 'Inspect the diff.',
  };
  try {
    fs.mkdirSync(path.join(folder, 'work', 'task-1'), { recursive: true });
    execFileSync('git', ['init', '--quiet', '--template=', path.join(folder, 'repo')]);
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    const board = { tasks: [task], last: null };
    fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify(board));
    fs.writeFileSync(path.join(folder, 'one.json'), JSON.stringify(run));

    const result = await discard('thing', 1, root);

    expect({ ok: result.ok, run: statusOf(folder) }).toEqual({
      ok: true,
      run: { ...run, phase: 'stopped', detail: expect.stringMatching(/local fix.*discarded/i) },
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
