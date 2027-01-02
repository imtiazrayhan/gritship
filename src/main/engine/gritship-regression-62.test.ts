import { expect, it } from 'vitest';
import type { Forged } from '../../shared/board';
import { repeatedFailure } from './forge';

it('does not report a repeated failure for different numbered test files', () => {
  const at = '2026-12-25T10:05:00.000Z';
  const before: Forged = {
    ok: true,
    at,
    by: 'claude',
    branch: 'gritship/task-1',
    folder: 'thing/work/task-1',
    files: [{ path: 'a.ts', added: 1, removed: 1 }],
    more: 0,
    checks: {
      ran: true,
      at,
      steps: [{ name: 'test', ok: false, secs: 3, out: 'FAIL regression-27.test.ts' }],
      left: [],
    },
  };
  const after: Forged = {
    ...before,
    checks: {
      ran: true as const,
      at,
      steps: [{ name: 'test', ok: false, secs: 3, out: 'FAIL regression-33.test.ts' }],
      left: [],
    },
  };

  expect(repeatedFailure(before, after)).toBeNull();
});
