import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import { progress, ProjectProgress } from './ProjectProgress';

const at = '2026-12-22T10:00:00Z';
const now = Date.parse(at);
const task = (id: number, title: string, more: object = {}) =>
  ({
    id,
    title,
    by: 'claude',
    key: 'review',
    priority: 'p2',
    added: at,
    why: 'Hard to use',
    evidence: 'src/start.ts',
    ...more,
  }) as Task;
const passed = { ran: true, steps: [{ name: 'test', ok: true }], left: [] };
const commit = 'a'.repeat(40);
const released = {
  ok: true,
  test: 'held',
  at,
  url: 'https://example.org/',
  commit,
  deployment: { revision: commit, at },
};
const work = (more: object = {}) => ({ forged: { ok: true, checks: passed, released, ...more } });

it('prioritizes supported open findings without requiring measurement or treating a proposal as a result', () => {
  const tasks = [
    task(1, 'One'),
    task(2, 'No evidence', { evidence: '' }),
    task(3, 'Important', { priority: 'p1' }),
    task(4, 'Closed', { closed: { as: 'done' } }),
    task(5, 'Two'),
    task(6, 'Three'),
    task(7, 'Outside', { outside: { able: false } }),
  ];
  expect(progress(tasks, now).opportunities.map((t) => t.id)).toEqual([3, 6, 5]);
  const html = renderToStaticMarkup(<ProjectProgress name="demo" tasks={tasks} />);
  expect(html).toContain('Impact on users is still an estimate');
  expect(html).toContain('#/p/demo/tasks/3');
  expect(html).not.toContain('Verified');
  expect(html).not.toContain('Connect');
});
it.each([
  ['Signup form', 'posthog'],
  ['Update sitemap', 'search'],
  ['Cancel subscription', 'stripe'],
  ['Fix unhandled exception', 'sentry'],
])('suggests one relevant measurement after %s', (title, source) => {
  const tasks = [
    task(1, 'SEO', work({ released: { ...released, at: '2026-12-21T00:00:00Z' } })),
    task(2, title, work()),
  ];
  expect(progress(tasks, now)).toMatchObject({ live: 2, tested: 2, suggestion: { source, id: 2 } });
  expect(progress(tasks, now + 14 * 86400000).suggestion).toBeUndefined();
});
it('does not suggest connections for unverified, reverted or unrelated changes', () => {
  for (const r of [
    undefined,
    { ...released, test: 'broke' },
    { ...released, undo: {} },
    { ...released, trial: { end: null } },
    { ...released, trial: { end: { ran: true, steps: [{ ok: false }] } } },
  ]) {
    const result = progress(
      [
        task(
          1,
          'SEO',
          work({
            released: r,
            checks: { ran: true, steps: [{ name: 'test', ok: true, empty: true }] },
          }),
        ),
      ],
      now,
    );
    expect(result).toMatchObject({ tested: 0, live: 0, suggestion: undefined });
  }
  expect(progress([task(1, 'Update navigation', work())], now).suggestion).toBeUndefined();
});

it('separates 56 healthy responses from a revision match', () => {
  const tasks = Array.from({ length: 56 }, (_, i) =>
    task(i, 'Signup', work({ released: { ...released, deployment: { at, revision: null } } })),
  );
  expect(progress(tasks, now)).toMatchObject({ available: 56, live: 0, suggestion: undefined });
  const html = renderToStaticMarkup(<ProjectProgress name="demo" tasks={tasks} />);
  expect(html).toContain('56 available');
  expect(html).toContain('0 revisions confirmed');
});

it('omits a different deployment and a failed browser workflow from the matching success counts', () => {
  const wrong = task(
    8,
    'Signup',
    work({
      checks: { ...passed, workflow: { status: 'failed' } },
      released: {
        ...released,
        commit: 'a'.repeat(40),
        url: 'https://example.org',
        deployment: { revision: 'b'.repeat(40), at },
      },
    }),
  );
  expect(progress([wrong], now)).toMatchObject({ tested: 0, live: 0 });
});
