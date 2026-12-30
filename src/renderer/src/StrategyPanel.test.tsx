import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Strategy } from '../../shared/strategy';
import { helm, screen, task } from './agentsFixture';
import { HelmScreen } from './HelmScreen';
import { OverviewScreen } from './OverviewScreen';
import { to } from './route';

const strategy: Strategy = {
  start: '2026-12-18',
  end: '2027-01-16',
  focus: 'Retain',
  reason: 'Repeat visits fell.',
  warning: 'Limited history.',
  objectives: [
    { objective: 'Retain', count: 1, action: 'Save progress.', measure: 'Return visits' },
    { objective: 'Build', count: 2, action: 'Fix sync.', measure: 'Sync errors' },
  ],
  weeks: [
    {
      start: '2026-12-18',
      end: '2026-12-24',
      aim: 'Keep drafts',
      tasks: [
        { id: 8, objective: 'Retain', why: 'Resume work', assessment: '1 file cited' },
        { id: 99, objective: 'Build', why: 'Missing item' },
      ],
    },
    { start: '2026-12-25', end: '2026-12-31', aim: 'Test', tasks: [] },
    { start: '2027-01-01', end: '2027-01-07', aim: 'Ship', tasks: [] },
    { start: '2027-01-08', end: '2027-01-16', aim: 'Review', tasks: [] },
  ],
  lessons: [
    {
      at: '2026-12-17T01:00:00Z',
      task: 8,
      objective: 'Build',
      result: 'failed',
      detail: '<b>Offline</b>',
    },
    { at: '2026-12-16T01:00:00Z', task: 0, objective: 'Retain', result: 'hold', detail: 'Wait' },
  ],
};
const planned = { ...helm, strategy };
const { board, profile } = screen().state.facts;

it('keeps the focus and warning visible before the expandable objectives and schedule', () => {
  const html = renderToStaticMarkup(<HelmScreen {...screen({ helm: planned })} />);
  const [summary, plan] = html.split('<summary>Objectives and weekly plan</summary>');
  expect(summary).toContain('Repeat visits fell.');
  expect(summary).toContain('Limited history.');
  expect(plan).toMatch(/Save progress.*Week 1.*Week 4/);
  expect(html).toContain('<details class="shut"><summary>Objectives and weekly plan</summary>');
});

it('shows the local plan in priority order with the supplied UTC weeks and limits', () => {
  const html = renderToStaticMarkup(<HelmScreen {...screen({ helm: planned })} />);
  expect(html).toContain('Repeat visits fell.');
  expect(html).toContain('Limited history.');
  expect(html).toContain('without integrations');
  expect(html).toContain('estimates');
  expect(html).toContain('existing limits');
  expect(html).toMatch(/Save progress.*Return visits.*Fix sync.*Sync errors/);
  expect(html).toContain('2026-12-18 to 2027-01-16 UTC');
  expect(html).toContain('Week 1 · Dec 18 – Dec 24');
  expect(html).toContain('Week 2 · Dec 25 – Dec 31');
  expect(html).toContain('Week 3 · Jan 1 – Jan 7');
  expect(html).toContain('Week 4 · Jan 8 – Jan 16 · Review');
  expect(html).not.toContain('Resume work');
  expect(renderToStaticMarkup(<HelmScreen {...screen()} />)).not.toContain('30-day plan');
});

it('links only current weekly tasks and keeps historical lessons as text', () => {
  const html = renderToStaticMarkup(
    <HelmScreen {...screen({ helm: planned, board: { ...board!, tasks: [task(3), task(8)] } })} />,
  );
  const href = to('thing', { on: 'task', id: 8 });
  expect(html.split(href)).toHaveLength(2);
  expect(html).toContain(`href="${href}">#8 The title of 8</a>`);
  expect(html).toContain('Retain · Resume work');
  expect(html).toContain('1 file cited');
  expect(html).not.toContain('Missing item');
  expect(html).toContain('2026-12-17</time> · Build · failed · #8');
  expect(html).toContain('&lt;b&gt;Offline&lt;/b&gt;');
  expect(html).not.toContain('#0');
});

