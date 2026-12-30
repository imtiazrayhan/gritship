import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Task } from '../../shared/board';
import type { Draft } from '../../shared/signal';
import { at, screen, task, website } from './agentsFixture';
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
    props.state.facts.helm!.capacity = { used: 2, limit: 1 };
    props.ai.models = null;
    const html = renderToStaticMarkup(
      <View {...props} projects={[props.desk.project]} place={{ on: 'overview' }} />,
    );
    expect(html).toContain('Inspect checks');
    expect(html).toContain('Expected 200, received 503');
    expect(html).toContain('2 unfinished');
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
    expect(renderToStaticMarkup(<Studio {...project([])} />)).toContain('You’re caught up');
  });
});
