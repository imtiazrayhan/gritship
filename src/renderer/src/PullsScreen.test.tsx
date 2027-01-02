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

it('opens just the requested pull request with an explicit route to the whole list', () => {
  const review = (number: number) =>
    renderToStaticMarkup(
      <PullsView
        review={number}
        name="thing"
        report={{ ...report, pulls: [{ ...pr, number: 30, title: 'Other item' }, pr] }}
        helm
        deploy={false}
        send={vi.fn()}
        stop={vi.fn()}
      />,
    );
  expect(review(24)).toContain('Improve &lt;docs&gt;');
  expect(review(24)).not.toContain('Other item');
  expect(review(24)).toContain('href="#/p/thing/pulls"');
  expect(review(23)).toContain('is missing from the latest report');
});

it('explains which separately opened repair can be published while its merge stays manual', () => {
  const html = draw(
    { mode: 'autonomous', repairForReview: true, finishRepairs: true },
    { next: 'publish', proposal: { file: 'ui.test.ts', tree: 'a'.repeat(40) } },
  );
  expect(html).toContain('Sentinel will publish');
  expect(html).toContain('You decide whether to merge');
  expect(html).not.toContain('you also approve publishing');
  const verified = draw(
    { mode: 'autonomous', repairForReview: true, finishRepairs: true, finishVerified: true },
    { next: 'publish', proposal: { file: 'ui.test.ts', tree: 'a'.repeat(40) } },
  );
  expect(verified).not.toContain('You decide whether to merge');
  expect(verified).toContain('verify the whole PR');
  const manual = (manual: 'review' | 'attempted') =>
    draw(
      { mode: 'autonomous', repairForReview: true, finishRepairs: true },
      { next: 'owner', proposal: { file: 'ui.test.ts', tree: 'a'.repeat(40), manual } },
    );
  expect(manual('review')).toContain('Please review it before publishing');
  expect(manual('attempted')).toContain('Check GitHub before retrying');
});

it('offers the tested local patch before asking to publish on a separately opened PR', () => {
  const html = draw(
    { mode: 'autonomous', repairForReview: true },
    {
      next: 'owner',
      proposal: { file: 'ui.test.ts', tree: 'a'.repeat(40) },
      blockers: ['Missing test'],
    },
  );
  expect(html).toContain('Review tested fix');
  expect(html).toContain('ui.test.ts');
  expect(html).not.toContain('Squash and merge');
  const preview = draw(
    {
      mode: 'autonomous',
      repairForReview: true,
      previewFix: { number: 24, tree: pr.head, patch: '+assert(<test>)' },
    },
    { proposal: { file: 'ui.test.ts', tree: pr.head }, blockers: ['Missing test'] },
  );
  expect(preview).toContain('+assert(&lt;test&gt;)');
  expect(preview).toContain('Publish fix to docs');
  expect(preview).toContain('leaves the PR open');
});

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

it('queues a repair for independent verification without offering a manual merge through its hold', () => {
  const html = draw(
    { mode: 'autonomous', finishVerified: true },
    { next: 'verify', rechecked: true, blockers: ['Check settings changed.'] },
  );
  expect(html).toContain('Sentinel can continue · 1');
  expect(html).toContain('>Queued<');
  expect(html).toContain('1 to verify');
  expect(html).not.toContain('still blocked');
  expect(html).toContain('Check settings changed.');
  expect(html).not.toContain('Squash and merge');
});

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

it('offers repairs on PRs awaiting owner review only in Autonomous mode and defaults them off', () => {
  const label = 'Repair PRs that need my review';
  expect(draw()).not.toContain(label);
  expect(draw({ mode: 'autonomous' })).toContain('aria-checked="false" aria-label="' + label + '"');
  const html = draw({ mode: 'autonomous', repairForReview: true });
  expect(html).toContain('aria-checked="true" aria-label="' + label + '"');
  expect(html).toContain('You still approve the merge');
});

it('offers finishing low-risk repairs as a separate opt-in only with repair and routing enabled', () => {
  const label = 'Finish low-risk repairs';
  const settings = { mode: 'autonomous' as const, repairForReview: true };
  expect(draw({ mode: 'autonomous' })).not.toContain(label);
  expect(draw({ ...settings, requirePull: false })).not.toContain(label);
  expect(draw(settings)).toContain('aria-checked="false" aria-label="' + label + '"');
  const html = draw({ ...settings, finishRepairs: true });
  expect(html).toContain('aria-checked="true" aria-label="' + label + '"');
  expect(html).toContain('80 changed lines');
  expect(html).not.toContain('You still approve the merge.');
  expect(html).toContain('Automatic repair merges');
  expect(html).toContain('All verified GritShip repairs');
  expect(html).toContain('Allow local checks when CI is unavailable');
  const local = draw(
    { ...settings, finishRepairs: true, finishVerified: true, localChecks: true },
    { ci: 'failed', ciUnavailable: 'billing', merge: 'blocked' },
  );
  expect(local).toContain('CI unavailable');
  expect(local).toContain('billing');
  expect(local).not.toContain('CI passed');
  expect(draw(settings)).not.toContain('Automatic repair merges');
  const expanded = draw({ ...settings, finishRepairs: true, finishVerified: true });
  expect(expanded).toContain('including separately opened PRs');
  expect(expanded).not.toContain('80 changed lines');
});

it('groups GitHub billing holds without counting CI failures that actually ran', () => {
  const held = { ...pr, ci: 'failed' as const, ciUnavailable: 'billing' as const };
  const failed = { ...pr, ci: 'failed' as const, number: 18 };
  const html = draw({ pulls: [held, { ...held, number: 19 }, failed] });
  expect(html).toContain('GitHub billing prevented checks from starting on 2 pull requests.');
  expect(html.match(/Actions spending limit/g)).toHaveLength(1);
  expect(draw({ pulls: [failed] })).not.toContain('Actions spending limit');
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

it('distinguishes routed merge grants, direct-only permission and a required live script', () => {
  const show = (routedGrant: boolean, liveScript = false) =>
    renderToStaticMarkup(
      <PullsView
        name="demo"
        report={{ ...report, mode: 'autonomous', requirePull: false }}
        helm
        deploy
        routedGrant={routedGrant}
        liveScript={liveScript}
        send={vi.fn()}
        stop={vi.fn()}
      />,
    );
  expect(show(true)).toContain('Sentinel can still merge eligible routed PRs');
  expect(show(false)).toContain('Automatic merging is paused');
  expect(show(true, true)).toContain('Automatic merging is paused');
});

it('shows paused automation and keeps disabled workers out of the automatic count', () => {
  const pulls = [
    { ...pr, next: 'fix' as const, task: { worker: 'forge' as const, id: 1 } },
    { ...pr, number: 25, next: 'review' as const },
    // No worker takes part when Sentinel closes a PR.
    { ...pr, number: 26, next: 'close' as const, task: { worker: 'forge' as const, id: 2 } },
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
  expect(draw()).toContain('Sentinel can continue · 2');
  expect(draw('Quiet hours')).toContain('Quiet hours');
  expect(draw('Quiet hours')).toContain('Waiting · 3');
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
it('distinguishes a recovered worker push from a surviving Activity entry', () => {
  const html = draw(
    { mode: 'autonomous' },
    { managed: 'existing', recovered: true, task: { worker: 'forge', id: 3 } },
  );
  expect(html).toContain('Verified from Forge’s saved push and reviewed files');
  expect(html).not.toContain('Forge’s activity');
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