it('includes the project reading with or without agent intelligence', () => {
  const found = { ...profile!.found!, about: 'Editor', audience: 'Authors' };
  const basic = renderToStaticMarkup(
    <HelmScreen {...screen({ helm: planned, profile: { found } })} />,
  );
  expect(basic).toMatch(/Editor.*Authors/);
  expect(basic).not.toContain('<dt>Stage</dt>');
  const intelligence = {
    stage: 'launch' as const,
    value: 'Save time',
    market: 'Publishing',
    advantage: 'Offline mode',
    alternatives: 'Paper',
    evidence: 'Product tour',
  };
  const full = renderToStaticMarkup(
    <HelmScreen {...screen({ helm: planned, profile: { found: { ...found, intelligence } } })} />,
  );
  for (const value of Object.values(intelligence)) expect(full).toContain(value);
});

it('links Overview to Helm only with a plan outside first run', () => {
  const html = renderToStaticMarkup(<OverviewScreen {...screen({ helm: planned })} />);
  expect(html).toContain(
    `href="${to('thing', { on: 'agent', who: 'helm' })}">30-day plan · Retain</a>`,
  );
  expect(html).not.toContain(strategy.reason);
  expect(renderToStaticMarkup(<OverviewScreen {...screen()} />)).not.toContain('30-day plan');
  const first = screen({ helm: { ...planned, first: { read: true, now: 'helm' } } });
  expect(renderToStaticMarkup(<OverviewScreen {...first} />)).not.toContain('30-day plan');
});

it('shows the preferred agent as conditional on eligibility', () => {
  const html = renderToStaticMarkup(
    <HelmScreen {...screen({ helm: { ...planned, strategy: { ...strategy, lead: 'Signal' } } })} />,
  );
  expect(html).toContain('Signal goes first');
  expect(html).toContain('when enabled and due');
});

it('shows the active allocation, counts and the opt-out on Helm', () => {
  const budget = {
    on: true,
    start: '2026-12-21',
    stage: 'development',
    moved: 10,
    limited: true,
    proven: 'Retain',
    measured: 'Acquire',
    tasks: [{ name: 'Build', baseline: 70, target: 60, used: 2 }],
    discovery: [{ name: 'Beacon', target: 60, used: 0 }],
    explore: true,
  } as const;
  const show = (on: boolean) =>
    renderToStaticMarkup(
      <HelmScreen
        {...screen({
          helm: {
            ...planned,
            strategy: {
              ...strategy,
              budget: { ...budget, on, tasks: [...budget.tasks], discovery: [...budget.discovery] },
            },
          },
        })}
      />,
    );
  expect(show(true)).toContain('Weekly work budget');
  expect(show(true)).toContain('70%');
  expect(show(true)).toContain('60%');
  expect(show(true)).toContain('development mix');
  expect(show(true)).toContain('10 of 10 percentage points');
  expect(show(true)).toContain('experiment win favors Retain');
  expect(show(true)).toContain('adjust again on Monday UTC');
  expect(show(true)).toContain('The next task favors exploration');
  expect(show(false)).not.toContain('Allocation since');
});

it('links the checked file history to the specific task', () => {
  const history = [
    { id: 8, workflow: 'account access', result: 'merged' as const, files: ['src/account.ts'] },
  ];
  const html = renderToStaticMarkup(
    <HelmScreen
      {...screen({
        helm: { ...helm, strategy: { ...strategy, history } },
        board: { ...board!, tasks: [task(8)] },
      })}
    />,
  );
  expect(html).toContain('Files changed in related work');
  expect(html).toContain('account access');
  expect(html).toContain('src/account.ts');
});

it('counts declining errors and increasing activation as favorable observations separately from experiments', () => {
  const observations = [
    {
      task: 1,
      title: 'Errors',
      metric: 'errors' as const,
      baseline: 10,
      after: 5,
      event: strategy.start,
    },
    {
      task: 2,
      title: 'First use',
      metric: 'activation' as const,
      baseline: 40,
      after: 44,
      event: strategy.start,
    },
    {
      task: 3,
      title: 'Signup',
      metric: 'conversion' as const,
      baseline: 52,
      event: strategy.start,
    },
  ];
  const html = renderToStaticMarkup(
    <HelmScreen {...screen({ helm: { ...helm, strategy: { ...strategy, observations } } })} />,
  );
  expect(html).toContain('Metrics moving toward improvement</dt><dd>2 of 2 · 100%');
  expect(html).toContain('2 improved · 0 declined · 0 unchanged · 1 pending');
  expect(html).toContain('href="#/p/thing/tasks/1"');
  expect(html).toContain('10 → 5');
  expect(html).not.toContain('Recent experiments won');
});
