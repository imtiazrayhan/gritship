import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Entry, Sentinel } from '../../shared/sentinel';
import { PullsView } from './PullsScreen';

const pr: Entry = {
  number: 24,
  head: 'a'.repeat(40),
  base: 'b'.repeat(40),
  target: 'main',
  main: true,
  branch: 'docs',
  title: 'Improve <docs>',
  author: 'dev',
  draft: false,
  fork: false,
  files: 1,
  additions: 2,
  deletions: 0,
  ci: 'passed',
  approval: 'approved',
  merge: 'clean',
  method: 'squash',
  held: false,
  blockers: [],
  manual: [],
  canFix: false,
  review: {
    at: '2026-12-01T00:00:00Z',
    by: 'codex',
    summary: 'Link works.',
    findings: [],
    owner: false,
  },
};
const report: Sentinel = {
  mode: 'assisted',
  requirePull: true,
  github: true,
  at: '2026-12-02T00:00:00Z',
  busy: null,
  error: null,
  pulls: [pr],
  history: [],
};

function draw(change: Partial<Sentinel> = {}, row: Partial<Entry> = {}) {
  return renderToStaticMarkup(
    <PullsView
      name="demo"
      report={{ ...report, pulls: [{ ...pr, ...row }], ...change }}
      helm
      deploy
      send={vi.fn()}
      stop={vi.fn()}
    />,
  );
}

it('shows the exact commit, target, review and matching one-click merge action', () => {
  const html = draw();
  for (const words of [
    'Pull requests',
    'Sentinel',
    'Require pull requests',
    'Improve &lt;docs&gt;',
    'aaaaaaaa',
    'docs → main',
    'CI passed',
    'GitHub review approved',
    'Link works.',
    'Squash and merge',
    'View on GitHub',
    'Hold',
  ])
    expect(html).toContain(words);
  expect(draw({}, { method: 'merge' })).toContain('Merge reviewed commit');
});
it('explains why a PR waits and leaves writes out of review only and blocked rows', () => {
  expect(draw({ mode: 'review' })).not.toContain('Squash and merge');
  expect(draw({ mode: 'review', requirePull: false })).toContain(
    'Auto-deploy can still release directly.',
  );
  expect(draw({ mode: 'off' })).not.toContain('Squash and merge');
  const html = draw({}, { held: true, blockers: ['Waiting for CI.'] });
  expect(html).toContain('Waiting for CI.');
  expect(html).toContain('Resume');
  expect(html).not.toContain('Squash and merge');
  expect(draw({ busy: 'Reviewing #24' })).toContain('Stop project');
  expect(draw({ github: false })).toContain('settings?tab=connections">Mail &amp; services</a>');
  expect(draw({ pulls: [] })).toContain('No open pull requests.');
});
it('shows a repair for CI and conflicts even when the reader found nothing', () => {
  for (const issue of [{ ci: 'failed' }, { merge: 'conflicts' }] as const) {
    const html = draw({}, { ...issue, canFix: true, task: { id: 4, worker: 'forge' } });
    expect(html).toContain('Needs fixes');
    expect(html).toContain('Send to Forge for fixes');
    expect(html).not.toContain('Squash and merge');
  }
});
it('offers fixes to the right worker for the linked task and escapes findings', () => {
  const row: Partial<Entry> = {
    review: { ...pr.review!, findings: ['<script>bad()</script>'] },
    canFix: true,
    task: { worker: 'beacon', id: 7 },
    blockers: ['Resolve findings.'],
  };
  const html = draw({}, row);
  expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;');
  expect(html).toContain('#/p/demo/tasks/7');
  expect(html).toContain('Send to Beacon for fixes');
  expect(html).not.toContain('Squash and merge');
  expect(draw({ mode: 'review' }, row)).not.toContain('Send to Beacon');
});
