// The two sidebars, drawn as text without a window: which screens they name, which one is marked,
// and what stands at the end of a row.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Project } from '../../shared/project';
import type { State } from './desk';
import type { Place } from './route';
import { Inside, Outside } from './Sidebar';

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
  it('has a row for each screen, for each agent and for a new one', () => {
    const agents = { agents: [{ id: 2, name: 'Issue <reader>', running: false }] };

    expect(rows(drawn(state({ agents })))).toEqual([
      ['Overview', '', '#/p/thing'],
      ['Tasks', '', '#/p/thing/tasks'],
      ['Changes', '', '#/p/thing/changes'],
      ['Pull requests', '', '#/p/thing/pulls'],
      ['Drafts', '', '#/p/thing/drafts'],
      ['Mailbox', '', '#/p/thing/mailbox'],
      ['Activity', '', '#/p/thing/activity'],
      ['Chats', '', '#/p/thing/chats'],
      ['Helm', '', '#/p/thing/agents/helm'],
      ['Radar', '', '#/p/thing/agents/radar'],
      ['Forge', '', '#/p/thing/agents/forge'],
      ['Beacon', '', '#/p/thing/agents/beacon'],
      ['Signal', '', '#/p/thing/agents/signal'],
      ['Issue &lt;reader&gt;', '', '#/p/thing/agents/2'],
      ['Add agent', '', '#/p/thing/agents/new'],
      ['Settings', '', '#/p/thing/settings'],
    ]);
    const html = drawn(state({ agents }));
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
    expect(rows(drawn(state(), undefined, site)).map(([name]) => name)).not.toContain('Changes');
    expect(rows(drawn(state(), undefined, site)).map(([name]) => name)).not.toContain(
      'Pull requests',
    );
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
    ).toEqual(['Tasks 2', 'Drafts 1']);
    expect(ends({ board: { tasks: [{ id: 3, closed }] }, signal: { drafts: [] } })).toEqual([]);
  });

  it('says it of each agent of the user that works', () => {
    const agents = {
      agents: [1, 2, 3].map((id) => ({ id, name: `Agent ${id}`, running: id > 1 })),
    };
    const html = drawn(state({ agents }));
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

    expect(rows(drawn(known)).flatMap(([name, end]) => (end ? [`${name} ${end}`] : []))).toEqual([
      'Radar Working',
      'Forge Working',
      'Two Working',
    ]);
  });

  it('marks one row: the screen that is open, or the list that a task came from', () => {
    const agents = { agents: [{ id: 2, name: 'Two', running: false }] };
    const marked = (place: Place) =>
      [
        ...drawn(state({ agents }), place).matchAll(
          /aria-current="page">(?:(?!<\/a>).)*?<span class="name">([^<]*)</g,
        ),
      ].map(([, name]) => name);

    expect(marked({ on: 'overview' })).toEqual(['Overview']);
    // A chat in the card of the overview is still the overview.
    expect(marked({ on: 'overview', chat: 4 })).toEqual(['Overview']);
    expect(marked({ on: 'chats' })).toEqual(['Chats']);
    expect(marked({ on: 'chat', id: 4 })).toEqual(['Chats']);
    expect(marked({ on: 'tasks', tab: 'closed' })).toEqual(['Tasks']);
    expect(marked({ on: 'task', id: 9 })).toEqual(['Tasks']);
    expect(marked({ on: 'new-task' })).toEqual(['Tasks']);
    expect(marked({ on: 'drafts', tab: 'sent', id: 3 })).toEqual(['Drafts']);
    expect(marked({ on: 'agent', who: 'beacon' })).toEqual(['Beacon']);
    expect(marked({ on: 'agent', who: 2 })).toEqual(['Two']);
    expect(marked({ on: 'new-agent' })).toEqual(['Add agent']);
    expect(marked({ on: 'settings' })).toEqual(['Settings']);
  });

  it('dims and marks locked screens until the initial project scan finishes', () => {
    const agents = { agents: [{ id: 2, name: 'Two', running: false }] };
    const lockedNames = (html: string) =>
      [
        ...html.matchAll(
          /<a href="[^"]*" class="locked" aria-disabled="true" title="Available once the initial project scan finishes"[^>]*>(?:(?!<\/a>).)*?<span class="name">([^<]*)<\/span>/g,
        ),
      ].map(([, name]) => name);

    const unreadHtml = drawn(state({ profile: { found: null }, agents }));
    // Overview and Settings remain unlocked during the initial scan.
    expect(lockedNames(unreadHtml)).toEqual([
      'Tasks',
      'Changes',
      'Pull requests',
      'Drafts',
      'Mailbox',
      'Activity',
      'Chats',
      'Helm',
      'Radar',
      'Forge',
      'Beacon',
      'Signal',
      'Two',
      'Add agent',
    ]);

    const readyHtml = drawn(state({ profile: { found: { summary: 'A product' } }, agents }));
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
