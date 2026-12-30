import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { Task, Checks } from '../../shared/board';
import { demonstrated } from '../../shared/verification';
import { checked, known } from './board';
import { CODEX } from './models';
import { firstResult, performance, prefer, results } from './performance';

const at = '2026-12-23T12:00:00.000Z',
  now = new Date(at),
  commit = 'a'.repeat(40);
const step = { name: 'test', ok: true, secs: 1, out: null };
const checks: Extract<Checks, { ran: true }> = { ran: true, at, steps: [step], left: [] };
const change = {
  ok: true as const,
  at,
  by: 'claude' as const,
  branch: 'gritship/task-1',
  folder: '~/work/task-1',
  files: [{ path: 'src/test.ts', added: 1, removed: 0 }],
  more: 0,
  checks,
  pushed: { ok: true as const, at, commit, base: 'main' },
};
const release = {
  ok: true as const,
  at,
  commit,
  base: 'main',
  url: 'https://example.org',
  test: 'held' as const,
  deployment: { at, revision: commit },
};
const task = (id: number, more: Partial<Task> = {}): Task => ({
  id,
  added: at,
  by: 'claude',
  title: 'Test',
  key: 'task-' + id,
  priority: 'p2',
  auto: true,
  why: 'why',
  todo: 'todo',
  evidence: 'seen',
  done: 'done',
  ...more,
});

