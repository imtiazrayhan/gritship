// The two sidebars, drawn as text without a window: which screens they name, which one is marked,
// and what stands at the end of a row.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Project } from '../../shared/project';
import type { State } from './desk';
import * as page from './pressFixture';
import type { Place } from './route';
import { Inside, Outside } from './Sidebar';

vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);

const project: Project = {
  name: 'thing',
  folder: '~/thing',
  repo: 'https://github.com/o/thing',
  site: null,
};
const state = (facts: object = {}, doing: object = {}) =>
  ({
    facts: { board: null, helm: null, forge: { task: null, step: null }, ...facts },
    doing,
    said: {},
    posted: {},
  }) as unknown as State;
const drawn = (known = state(), place: Place = { on: 'overview' }, of = project, projects = [of]) =>
  renderToStaticMarkup(<Inside project={of} projects={projects} place={place} state={known} />);
/** Each row that opens a screen of the project: its words, what stands at its end, and its address. */
const rows = (html: string) =>
  [
    ...html.matchAll(
      /<a href="([^"]*)"[^>]*>(?:(?!<\/a>).)*?<span class="name">([^<]*)<\/span>(?:<span class="role">[^<]*<\/span><\/span>)?(?:<span class="end">([^<]*)<\/span>)?<\/a>/g,
    ),
  ].map(([, href, name, end]) => [name, end ?? '', href]);

