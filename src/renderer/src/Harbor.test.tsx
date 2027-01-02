import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Task } from '../../shared/board';
import type { Draft } from '../../shared/signal';
import { at, screen, task, website } from './agentsFixture';
import { weekly } from './planning';
import { View } from './Project';
import { reviewQueue } from './ReviewQueue';
import { Studio } from './Studio';
import { Screens, TeamMap } from './Team';

const time = at('09:30');
const draft: Draft = {
  id: 7,
  site: 'example.com',
  email: 'maya@example.com',
  name: 'Maya',
  kind: 'link',
  page: 'https://example.com/contact',
  why: 'A new listing.',
  subject: 'A guide for readers',
  body: 'Hello Maya',
  added: time,
  by: 'claude',
};
const made: Extract<NonNullable<Task['forged']>, { ok: true }> = {
  ok: true,
  at: time,
  by: 'claude',
  branch: 'change',
  folder: 'change',
  files: [{ path: 'hero.ts', added: 1, removed: 2 }],
  more: 0,
  checks: {
    ran: true,
    at: time,
    steps: [{ name: 'test', secs: 1, ok: true, out: null }],
    left: [],
  },
};
function project(tasks: Task[], drafts: Draft[] = []) {
  return screen({
    board: { tasks, room: 5, last: null, running: false, limits: { open: 40, run: 5 } },
    signal: {
      drafts,
      room: 5,
      last: null,
      running: false,
      readable: true,
      limits: { day: 5, waiting: 10 },
    },
  });
}
describe('Harbor', () => {
  const home = (props: ReturnType<typeof project>) =>
    renderToStaticMarkup(
      <View {...props} projects={[props.desk.project]} place={{ on: 'overview' }} />,
    );

  it('shows the same repair before the diff from both paths and describes what another run can share', () => {
    const checks = {
      ran: true as const,
      at: time,
      left: [],
      steps: [{ name: 'test', ok: false, secs: 1, out: 'Card declined' }],
    };
    const props = project([task(7, { forged: { ...made, checks } })]);
    for (const view of [
      <View {...props} projects={[props.desk.project]} place={{ on: 'task', id: 7 }} />,
      <Studio {...props} />,
    ]) {
      const html = renderToStaticMarkup(view);
      expect(html).toContain('class="button primary">Fix and recheck');
      expect(html).not.toContain('class="button primary">Commit and push');
      expect(html).toContain('Only on this Mac');
      expect(html).toContain('can push');
      expect(html.indexOf('Fix and recheck')).toBeLessThan(
        html.indexOf('hero.ts') < 0 ? Infinity : html.indexOf('hero.ts'),
      );
    }
  });

  it('distinguishes a failure already present without the change from a new failure', () => {
    const checks = {
      ran: true as const,
      at: time,
      left: [],
      steps: [{ name: 'test', ok: false, secs: 1, out: 'fail', alone: true as const }],
    };
    const props = project([task(7, { forged: { ...made, checks } })]);
    const view = renderToStaticMarkup(<Studio {...props} />);
    expect(view).toContain('This check also failed without this change.');
    expect(view).not.toContain('Fix and recheck');
  });
  it('scopes an empty review and shows local GitHub decisions exactly once', () => {
    const props = project([]);
    expect(home(props)).toContain('Pull requests haven’t been checked');
    expect(home(props)).not.toContain('You’re caught up');
    const pr = {
      number: 24,
      next: 'owner',
      title: 'Fix discount codes',
      blockers: ['Mobile test failed'],
    };
    Object.assign(props.state.facts, { pulls: { at: time, error: null, pulls: [pr] } });
    expect(home(props)).toContain('Fix discount codes');
    expect(home(props)).toContain('Mobile test failed');
    expect(home(props)).toContain('href="#/p/thing/pulls/24"');
    expect(home(props)).toContain('Last checked');
    const progress = renderToStaticMarkup(
      <View {...props} projects={[props.desk.project]} place={{ on: 'progress' }} />,
    );
    expect(progress).toContain('href="#/p/thing/pulls/24"');
    expect(progress).not.toContain('Nothing waits for you');
    expect(renderToStaticMarkup(<Studio {...props} />)).toContain('Fix discount codes');
    props.state.facts.board!.tasks.push(
      task(7, {
        forged: {
          ...made,
          pushed: { ok: true, at: time, commit: 'a', base: 'main' },
          opened: { ok: true, at: time, number: 24 },
        },
      }),
    );
    expect(home(props)).not.toContain('Fix discount codes');
    expect(home(props)).toContain('Mobile test failed');
    expect(home(props)).toContain('href="#/p/thing/pulls/24"');
  });

  it('offers a retry instead of describing a failed GitHub lookup as successful', () => {
    const props = project([]);
    Object.assign(props.state.facts, { pulls: { at: time, error: 'Sign in', pulls: [] } });
    expect(home(props)).toContain('Try again');
    expect(home(props)).not.toContain('GitHub · Last checked');
  });

  it('shows the public check outcome and a way back to findings without suggesting automation', () => {
    const props = project([]);
    props.desk.project = website;
    props.state.facts.helm = { ...props.state.facts.helm!, on: false };
    const board = props.state.facts.board!;
    board.last = {
      ok: true,
      by: 'claude',
      at: time,
      added: 2,
      summary: 'Two pages have missing titles.',
    };
    const html = home(props);
    expect(html).toContain('Public page check complete');
    expect(html).toContain('class="button review-first">View findings in Work');
    expect(html).not.toContain('For your review');
    expect(html).toContain('Two pages have missing titles.');
    expect(html).toContain('View findings in Work');
    expect(html).toContain('Check again');
    board.last = { ok: false, at: time, why: 'later', detail: null };
    expect(home(props)).toContain('Public page check didn’t finish');
  });

  it('explains the scope of a pause even when there is a decision waiting', () => {
    const props = project([task(7, { forged: made })]);
    props.state.facts.helm = { ...props.state.facts.helm!, on: false };
    props.state.facts.forge = { task: 11, step: 'code' };
    expect(home(props)).toContain('Automatic starts are paused');
    expect(home(props)).toContain('1 job still running in thing');
    expect(home(props)).toContain('Closing the window keeps GritShip running');
  });

  it('distinguishes a wait, manual assessment and a pause from a clear board', () => {
    const props = project([task(11, { by: 'you', auto: false })]);
    const daily = () => home(props).split('Team map')[0]!;
    expect(daily()).toContain('Awaiting assessment');
    props.state.facts.helm = { ...props.state.facts.helm!, strain: 'battery' };
    expect(daily()).toMatch(/battery|power/);
    Object.assign(props.state.facts.helm!, { on: false });
    props.state.facts.forge = { task: 11, step: 'code' };
    expect(daily()).toContain('Automatic starts are paused');
    expect(daily()).toContain('Current work continues');
  });

  it('distinguishes a pull request from a live release and names a push that opens one', () => {
    const props = project([task(7, { forged: made })]);
    props.state.facts.helm = {
      ...props.state.facts.helm!,
      sentinel: { mode: 'assisted', github: true, requirePull: true },
    };
    expect(renderToStaticMarkup(<Studio {...props} />)).toContain('Push and open pull request');
    props.state.facts.board!.tasks = [
      task(7, {
        closed: { as: 'done', at: time },
        forged: {
          ...made,
          pushed: { ok: true, at: time, commit: 'a', base: 'main' },
          opened: { ok: true, number: 24, at: time, end: { as: 'merged', at: time } },
        },
      }),
    ];
    expect(home(props)).toContain('PR merged · Live version unconfirmed');
  });

  it('puts a named review, active task and team chat ahead of the optional reports', () => {
    const props = project([task(7, { forged: made }), task(8, { title: 'Fix checkout' })]);
    props.state.facts.forge = { task: 8, step: 'code' };
    const html = home(props);
    expect(html).toContain('<summary>Project details and reports</summary>');
    const daily = html.split('<summary>Project details and reports</summary>')[0]!;
    expect(daily).toContain('Today</h1>');
    expect(daily.indexOf('Today</h1>')).toBeLessThan(daily.indexOf('For your review'));
    expect(daily).toContain('Review change');
    expect(daily).toContain('In progress');
    expect(daily).toMatch(/href="#\/p\/thing\/tasks\/8"[^>]*>.*?Fix checkout/);
    expect(daily).toContain('Ask your team');
    expect(daily).toContain('Questions for the team');
    expect(daily).not.toContain('Changes pushed');
    expect(html).toContain('Changes pushed');
  });

  it('shows more than the first decision and gives each its own link', () => {
    const html = home(project([task(7, { forged: made }), task(8, { forged: made })]));
    const review = html.split('For your review')[1]!.split('Team map')[0]!;
    expect(review).toContain('href="#/p/thing/studio/task/7"');
    expect(review).toContain('href="#/p/thing/studio/task/8"');
    expect(review).not.toContain('in Studio');
  });

  it('shows unsent drafts even when no task needs review and never suggests automatic sending', () => {
    const html = home(project([], [draft]));
    expect(html).toContain('href="#/p/thing/studio/draft/7"');
    expect(html).toContain('A guide for readers');
    expect(html).not.toContain('You’re caught up');
    expect(html).not.toContain('0 items');
  });

  it('shows delivery uncertainty and incomplete checks without a misleading success label', () => {
    const tried = home(project([], [{ ...draft, tried: { at: time, through: 'gmail' } }]));
    expect(tried).toContain('Check delivery');
    expect(tried).not.toContain('1 unsent');
    const checks = {
      ran: true as const,
      at: time,
      marks: 'unread' as const,
      left: [],
      steps: [{ name: 'test', secs: 1, ok: true, out: null }],
    };
    const report = home(project([task(7, { forged: { ...made, checks } })]));
    expect(report).not.toContain('1 check passed');
    expect(report).toContain('Review checks');
  });

  it('distinguishes a paused project from one with no tasks or unavailable reviews', () => {
    const props = project([]);
    expect(home(props)).toContain('Add a task or ask your team');
    props.state.facts.helm = { ...props.state.facts.helm!, on: false };
    expect(home(props)).toContain('Automatic starts are paused');
    props.state.facts.board = null;
    expect(home(props)).not.toContain('You’re caught up');
    expect(home(props)).not.toContain('No open tasks');
  });

  it('keeps the task title visible for work on the board without calling it active', () => {
    const html = home(project([task(4, { title: 'Refresh the help page' })]));
    const daily = html.split('<summary>Project details and reports</summary>')[0]!;
    expect(daily).toContain('On your board');
    expect(daily).toContain('Refresh the help page');
    expect(daily).toContain('No start time yet');
    expect(daily).not.toContain('>In progress<');
  });

  it('says of a new page that it waits for the next week, and when it can start', () => {
    const page = { auto: true, kind: 'content', agent: 'growth', page: true } as const;
    const props = project([task(4, page), task(5, { auto: true, kind: 'content' })]);
    const until = at('01:00', 28);
    const helm = props.state.facts.helm!;
    props.state.facts.helm = {
      ...helm,
      content: { ...helm.forge, on: true },
      discovery: {
        ...{ area: 'search', code: 0, content: 1, hours: 1, misses: 0 },
        pagesPaused: { tasks: [4], until },
      },
    };
    const daily = home(props).split('<summary>Project details and reports</summary>')[0]!;
    const waits = `Three new pages began this week · Next start ${weekly(until)}`;
    expect(daily.split(waits)).toHaveLength(2);
    expect(daily).toContain('No start time yet');
  });

  it('uses the latest release event for the last visit, with revision separate from availability', () => {
    const pushed = { ok: true, at: at('07:15'), base: 'main', commit: 'a'.repeat(40) } as const;
    const props = project([
      task(9, {
        forged: {
          ...made,
          pushed,
          released: {
            ...pushed,
            at: time,
            test: 'held',
            url: 'https://example.org/',
            deployment: { at: time, revision: null },
          },
        },
      }),
    ]);
    const view = () =>
      renderToStaticMarkup(
        <View {...props} projects={[props.desk.project]} place={{ on: 'overview' }} />,
      );
    const getItem = vi.fn(() => String(Date.parse(at('08:00'))));
    vi.stubGlobal('window', { localStorage: { getItem } });
    try {
      expect(view()).toContain('1 update since your last visit');
      expect(view()).toContain('Default branch · Site available · revision unknown');
      getItem.mockReturnValue(String(Date.parse(at('10:00'))));
      expect(view()).not.toContain('since your last visit');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps an unrun live check first for inspection and opens the Checks tab', () => {
    const commit = 'a'.repeat(40);
    const unrun = task(7, {
      forged: {
        ...made,
        released: {
          ok: true,
          at: time,
          commit,
          base: 'main',
          url: 'https://thing.example/',
          test: 'held',
          deployment: { at: time, revision: commit },
          expectsTrial: true,
          trial: {
            script: 'test:live',
            end: { ran: false, at: time, why: 'install', detail: null },
          },
        },
      },
    });
    const props = project([task(8, { forged: made }), unrun]);
    expect(reviewQueue(props.state.facts)[0]).toMatchObject({
      id: 7,
      inspect: true,
      detail: 'The required live script test:live did not run.',
    });
    expect(home(props)).toContain('Inspect checks');
    expect(renderToStaticMarkup(<Studio {...props} />)).toMatch(
      /aria-pressed="true"><svg[^>]*>.*?<\/svg> Checks/,
    );
  });

  it('leaves a task that is set aside out of the review queue and of what waits', () => {
    const stuck = { at: time, said: 'The test check failed.', aside: true as const };
    const props = project([task(8, { forged: made }), task(9, { forged: made, stuck })]);
    expect(reviewQueue(props.state.facts).map(({ id }) => id)).toEqual([8]);
    expect(home(props)).toContain('The title of 8');
    expect(home(props)).not.toContain('The title of 9');
  });

  it('leads with the failed check and its cause and keeps the team map optional', () => {
    const broken = task(21, {
      forged: {
        ...made,
        checks: {
          ran: true,
          at: time,
          left: [],
          steps: [{ name: 'test', secs: 1, ok: false, out: 'Expected 200, received 503' }],
        },
      },
    });
    const props = project([broken]);
    const counted = { capacity: { used: 2, limit: 1 as const } };
    props.state.facts.helm = { ...props.state.facts.helm!, ...counted };
    props.ai.models = null;
    const html = renderToStaticMarkup(
      <View {...props} projects={[props.desk.project]} place={{ on: 'overview' }} />,
    );
    expect(html).toContain('Inspect checks');
    expect(html).toContain('Expected 200, received 503');
    expect(html).not.toContain('New work waits for an existing change to finish.');
    expect(html).toContain('Reconnect an AI tool');
    expect(html.indexOf('Inspect checks')).toBeLessThan(html.indexOf('Team map'));
    expect(html).not.toContain('What needs my review?');
  });

  it('uses project work, the shared review queue and real destinations', () => {
    const props = project([task(7, { forged: made }), task(8)], [draft]);
    props.state.facts.forge = { task: 8, step: 'code' };
    const html = renderToStaticMarkup(
      <View
        {...props}
        projects={[props.desk.project]}
        place={{ on: 'overview' }}
        openPalette={() => {}}
      />,
    );
    for (const path of [
      'studio/task/7',
      'studio/draft/7',
      'team',
      'progress',
      'pulse',
      'pulls',
      'screens',
    ])
      expect(html).toContain(`href="#/p/thing/${path}"`);
    expect(html).toContain('1 agent working');
    expect(html).toContain('What needs my review?');
    expect(html).toContain('1 item');
    expect(html).toContain('Outreach');
    expect(html).toContain('What’s in progress?');
    expect(html).toContain('Working on #8');
    expect(html).toContain('1 check passed');
    expect(html).toContain('aria-label="Open command palette"');
    expect(html).toContain('aria-label="Team display"');
    expect(html).toContain('aria-label="Play animation"');
    expect(html).toContain('role="switch" aria-checked="true"');
  });
  it('reports a zero click week and never infers clicks without a reading', () => {
    const map = (clicks: number | null) =>
      renderToStaticMarkup(<TeamMap {...project([])} clicks={clicks} />);
    expect(map(0)).toContain('0 search clicks');
    expect(map(1)).toContain('1 search click');
    expect(map(null)).not.toContain('search clicks');
  });
  it('includes custom agents in the directory and omits repository tools on a website', () => {
    const props = screen({}, { project: website });
    props.state.facts.agents = {
      readable: true,
      limits: { agents: 5, name: { least: 1, most: 40 }, assignment: { least: 1, most: 2000 } },
      agents: [
        {
          id: 4,
          name: 'Support',
          added: time,
          assignment: 'Read the help pages.',
          often: 'week',
          github: false,
          gmail: false,
          running: false,
          last: null,
        },
      ],
    };
    const html = renderToStaticMarkup(<Screens {...props} />);
    expect(html).toContain(`href="#/p/${website.name}/agents/4"`);
    expect(html).not.toContain('>Changes<');
    expect(html).not.toContain('/pulls"');
    expect(html).not.toContain('>Agent settings<');
  });
});

describe('Studio', () => {
  it('starts a code-only review with the purpose, check result and consequences of a push', () => {
    const props = project([task(7, { why: 'Buyers lose their cart.', forged: made })]);
    const html = renderToStaticMarkup(<Studio {...props} />);
    expect(html).toContain('aria-pressed="true">Summary');
    expect(html).toContain('Buyers lose their cart.');
    expect(html).toContain('1 passed');
    expect(html).toContain('a separate branch on GitHub');
    expect(html).toContain('hero.ts');
    expect(html).not.toContain('Discard the change');
    expect(html).toContain('Back to Today');
  });

  it('shows the agent’s note about this change without attributing older comments to it', () => {
    const props = project([
      task(7, {
        forged: made,
        notes: [
          { at: at('08:00'), by: 'forge', text: 'This is the previous attempt.' },
          { at: time, by: 'forge', text: 'The cart now clears only after a successful payment.' },
          { at: at('09:45'), text: 'Thanks!' },
        ],
      }),
    ]);
    const html = renderToStaticMarkup(<Studio {...props} />).split('class="review-summary"')[1]!;
    expect(html).toContain('From Forge');
    expect(html).toContain('The cart now clears only after a successful payment.');
    expect(html).not.toContain('previous attempt');
    expect(html).not.toContain('Thanks!');
  });

  it('highlights correcting a failed check instead of pushing the change', () => {
    const checks = {
      ran: true as const,
      at: time,
      left: [],
      steps: [{ name: 'test', ok: false, secs: 1, out: null }],
    };
    const html = renderToStaticMarkup(
      <Studio {...project([task(7, { forged: { ...made, checks } })])} />,
    );
    expect(html).toContain('class="button">Commit and push the branch');
    expect(html).toContain('class="button primary">Fix and recheck');
    expect(html).toContain('Review the failed checks before pushing.');
  });

  it('explains when the agent needed to push is busy with another task', () => {
    const props = project([task(7, { forged: made }), task(8)]);
    props.state.facts.forge = { task: 8, step: 'code' };
    const html = renderToStaticMarkup(<Studio {...props} />);
    expect(html).toContain('Forge is working on task 8');
    expect(html).toContain('href="#/p/thing/tasks/8"');
  });

  it('immediately shows the reason a push was blocked', () => {
    const props = project([
      task(7, {
        forged: {
          ...made,
          pushed: { ok: false, at: time, why: 'secret', detail: 'private key', commit: null },
        },
      }),
    ]);
    const html = renderToStaticMarkup(<Studio {...props} />);
    expect(html).toMatch(/aria-pressed="true"><svg[^>]*>.*?<\/svg> Checks/);
    expect(html).not.toContain('Commit and push');
    expect(html).toContain('private key');
    const overview = renderToStaticMarkup(
      <View {...props} projects={[props.desk.project]} place={{ on: 'overview' }} />,
    );
    const watch = overview.split('For your review')[1]!.split('Team map')[0]!;
    expect(watch).toContain('Push failed');
    expect(watch).not.toContain('1 check passed');
  });

  it('does not imply that a partial check passed or hide failed checks behind the summary', () => {
    const review = (ok: boolean, empty: boolean) =>
      renderToStaticMarkup(
        <Studio
          {...project([
            task(8, {
              forged: {
                ...made,
                checks: {
                  ran: true,
                  at: time,
                  left: [],
                  steps: [
                    {
                      name: 'test',
                      secs: 1,
                      ok,
                      out: null,
                      ...(empty ? { empty: true as const } : {}),
                    },
                  ],
                },
              },
            }),
          ])}
        />,
      );
    expect(review(true, true)).toContain('No tests ran');
    expect(review(false, false)).toMatch(/aria-pressed="true"><svg[^>]*>.*?<\/svg> Checks/);
  });

  it('links to the reporting conversation and honors Signal’s do-not-contact list', () => {
    const report = task(4, { forged: made });
    const { id, added } = report;
    const props = project([report], [draft]);
    props.state.facts.mail = [
      { service: 'gmail', address: 'me@example.org', name: 'Owner', added: time },
    ];
    props.state.inbox = {
      background: false,
      knowledge: '',
      threads: { 'gmail/8': { account: time, task: { id, added, notify: false } } },
    };
    props.state.facts.signal!.outreach = { days: 7, blocked: [draft.email], contacts: {} };
    props.desk.acts.outreach = async () => ({ ok: true });
    const change = renderToStaticMarkup(<Studio {...props} item={{ kind: 'task', id }} />);
    expect(change).toContain('href="#/p/thing/mailbox/gmail/8"');
    const letter = renderToStaticMarkup(
      <Studio {...props} item={{ kind: 'draft', id: draft.id }} />,
    );
    expect(letter).toContain('On the do-not-contact list');
    expect(letter).not.toContain('Send with Gmail');
    expect(letter).not.toContain('Open in your mail program');
  });
  it('distinguishes a task and a draft with the same ID and excludes closed work', () => {
    const props = project(
      [
        task(1),
        task(7, { forged: made }),
        task(8, { forged: made, closed: { as: 'done', at: time } }),
      ],
      [draft, { ...draft, id: 2, closed: { as: 'sent', at: time } }],
    );
    expect(reviewQueue(props.state.facts).map(({ kind, id }) => [kind, id])).toEqual([
      ['task', 7],
      ['draft', 7],
    ]);
    const taskView = renderToStaticMarkup(<Studio {...props} item={{ kind: 'task', id: 7 }} />);
    expect(taskView).toContain('hero.ts');
    expect(taskView).not.toContain('>Preview<');
    expect(taskView).toContain('aria-label="Review change"');
    expect(taskView).not.toContain('Hello Maya');
    const letter = renderToStaticMarkup(<Studio {...props} item={{ kind: 'draft', id: 7 }} />);
    expect(letter).toContain('Hello Maya');
    expect(letter).toContain('Open in your mail program');
    expect(letter).not.toContain('hero.ts');
  });
  it('shows held work and only offers a before comparison for a captured original', () => {
    const image = { page: '/calendar', before: true, width: 1200, height: 800 };
    const open = (before: boolean) =>
      renderToStaticMarkup(
        <Studio
          {...project([
            task(9, {
              forged: {
                ...made,
                held: [{ stops: 'push', said: 'Review the install script' }],
                pictures: { ok: true, at: time, pages: [{ ...image, before }], more: 0 },
              },
            }),
          ])}
        />,
      );
    expect(open(true)).toContain('Review the install script');
    expect(open(true)).toContain('aria-label="Compare screenshots"');
    expect(open(false)).toContain('New page');
    expect(open(false)).not.toContain('aria-label="Compare screenshots"');
  });
  it('uses the existing approval lock and the owner-facing explanation', () => {
    const props = project([task(2, { approval: true, why: 'Fix the contrast.' })]);
    props.state.doing.task = 2;
    const html = renderToStaticMarkup(<Studio {...props} />);
    expect(html).toContain('Fix the contrast.');
    expect(html).toContain('Saving changes to the board');
    expect(html).toContain('disabled="">Approve and run Forge</button>');
  });
  it('keeps a stale link off another task and provides a way to the next review', () => {
    const html = renderToStaticMarkup(
      <Studio {...project([task(7, { forged: made })])} item={{ kind: 'task', id: 5 }} />,
    );
    expect(html).toContain('no longer waiting for review');
    expect(html).toContain('Next review');
    expect(html).not.toContain('Commit and push');
    const empty = renderToStaticMarkup(<Studio {...project([])} />);
    expect(empty).toContain('No tasks or drafts to review');
    expect(empty).toContain('Pull requests haven’t been checked');
  });
});