it('preserves the first check and model across corrections and reloads, dropping unknown model names', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'first-check-'));
  try {
    const folder = path.join(root, 'test');
    fs.mkdirSync(folder);
    fs.writeFileSync(
      path.join(folder, 'project.json'),
      JSON.stringify({ repo: 'https://github.com/owner/test', site: null }),
    );
    const corrupt = task(2, {
      firstCheck: { at, model: 'untrusted', worker: 'forge', passed: true },
    });
    fs.writeFileSync(
      path.join(folder, 'board.json'),
      JSON.stringify({ tasks: [task(1, { forged: change }), corrupt], last: null }),
    );
    expect(known('test', root).tasks[1]?.firstCheck).toBeUndefined();
    expect(
      checked(
        'test',
        1,
        at,
        { ...checks, steps: [{ ...step, ok: false }] },
        root,
        'claude-opus-5-6',
      ).ok,
    ).toBe(true);
    expect(checked('test', 1, at, checks, root, CODEX.coder).ok).toBe(true);
    expect(known('test', root).tasks[0]?.firstCheck).toEqual({
      at,
      model: 'claude-opus-5-6',
      worker: 'forge',
      passed: false,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it('separates checked delivery from live proof, owner input, project-wide usage and rollbacks', () => {
  const firstCheck = firstResult(checks, 'forge', CODEX.coder)!;
  const closed = { as: 'done' as const, at };
  const tasks = [
    task(1, {
      closed,
      firstCheck,
      forged: {
        ...change,
        released: release,
        checks: { ...checks, workflow: { fingerprint: 'a', status: 'passed' } },
      },
      notes: [
        { at, text: 'try this' },
        { at, text: 'answer', by: 'helm' },
      ],
    }),
    task(2, {
      closed,
      by: 'you',
      forged: {
        ...change,
        opened: { ok: true, number: 5, at, end: { as: 'merged', at: '2026-12-10T12:00:00.000Z' } },
      },
    }),
    task(3, { closed: { at, as: 'unwanted' } }),
    task(4, { forged: { ...change, released: { ...release, undo: { ok: true, commit, at } } } }),
    task(5, {
      firstCheck: { ...firstCheck, passed: false },
      forged: { ...change, released: { ...release, deployment: { at, revision: null } } },
    }),
    task(6, {
      forged: {
        ...change,
        checks: { ...checks, steps: [{ ...step, empty: true as const }] },
        released: release,
      },
    }),
    task(7, { forged: { ok: false, at, why: 'later', detail: null } }),
  ];
  const summary = performance(tasks, new Map([[5, 2]]), now, {
    runs: 6,
    input: 10,
    cached: 20,
    output: 30,
    byEngine: { codex: 6, claude: 0, agy: 0 },
  });
  expect(summary).toMatchObject({
    decided: 2,
    accepted: 1,
    attempts: 5,
    landed: 2,
    delivery: { direct: 2, merged: 1, demonstrated: 1 },
    deployed: 1,
    demonstrated: 1,
    repeated: 1,
    rollbacks: 1,
    releases: 4,
    firstChecks: 2,
    passedFirst: 1,
    comments: 1,
    weekly: { landed: 1, tokens: 60, runs: 6 },
  });
  expect(performance([], new Map(), now).weekly).toEqual({ landed: 0 });
  expect(demonstrated(tasks[1]!)).toBeUndefined();
  expect(
    demonstrated(
      task(9, {
        forged: { ...change, released: { ...release, trial: { script: 'smoke', end: checks } } },
      }),
    ),
  ).toBe('Live script passed');
  const file = 'gritship-regression-9.test.ts';
  expect(
    demonstrated(
      task(9, {
        forged: {
          ...change,
          regression: { file, blob: commit },
          checks: { ...checks, steps: [{ ...step, regressions: [file] }] },
        },
      }),
    ),
  ).toContain('Regression');
});

it('credits checked pushes and local behavior evidence even when the website cannot identify its revision', () => {
  const available = { ...release, deployment: { at, revision: null } };
  const rows = [
    task(1, {
      forged: {
        ...change,
        released: available,
        checks: { ...checks, workflow: { fingerprint: 'b', status: 'passed' } },
      },
    }),
    task(2, { forged: { ...change, released: { ...available, commit: 'c'.repeat(40) } } }),
    task(3, { forged: { ...change, released: { ...available, base: 'other' } } }),
    task(4, { forged: { ...change, released: { ...available, test: 'broke' } } }),
    task(5, { forged: change }),
    task(6, { closed: { as: 'unwanted', at }, forged: { ...change, released: available } }),
    task(7, { forged: { ...change, released: { ...release, url: '', test: 'unmonitored' } } }),
  ];
  expect(performance(rows, new Map(), now)).toMatchObject({
    delivery: { direct: 2, merged: 0, demonstrated: 1 },
    landed: 1,
    deployed: 0,
    demonstrated: 0,
    weekly: { landed: 1 },
  });
});
it('omits base failures, skipped tests, incomplete runs and unavailable workflows from first-pass rates', () => {
  for (const value of [
    { ...checks, steps: [{ ...step, empty: true as const }] },
    { ...checks, left: ['test'] },
    { ...checks, steps: [{ ...step, ok: false, alone: true as const }] },
    { ...checks, workflow: { status: 'unavailable' as const, fingerprint: 'f' } },
  ])
    expect(firstResult(value, 'beacon', CODEX.draft)).toBeUndefined();
});
it('uses recent outcomes for the same job and model only with enough data and a clear lead', () => {
  const family = [CODEX.coder, 'claude-opus-5-6'];
  const samples = family.flatMap((model, n) =>
    Array.from({ length: 5 }, (_, i) =>
      task(1 + i + n * 5, {
        firstCheck: { model, worker: 'forge', at, passed: n === 1 || i === 0 },
        forged: { ...change, released: release },
      }),
    ),
  );
  const rows = results(samples, now);
  const free = () => false;
  expect(prefer(family, 'forge', rows, free)).toEqual([...family].reverse());
  expect(prefer(family, 'beacon', rows, free)).toBe(family);
  expect(prefer(family, 'forge', rows, (m) => m === family[1])).toBe(family);
  expect(prefer(family, 'forge', results(samples.slice(1), now), free)).toBe(family);
  expect(
    prefer(
      family,
      'forge',
      rows.map((r) => ({ ...r, clean: Math.max(4, r.clean) })),
      free,
    ),
  ).toBe(family);
  expect(results(samples, new Date('2027-05-01'))).toEqual([]);
  expect(
    results(
      samples.map((t) => ({ ...t, outside: { able: true } })),
      now,
    ),
  ).toEqual([]);
  expect(
    results(
      samples.map((t) => ({ ...t, rolledBack: [commit] })),
      now,
    ).every((r) => r.clean === 0),
  ).toBe(true);
});

it('does not give a replaced draft credit for delivery of a later change', () => {
  const firstCheck = firstResult(checks, 'forge', CODEX.coder)!;
  const corrected = task(1, {
    firstCheck: { ...firstCheck, at: '2026-12-22T12:00:00.000Z' },
    forged: { ...change, released: release },
  });
  expect(results([corrected], now)).toMatchObject([{ clean: 0, total: 1 }]);
});