describe('Inside', () => {
  it('keeps the main choices short and shows related tools only in their section', () => {
    expect(rows(drawn()).map(([name]) => name)).toEqual(['Today', 'Work', 'Ask', 'Settings']);
    expect(rows(drawn(state({ mail: [{}] }))).map(([name]) => name)).toEqual([
      'Today',
      'Work',
      'Ask',
      'Mail',
      'Settings',
    ]);
  });

  it('has a row for each screen, for each agent and for a new one', () => {
    const agents = { agents: [{ id: 2, name: 'Issue <reader>', running: false }] };

    const main = [
      ['Today', '', '#/p/thing'],
      ['Work', '', '#/p/thing/tasks'],
      ['Ask', '', '#/p/thing/chats'],
    ];
    const settings = ['Settings', '', '#/p/thing/settings'];
    expect(rows(drawn(state({ agents }), { on: 'tasks', tab: 'open' }))).toEqual([
      ...main,
      ['Changes', '', '#/p/thing/changes'],
      ['Pull requests', '', '#/p/thing/pulls'],
      ['Activity', '', '#/p/thing/activity'],
      settings,
    ]);
    expect(rows(drawn(state({ agents }), { on: 'mailbox', talk: null }))).toEqual([
      ...main,
      ['Mail', '', '#/p/thing/drafts'],
      ['Drafts', '', '#/p/thing/drafts'],
      ['Mailbox', '', '#/p/thing/mailbox'],
      settings,
    ]);
    expect(rows(drawn(state({ agents }), { on: 'settings' }))).toEqual([
      ...main,
      ['Helm', '', '#/p/thing/agents/helm'],
      ['Radar', '', '#/p/thing/agents/radar'],
      ['Forge', '', '#/p/thing/agents/forge'],
      ['Beacon', '', '#/p/thing/agents/beacon'],
      ['Signal', '', '#/p/thing/agents/signal'],
      ['Issue &lt;reader&gt;', '', '#/p/thing/agents/2'],
      ['Add agent', '', '#/p/thing/agents/new'],
      ['Settings', '', '#/p/thing/settings'],
    ]);
    const html = drawn(state({ agents }), { on: 'settings' });
    for (const role of [
      'Team lead',
      'QA &amp; security',
      'Code &amp; PRs',
      'SEO &amp; content',
      'Outreach',
    ]) {
      expect(html).toContain(`<span class="role">${role}</span>`);
    }
  });

  it('names the open project and lets you switch directly from a task, even during a scan', () => {
    const other = { ...project, name: 'Notes & tips' };
    const site = { ...project, name: 'example.com', repo: null, site: 'https://example.com/' };
    const html = drawn(state({ profile: { found: null } }), { on: 'task', id: 7 }, project, [
      other,
      project,
      site,
    ]);
    const picker = /<details class="pick">.*?<\/details>/.exec(html)?.[0] ?? '';
    expect(picker).toMatch(
      /<summary[^>]*aria-label="Switch project: thing"[^>]*>.*thing.*<\/summary>/,
    );
    const links = [...picker.matchAll(/<a href="([^"]+)"([^>]*)>(.*?)<\/a>/g)];
    expect(
      links.map(([, href, attrs, label]) => [
        href,
        label?.replace(/<[^>]*>/g, ''),
        attrs?.includes('aria-current="true"'),
      ]),
    ).toEqual([
      ['#/p/Notes%20%26%20tips', 'Notes &amp; tips', false],
      ['#/p/thing/tasks/7', 'thing', true],
      ['#/p/example.com', 'example.com', false],
      ['#/projects', 'All projects', false],
    ]);
    expect(picker).not.toContain('aria-disabled');
  });

  it('keeps a way to the add form with just one project', () => {
    expect(drawn()).toMatch(/<details class="pick">.*href="#\/projects">.*All projects<\/a>/);
  });

  it('has no row for changes in a project without a repo, which has no code', () => {
    const site = { ...project, repo: null, site: 'https://thing.example/' };
    expect(
      rows(drawn(state(), { on: 'tasks', tab: 'open' }, site)).map(([name]) => name),
    ).not.toContain('Changes');
    expect(
      rows(drawn(state(), { on: 'tasks', tab: 'open' }, site)).map(([name]) => name),
    ).not.toContain('Pull requests');
  });

  it('counts the open tasks and the drafts that wait, and shows no zero', () => {
    const closed = { at: '', as: 'done' };
    const ends = (facts: object) =>
      rows(drawn(state(facts))).flatMap(([name, end]) => (end ? [`${name} ${end}`] : []));

    expect(
      ends({
        board: { tasks: [{ id: 1 }, { id: 2 }, { id: 3, closed }] },
        signal: { drafts: [{ id: 1 }, { id: 2, closed }] },
      }),
    ).toEqual(['Work 2', 'Mail 1']);
    expect(ends({ board: { tasks: [{ id: 3, closed }] }, signal: { drafts: [] } })).toEqual([]);
  });

  it('says it of each agent of the user that works', () => {
    const agents = {
      agents: [1, 2, 3].map((id) => ({ id, name: `Agent ${id}`, running: id > 1 })),
    };
    const html = drawn(state({ agents }), { on: 'settings' });
    expect(rows(html).flatMap(([name, end]) => (end ? [name] : []))).toEqual([
      'Agent 2',
      'Agent 3',
    ]);
  });

  it('says which agents work, whoever started them', () => {
    const agents = {
      agents: [
        { id: 1, name: 'One', running: false },
        { id: 2, name: 'Two', running: true },
      ],
    };
    const known = state({ forge: { task: 14, step: 'checks' }, agents }, { radar: true });

    expect(
      rows(drawn(known, { on: 'team' })).flatMap(([name, end]) => (end ? [`${name} ${end}`] : [])),
    ).toEqual(['Radar Working', 'Forge Working', 'Two Working']);
  });

  it('marks one row: the screen that is open, or the list that a task came from', () => {
    const agents = { agents: [{ id: 2, name: 'Two', running: false }] };
    const marked = (place: Place) =>
      [
        ...drawn(state({ agents }), place).matchAll(
          /aria-current="page">(?:(?!<\/a>).)*?<span class="name">([^<]*)</g,
        ),
      ].map(([, name]) => name);

    expect(marked({ on: 'overview' })).toEqual(['Today']);
    // A chat in the card of the overview is still the overview.
    expect(marked({ on: 'overview', chat: 4 })).toEqual(['Today']);
    expect(marked({ on: 'chats' })).toEqual(['Ask']);
    expect(marked({ on: 'chat', id: 4 })).toEqual(['Ask']);
    expect(marked({ on: 'tasks', tab: 'closed' })).toEqual(['Work']);
    expect(marked({ on: 'task', id: 9 })).toEqual(['Work']);
    expect(marked({ on: 'new-task' })).toEqual(['Work']);
    expect(marked({ on: 'drafts', tab: 'sent', id: 3 })).toEqual(['Mail']);
    expect(marked({ on: 'agent', who: 'beacon' })).toEqual(['Beacon']);
    expect(marked({ on: 'agent', who: 2 })).toEqual(['Two']);
    expect(marked({ on: 'new-agent' })).toEqual(['Add agent']);
    expect(marked({ on: 'settings' })).toEqual(['Settings']);
  });

  it('keeps clicks on unavailable destinations on the current screen', () => {
    const links = (known: State) => {
      page.drawn(
        <Inside project={project} projects={[project]} place={{ on: 'settings' }} state={known} />,
      );
      return ['tasks', 'team'].map((path) => page.part('a', (p) => p.href === '#/p/thing/' + path));
    };
    for (const link of links(state({ profile: { found: null } }))) {
      const preventDefault = vi.fn();
      expect(link['aria-disabled']).toBe(true);
      (link.onClick as (event: object) => void)({ preventDefault });
      expect(preventDefault).toHaveBeenCalledOnce();
    }
    for (const link of links(state())) expect(link.onClick).toBeUndefined();
  });

  it('dims and marks locked screens until the initial project scan finishes', () => {
    const agents = { agents: [{ id: 2, name: 'Two', running: false }] };
    const lockedNames = (html: string) =>
      [
        ...html.matchAll(
          /<a href="[^"]*" class="locked" aria-disabled="true" title="Available once the initial project scan finishes"[^>]*>(?:(?!<\/a>).)*?<span class="name">([^<]*)<\/span>/g,
        ),
      ].map(([, name]) => name);

    const unread = state({ profile: { found: null }, agents });
    const unreadHtml = drawn(unread, { on: 'settings' });
    expect(lockedNames(drawn(unread, { on: 'tasks', tab: 'open' }))).toEqual([
      'Work',
      'Ask',
      'Changes',
      'Pull requests',
      'Activity',
    ]);
    expect(lockedNames(drawn(unread, { on: 'mailbox', talk: null }))).toEqual([
      'Work',
      'Ask',
      'Mail',
      'Drafts',
      'Mailbox',
    ]);
    expect(lockedNames(unreadHtml)).toEqual([
      'Work',
      'Ask',
      'Helm',
      'Radar',
      'Forge',
      'Beacon',
      'Signal',
      'Two',
      'Add agent',
    ]);

    const readyHtml = drawn(state({ profile: { found: { summary: 'A product' } }, agents }), {
      on: 'settings',
    });
    expect(lockedNames(readyHtml)).toEqual([]);
  });
});

describe('Outside', () => {
  it('has the projects and the AI tools', () => {
    const html = renderToStaticMarkup(<Outside at="tools" />);

    expect(rows(html)).toEqual([
      ['All projects', '', '#/projects'],
      ['AI tools', '', '#/tools'],
    ]);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/href="#\/tools" aria-current="page"/);
  });

  // The app shows the AI tools for every address then, so a link to the projects would do nothing.
  it('has the AI tools alone while no tool is ready, with the GritShip sailboat emblem', () => {
    const html = renderToStaticMarkup(<Outside at="tools" alone />);

    expect(rows(html)).toEqual([['AI tools', '', '#/tools']]);
    expect(html).toContain('class="emblem"');
  });
});
