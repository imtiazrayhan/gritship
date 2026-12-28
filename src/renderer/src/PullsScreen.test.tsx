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

it('separates Sentinel work, owner decisions and waits with the active PR visible', () => {
  const pulls = (['review', 'fix', 'merge', 'recheck', 'update', 'owner', 'wait'] as const).map(
    (next, number) => ({ ...pr, number: number + 1, next }),
  );
  const html = draw({ mode: 'autonomous', pulls, busy: 'Reviewing #1' });
  expect(html).toContain('Reviewing #1');
  expect(html).toContain('Sentinel can continue · 5');
  expect(html).toContain('Needs you · 1');
  expect(html).toContain('Waiting · 1');
  expect(html).toContain('Filter pull requests');
  expect(draw({ mode: 'autonomous', pulls: [{ ...pr, next: 'owner' }] })).toContain(
    'Needs you · 1',
  );
  expect(draw({ mode: 'off', pulls })).not.toContain('Sentinel can continue');
});

it('shows paused automation and keeps disabled workers out of the automatic count', () => {
  const pulls = [
    { ...pr, next: 'fix' as const, task: { worker: 'forge' as const, id: 1 } },
    { ...pr, number: 25, next: 'review' as const },
  ];
  const draw = (pause?: string) =>
    renderToStaticMarkup(
      <PullsView
        name="demo"
        report={{ ...report, mode: 'autonomous', pulls }}
        helm
        deploy
        workers={{ forge: false, beacon: true }}
        pause={pause}
        send={vi.fn()}
        stop={vi.fn()}
      />,
    );
  expect(draw()).toContain('Sentinel can continue · 1');
  expect(draw('Quiet hours')).toContain('Quiet hours');
  expect(draw('Quiet hours')).toContain('Waiting · 2');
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
it('summarizes rechecks and offers only the action available for each revision', () => {
  const retry = { ...pr, canRecheck: true as const, blockers: ['Original checks failed.'] };
  const update = {
    ...pr,
    rechecked: true as const,
    number: 25,
    canUpdate: true as const,
    blockers: ['Behind.'],
  };
  const ready = { ...pr, rechecked: true as const, number: 26 };
  const pulls = [retry, update, ready];
  const html = draw({ pulls });
  expect(html).toContain('3 affected PRs · 1 ready to merge · 1 to update · 1 to recheck');
  expect(html).toContain('Local checks passed against bbbbbbbb');
  expect(html).toContain('Recheck proposed merge');
  expect(html).toContain('Update branch');
  expect(html.match(/Squash and merge/g)).toHaveLength(1);
  expect(
    draw({ pulls: [...pulls, { ...pr, number: 27, held: true, rechecked: false }] }),
  ).toContain('4 affected PRs · 1 ready to merge · 1 to update · 1 to recheck · 1 still blocked');
  expect(draw({ mode: 'review', pulls })).not.toMatch(/Recheck proposed merge|Update branch/);
});

it('explains automatic ownership and correction separately from merge permission', () => {
  const html = draw(
    { mode: 'autonomous' },
    { managed: 'existing', canFix: true, automaticFix: true, task: { worker: 'beacon', id: 7 } },
  );
  expect(html).toContain('Existing PR verified from Beacon’s activity');
  expect(html).toContain('can fix this branch even with automatic merging off');
  expect(draw({ mode: 'review' }, { managed: 'existing' })).not.toContain('Existing PR verified');
});
it('counts an existing PR pending verification once and distinguishes focused tests', () => {
  const html = draw(
    { mode: 'autonomous' },
    { canRecheck: true, needsChecks: true, focused: 'ready' },
  );
  expect(html).toContain('Run focused tests');
  expect(html).not.toContain('-1 still blocked');
  expect(draw({ mode: 'autonomous' }, { focused: 'passed' })).toContain('Focused tests passed');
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

it('shows the per-requirement evidence as text beside the Sentinel review', () => {
  const html = draw(
    {},
    {
      review: {
        ...pr.review!,
        criteria: [
          {
            criterion: 'Survives refresh',
            status: 'uncertain',
            evidence: 'Missing <reload> check.',
          },
        ],
      },
    },
  );
  expect(html).toContain('Reviewer assessment · 0 of 1 supported');
  expect(html).toContain('Survives refresh');
  expect(html).toContain('Missing &lt;reload&gt; check.');
});
