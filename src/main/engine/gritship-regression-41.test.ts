import { expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import { protectedTests } from './regression';

it('keeps the merged regression file and blob when the owner reopens the task', () => {
  const at = '2026-12-28T12:00:00Z';
  const head = 'b'.repeat(40);
  const file = 'src/main/engine/gritship-regression-41.test.ts';
  const regression = { file, blob: 'a'.repeat(40) };
  const task: Task = {
    id: 41,
    added: at,
    key: 'merged-regression',
    title: 'Regression',
    priority: 'p2',
    auto: true,
    by: 'claude',
    why: 'Broken',
    todo: 'Fix',
    evidence: file,
    done: 'Pass the test',
    closed: { as: 'done', at },
    forged: {
      ok: true,
      at,
      by: 'claude',
      branch: 'test',
      folder: 'work',
      files: [],
      more: 0,
      regression,
      checks: {
        ran: true,
        at,
        steps: [{ name: 'test', ok: true, secs: 1, out: null, regressions: [file] }],
        left: [],
        against: { head, base: 'c'.repeat(40) },
      },
      pushed: { ok: true, commit: head, at, base: 'main' },
      opened: { ok: true, number: 1, at, end: { as: 'merged', at } },
    },
  };
  const before = protectedTests([task]);
  delete task.closed;
  expect([before, protectedTests([task])]).toEqual([[regression], [regression]]);
});
