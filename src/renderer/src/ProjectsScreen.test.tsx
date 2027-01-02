// The list of the projects and the form for a new one: drawn as text without a window, and what
// they ask the app for.
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Added, Project } from '../../shared/project';
import { Automation, AutomationSettings } from './Automation';
import { permissions } from '../../shared/autonomy';
import { LEAD } from './adding';
import { type Desk, LOOK } from './desk';
import { unturned } from './forging';
import { screen as sample } from './agentsFixture';
import * as page from './pressFixture';
import { enter, Listed, ProjectsScreen, watch, type Seen } from './ProjectsScreen';
import { ToolsScreen } from './ToolsScreen';
import { forget } from './typed';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(page.reset);

const code: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/o/thing',
  site: null,
};
const site: Project = {
  name: 'example.com',
  folder: '~/.gritship/projects/example.com',
  repo: null,
  site: 'https://example.com/',
};
const ai = { claude: { ready: true } } as AiState;

/** What the app knows of a project in which nobody works and nothing waits. */
const calm = {
  board: { tasks: [{ id: 1, priority: 'p1' }], running: false },
  helm: { waits: [], busy: false },
  forge: { task: null, step: null },
  beacon: { running: false },
  signal: { running: false },
  agents: { agents: [{ id: 2, name: 'Issue reader', running: false }] },
};
const seen = (facts: object) => ({ facts, fault: null }) as unknown as Seen;

describe('ProjectsScreen', () => {
  const drawn = (more: Partial<ComponentProps<typeof ProjectsScreen>> = {}) =>
    renderToStaticMarkup(
      <ProjectsScreen
        ai={ai}
        projects={[code, site]}
        said={null}
        load={async () => {}}
        {...more}
      />,
    ).replaceAll('&#x27;', "'");

  it('opens saved projects and links to setup when AI tools are unavailable', () => {
    const html = drawn({ ai: { ...ai, models: null } });
    expect(html).toContain('#/p/thing');
    expect(html).toContain('#/tools');
    expect(html).not.toContain('id="add-project"');
  });
  it('has a field for a link, and a button that waits for one', () => {
    const html = drawn();

    expect(html).toContain('<label for="link">Link to the repo or the website</label>');
    expect(html).toMatch(/<input[^>]*id="link"[^>]*placeholder="github.com\/you\/your-repo"/);
    expect(html).toContain('>Pick folder…</button>');
    expect(html).toContain('id="add-live-url"');
    expect(html).toMatch(/id="add-live-url"[^>]*aria-describedby="deploy-hint"/);
    expect(html).toContain('Used for monitoring. Adding a URL never turns on automatic releases.');
    expect(html).toMatch(
      /<button type="submit" class="button primary" aria-describedby="project-starts" disabled="">Add project<\/button>/,
    );
    expect(html.indexOf('id="add-live-url"')).toBeLessThan(html.indexOf('type="submit"'));
    expect(html).toContain(LEAD);
  });

  it('waits for the project list before focusing the form only for a first project', () => {
    const pending = drawn({ projects: null });
    expect(pending).toContain('Loading projects…');
    expect(pending).not.toContain('<form');
    expect(drawn({ projects: [] })).toMatch(/<input[^>]*id="link"[^>]*autofocus/i);
    expect(drawn()).not.toMatch(/autofocus/i);
  });

  it('says in the open what a link is for while there is no project, and shows no list', () => {
    const html = drawn({ projects: [] });

    expect(html).toContain(`<p class="about">${LEAD}</p>`);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('Your projects');
    expect(html).not.toContain('class="stats"');
    // With a project the user knows it, so it is closed.
    expect(drawn()).toMatch(/<details class="shut">.*Your own working folder is not touched/);
  });

  it('lists each project as a link to its overview, above the Add a project form', () => {
    const html = drawn();

    expect(html).toContain('>All projects</h1>');
    expect(html).toContain('class="stats"');
    expect(html.indexOf('class="stats"')).toBeLessThan(html.indexOf('Your projects'));
    expect([...html.matchAll(/<a class="line" href="([^"]*)"/g)].map(([, to]) => to)).toEqual([
      '#/p/thing',
      '#/p/example.com',
    ]);
    expect(html.indexOf('Your projects')).toBeLessThan(html.indexOf('Add a project'));
    expect(html).toContain('aria-label="Jump to the Add project form">Add project</button>');
    expect(html).toContain('github.com/o/thing');
    expect(html).toContain('A website without a repo');
  });

  it('opens the form immediately for a first project and on request for later projects', async () => {
    expect(drawn({ projects: [] })).not.toContain('id="add-project" hidden=""');
    page.reset();
    const screen = <ProjectsScreen ai={ai} projects={[code]} said={null} load={async () => {}} />;
    expect(page.drawn(screen)).toContain('id="add-project" hidden=""');
    await page.does(
      page.part('button', (p) => p['aria-controls'] === 'add-project'),
      'onClick',
    );
    const open = page.drawn(screen);
    expect(open).toContain('aria-expanded="true"');
    expect(open).not.toContain('id="add-project" hidden=""');
    expect(open).toMatch(/id="project-starts".*auto-deploy to the main branch.*type="submit"/);
    await page.does(
      page.part('input', (p) => p['id'] === 'link'),
      'onChange',
      'github.com/o/second',
    );
    expect(page.drawn(screen)).toContain('value="github.com/o/second"');
    await page.press('Cancel');
    const closed = page.drawn(screen);
    expect(closed).toContain('id="add-project" hidden=""');
    expect(closed).not.toContain('value="github.com/o/second"');
  });

  it('shows all the projects before the form even with more than eight', () => {
    const projects = Array.from({ length: 12 }, (_, n) => ({ ...code, name: `repo-${n}` }));
    const html = drawn({ projects });

    expect(html.match(/<a class="line" href=/g)).toHaveLength(projects.length);
    expect(html).toMatch(/href="#\/p\/repo-11".*<form/);
  });

  // The work begins without another press, so the user has to read of it before this one.
  it('says beside the form what starts by itself, for the first project and for each later one', () => {
    for (const html of [drawn({ projects: [] }), drawn()]) {
      const open = html.replace(/<details.*?<\/details>/g, '');
      expect(open).toContain('Find one bug');
      expect(open).toContain('Ongoing maintenance is optional');
      expect(open).toContain('Autopilot starts after the first scan and uses your AI plan.');
      expect(open).toContain('For repositories, Radar reads GitHub alerts and failed runs.');
      expect(open).toContain('measures page speed');
      expect(open).toContain('push changes and open pull requests');
      expect(open).toContain('auto-deploy to the main branch');
      expect(open).toContain('checks and AI review');
      expect(open).toContain('Outreach stays off until you start it in Signal.');
      expect(open.indexOf('auto-deploy to the main branch')).toBeLessThan(open.indexOf('<form'));
      expect(open).not.toContain('asks you once');
    }
  });

  it('warns that a website cannot be read while Claude Code is not ready', () => {
    const warning = 'GritShip can read a website only when Claude Code is connected.';

    expect(drawn()).not.toContain(warning);
    expect(drawn({ ai: { claude: { ready: false } } as AiState })).toContain(warning);
  });

  it('says why the list is not there, and shows no empty list instead', () => {
    const html = drawn({ projects: null, said: 'It broke.' });

    expect(html).toContain('<p class="note problem">It broke.</p>');
    expect(html).not.toContain('Your projects');
  });
});

describe('Listed', () => {
  /** The words of each row: the name, the line under it, and what is in the columns. */
  const rows = (known: [string, Seen][]) => {
    const html = renderToStaticMarkup(
      <Listed projects={[code, site]} ai={ai} seen={new Map(known)} />,
    );
    return {
      html,
      words: [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = '']) =>
        row
          .replace(/<span class="go".*?<\/span>/, '')
          .split(/<[^>]*>/)
          .filter(Boolean),
      ),
    };
  };

  it('counts Sentinel while it works between Helm rounds', () => {
    const helm = { ...calm.helm, sentinel: { busy: 'Rechecking #12' } };
    const { html, words } = rows([
      ['thing', seen({ ...calm, helm })],
      ['example.com', seen(calm)],
    ]);
    expect(words[0]?.at(-1)).toBe('Sentinel');
    expect(words[1]?.at(-1)).toBe('Idle');
    expect(html).toContain('<dt>Agents working</dt><dd class="number">1</dd>');
  });

  it('totals the rows across the listed projects, excluding unsent drafts, including approvals and custom agents', () => {
    const busy = {
      ...calm,
      board: { running: true, tasks: [{ id: 1, closed: { as: 'done' } }, { id: 2 }] },
      helm: { waits: [], busy: true, asks: true },
      signal: { running: false, drafts: [{ id: 1 }, { id: 2, closed: { as: 'sent' } }] },
      agents: { agents: [{ id: 2, name: 'Issue reader', running: true }] },
    };
    const { html } = rows([
      ['thing', seen(busy)],
      ['example.com', seen(calm)],
      ['removed', seen(busy)],
    ]);
    expect(html).toContain('<dt>Projects</dt><dd class="number">2</dd>');
    expect(html).toContain('<dt>Waiting for you</dt><dd class="number">1</dd>');
    expect(html).toContain('<dt>Open tasks</dt><dd class="number">2</dd>');
    expect(html).toContain('<dt>Agents working</dt><dd class="number">3</dd>');
  });

  it('keeps available rows visible without presenting partial counts as totals', () => {
    for (const fault of [null, 'No answer']) {
      const { html, words } = rows([
        ['thing', seen(calm)],
        ['example.com', { facts: null, fault }],
      ]);
      expect(html).toContain('<dt>Projects</dt><dd class="number">2</dd>');
      expect(html.match(/<dd class="number">—<\/dd>/g)).toHaveLength(3);
      expect(words[0]).toEqual(['thing', 'github.com/o/thing', '0', '1', 'Idle']);
      expect(words[1]?.at(-1)).toBe(fault ? 'Unavailable' : 'Loading…');
    }
  });

  it('counts the open tasks, and has a badge only when some of them wait for the user', () => {
    const waits = {
      ...calm,
      board: {
        running: false,
        tasks: [
          { id: 1, priority: 'p1' },
          { id: 2, priority: 'p2', forged: { ok: false, why: 'blocked' } },
          { id: 3, priority: 'p2', closed: { as: 'done', at: '2026-12-20T10:00:00.000Z' } },
        ],
      },
    };
    const { html, words } = rows([
      ['thing', seen(waits)],
      ['example.com', seen(calm)],
    ]);

    expect(words).toEqual([
      ['thing', 'github.com/o/thing', '1', '2', 'Idle'],
      ['example.com', 'A website without a repo', '0', '1', 'Idle'],
    ]);
    expect(html.match(/class="badge blue"/g)).toHaveLength(1);

    const withDrafts = {
      ...calm,
      signal: { running: false, drafts: [{ id: 1, name: 'A', site: 'a.example' }] },
      helm: { waits: [], busy: false, asks: true },
    };
    expect(rows([['thing', seen(withDrafts)]]).words[0]).toEqual([
      'thing',
      'github.com/o/thing',
      '1',
      '1',
      'Idle',
    ]);
  });

  it('names each active agent under one heading, including custom agents', () => {
    const { html, words } = rows([
      [
        'thing',
        seen({ ...calm, helm: { waits: [], busy: true }, forge: { task: 1, step: 'code' } }),
      ],
      [
        'example.com',
        seen({ ...calm, agents: { agents: [{ id: 2, name: 'Issue reader', running: true }] } }),
      ],
    ]);

    expect(html).toContain('<span>Agents working</span>');
    expect(words[0]).toEqual(['thing', 'github.com/o/thing', '0', '1', 'Helm', 'Forge']);
    expect(words[1]).toEqual(['example.com', 'A website without a repo', '0', '1', 'Issue reader']);
  });

  it('names each agent of the user that works, when more than one does', () => {
    const agents = [1, 2, 3].map((id) => ({ id, name: `Agent ${id}`, running: id > 1 }));
    const { words } = rows([['thing', seen({ ...calm, agents: { agents } })]]);
    expect(words[0]).toEqual(['thing', 'github.com/o/thing', '0', '1', 'Agent 2', 'Agent 3']);
  });

  it('shows no number of a project before the app gave one, and says why when it cannot', () => {
    const { html, words } = rows([['thing', { facts: null, fault: 'It broke.' }]]);

    expect(words).toEqual([
      ['thing', 'github.com/o/thing', 'Unavailable'],
      ['example.com', 'A website without a repo', 'Loading…'],
    ]);
    expect(html).toContain(
      '<p class="note problem">GritShip could not look at the project &quot;thing&quot;: It broke.</p>',
    );
    // What was seen before says more than that one look failed.
    const later = { ...seen(calm), fault: 'It broke.' };
    expect(rows([['thing', later]]).html).not.toContain('It broke.');
    expect(
      rows([
        ['thing', later],
        ['example.com', seen(calm)],
      ]).html,
    ).toContain('<dt>Agents working</dt><dd class="number">0</dd>');
  });
});

it.each(['full', 'custom'] as const)(
  'lets the owner save Standard autopilot in Settings after choosing %s',
  async (mode) => {
    const autonomy = vi.fn();
    const desk = { project: code, acts: { autonomy } } as unknown as Desk;
    const screen = (
      <AutomationSettings
        desk={desk}
        current={mode === 'full' ? { mode } : { mode, automatic: ['bugs'] }}
        mail={[]}
        locked={false}
      />
    );
    expect(page.drawn(screen)).toContain('Standard autopilot');
    await page.does(
      page.part('select', (p) => p.id === 'automation'),
      'onChange',
      'standard',
    );
    expect(page.drawn(screen)).not.toContain('Send new outreach from');
    expect(autonomy).not.toHaveBeenCalled();
    await page.press('Save automation');
    expect(autonomy).toHaveBeenCalledWith('standard');
  },
);

it('saves a new sender of an older choice without a release route, and nothing else of it', async () => {
  const autonomy = vi.fn();
  const sender = {
    service: 'gmail' as const,
    address: 'me@example.org',
    added: '2026-12-01T00:00:00.000Z',
  };
  const desk = { project: code, acts: { autonomy } } as unknown as Desk;
  const screen = (
    <AutomationSettings
      desk={desk}
      current={{ mode: 'custom', automatic: ['outreach', 'releases'] }}
      mail={[{ ...sender, name: '' }]}
      locked={false}
    />
  );
  const save = () => page.part('button', (p) => p.children === 'Save automation');
  expect(page.drawn(screen)).toContain('Previous release settings');
  expect(save().disabled).toBe(true);
  await page.does(
    page.part('select', (p) => p.id === 'outreach-account'),
    'onChange',
    'gmail',
  );
  page.drawn(screen);
  expect(save().disabled).toBe(false);
  await page.press('Save automation');
  expect(autonomy).toHaveBeenCalledExactlyOnceWith({
    ...{ mode: 'custom', automatic: ['outreach', 'releases'], sender },
  });
  await page.does(
    page.part('input', (p) => p.name === 'bugs'),
    'onChange',
  );
  expect(page.drawn(screen)).toContain('Previous release settings');
  expect(save().disabled).toBe(true);
});

describe('the live website URL of a new project', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('keeps the first project and checkout goal through tool setup without starting a scan', async () => {
    const given = vi.fn();
    const location = { hash: '#/projects' };
    vi.stubGlobal('window', { location, gritship: { projects: { add: given } } });
    const before = (
      <ProjectsScreen
        ai={{ ...ai, models: null }}
        projects={[]}
        said={null}
        load={async () => {}}
      />
    );
    expect(page.drawn(before)).toContain('Choose your project');
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o/thing',
    );
    page.drawn(before);
    await page.press('Checkout');
    page.drawn(before);
    await page.does(page.part('form'), 'onSubmit');
    expect(location.hash).toBe('#/tools');
    page.reset();
    const tools = page.drawn(
      <ToolsScreen ai={sample().ai} hasProjects={false} asking={null} said={null} ask={() => {}} />,
    );
    expect(tools).toContain('Review project');
    page.reset();
    const after = page.drawn(
      <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />,
    );
    expect(after).toContain('aria-current="step">3. First scan');
    expect(after).toContain('value="github.com/o/thing"');
    expect(after).toContain('value="A buyer can complete checkout"');
    expect(given).not.toHaveBeenCalled();
    forget('');
  });

  it('asks for one link first, then offers editable examples without starting work', async () => {
    const given = vi.fn();
    vi.stubGlobal('window', { gritship: { projects: { add: given } } });
    const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
    const first = page.drawn(screen);
    expect(first).toContain('aria-current="step">2. Add project');
    expect(first).not.toContain('id="add-live-url"');
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o/thing',
    );
    expect(page.drawn(screen)).toContain('id="add-live-url"');
    await page.press('Checkout');
    page.drawn(screen);
    expect(page.part('input', (p) => p.id === 'goal').value).toBe('A buyer can complete checkout');
    expect(page.part('button', (p) => p.type === 'submit').disabled).toBe(false);
    expect(given).not.toHaveBeenCalled();
    await page.does(
      page.part('input', (p) => p.id === 'goal'),
      'onChange',
      'Pay with a gift card',
    );
    page.drawn(screen);
    await page.does(page.part('form'), 'onSubmit');
    expect(given).toHaveBeenCalledWith('github.com/o/thing', undefined, {
      mode: 'once',
      goal: 'Pay with a gift card',
    });
  });

  it('explains an incomplete GitHub link at the field and clears the error on correction', async () => {
    const given = vi.fn();
    vi.stubGlobal('window', { gritship: { projects: { add: given } } });
    const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
    page.drawn(screen);
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o',
    );
    page.drawn(screen);
    await page.does(page.part('form'), 'onSubmit');
    const error = page.drawn(screen);
    expect(given).not.toHaveBeenCalled();
    expect(error).toContain('Add the name of the repo');
    const link = page.part('input', (p) => p.id === 'link');
    expect(link['aria-invalid']).toBe(true);
    expect(link['aria-describedby']).toBe('link-error');
    await page.does(link, 'onChange', 'github.com/o/thing');
    expect(page.drawn(screen)).not.toContain('link-error');
  });

  it('points to AI tools before a website-only project is added without Claude Code', async () => {
    const other = { ...ai, claude: { ...ai.claude, ready: false } };
    const screen = <ProjectsScreen ai={other} projects={[]} said={null} load={async () => {}} />;
    page.drawn(screen);
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'example.com',
    );
    expect(page.drawn(screen)).toContain('href="#/tools">Connect Claude Code</a>');
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o/thing',
    );
    expect(page.drawn(screen)).not.toContain('Connect Claude Code');
  });

  it('keeps the website address through Claude setup and forgets it on cancel', async () => {
    const other = {
      ...ai,
      claude: { ...ai.claude, version: null, ready: false },
      agy: { ready: true, version: '1' },
    } as AiState;
    const screen = (
      <ProjectsScreen ai={other} projects={[code]} said={null} load={async () => {}} />
    );
    try {
      page.drawn(screen);
      await page.does(
        page.part('input', (p) => p.id === 'link'),
        'onChange',
        'example.com',
      );
      page.drawn(screen);
      await page.does(
        page.part('a', (p) => p.children === 'Connect Claude Code'),
        'onClick',
      );
      page.reset();
      const setup = page.drawn(<ToolsScreen ai={other} asking={null} said={null} ask={() => {}} />);
      expect(setup).toContain('Install Claude Code');
      expect(setup).toContain('href="#/projects">Return to project setup');
      page.reset();
      const back = page.drawn(screen);
      expect(back).not.toContain('id="add-project" hidden');
      expect(page.part('input', (p) => p.id === 'link').value).toBe('example.com');
      await page.press('Cancel');
      page.reset();
      expect(page.drawn(screen)).toContain('id="add-project" hidden');
      expect(page.part('input', (p) => p.id === 'link').value).toBe('');
    } finally {
      forget('');
    }
  });

  it.each(['once', 'standard'])(
    'submits the chosen website check with %s permissions',
    async (mode) => {
      const given = vi.fn(async () => ({ ok: true, project: site }));
      vi.stubGlobal('window', { gritship: { projects: { add: given } } });
      const view = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
      page.drawn(view);
      await page.does(
        page.part('input', (p) => p.id === 'link'),
        'onChange',
        'example.com',
      );
      const html = page.drawn(view);
      expect(html).toContain('No recurring work or outreach');
      const options = page.part('select', (p) => p.id === 'website-automation');
      expect(options.value).toBe('once');
      if (mode === 'standard') {
        await page.does(options, 'onChange', 'standard');
        expect(page.drawn(view)).toContain('Enable website automation');
      }
      await page.does(page.part('form'), 'onSubmit');
      expect(given.mock.calls).toEqual([
        mode === 'once' ? ['example.com', undefined, 'website-once'] : ['example.com'],
      ]);
    },
  );

  it('defaults a repository to a focused local investigation, and keeps repository work out of a website scan', async () => {
    const given = vi.fn(async () => ({ ok: true, project: code }));
    vi.stubGlobal('window', { gritship: { projects: { add: given } } });
    const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
    page.drawn(screen);
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o/thing',
    );
    const html = page.drawn(screen);
    expect(html).toContain('Find one bug');
    expect(html).toContain('6 AI tool starts');
    expect(html).not.toContain('id="automation"');
    await page.does(
      page.part('input', (p) => p.id === 'goal'),
      'onChange',
      '  Complete checkout  ',
    );
    page.drawn(screen);
    await page.does(page.part('form'), 'onSubmit');
    expect(given.mock.calls).toEqual([
      ['github.com/o/thing', undefined, { mode: 'once', goal: 'Complete checkout' }],
    ]);
    page.drawn(screen);
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'product.example',
    );
    const site = page.drawn(screen);
    expect(site).not.toContain('id="automation"');
    expect(site).not.toContain('id="project-mode"');
    expect(site).not.toContain('id="delivery"');
    expect(site).toContain('Social and outreach automation');
    expect(site).not.toContain('id="add-live-url"');
    expect(site).not.toContain('id="goal"');
    expect(site).toContain('Website scan');
  });

  it('keeps the merge decision with the owner until a separate release route is selected', async () => {
    vi.stubGlobal('window', { gritship: { mail: { known: async () => [] } } });
    const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
    expect(page.drawn(screen)).toContain('Find one bug');
    expect(page.drawn(screen)).not.toContain('id="automation"');
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o/thing',
    );
    page.drawn(screen);
    await page.does(
      page.part('select', (p) => p.id === 'project-mode'),
      'onChange',
      'ongoing',
    );
    expect(page.drawn(screen)).toContain('You review and merge pull requests.');
    await page.does(
      page.part('select', (p) => p.id === 'automation'),
      'onChange',
      'full',
    );
    expect(page.drawn(screen)).toContain('You review and merge pull requests.');
    await page.does(
      page.part('select', (p) => p.id === 'delivery'),
      'onChange',
      'merge',
    );
    expect(page.drawn(screen)).toContain('No direct pushes');
    await page.does(
      page.part('select', (p) => p.id === 'delivery'),
      'onChange',
      'direct',
    );
    expect(page.drawn(screen)).toContain('without a pull request');
  });

  it.each(['standard', 'full', 'custom'])(
    'shows only website automation in %s mode until a GitHub link is entered',
    async (mode) => {
      const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
      page.drawn(screen);
      await page.does(
        page.part('input', (p) => p.id === 'link'),
        'onChange',
        'https://www.example.com/shop',
      );
      page.drawn(screen);
      await page.does(
        page.part('select', (p) => p.id === 'website-automation'),
        'onChange',
        mode,
      );
      const website = page.drawn(screen);
      expect(website).toContain('Website scan');
      expect(website).toContain('cannot change code or release it.');
      expect(website).not.toContain('id="delivery"');
      expect(website).not.toContain('Eligible changes');
      expect(website).not.toMatch(/add-live-url|deploy-hint|auto-deploy|main branch|pull requests/);
      expect(website).not.toContain('automatic retries');
      const areas = permissions.filter((key) => website.includes('name="' + key + '"'));
      expect(areas).toEqual(mode === 'custom' ? ['social', 'outreach'] : []);
      if (mode === 'full') {
        expect(website).toContain('Social posts are saved in Drafts');
        expect(website).toContain('Send new outreach from');
      } else {
        expect(website).not.toContain('Send new outreach from');
      }

      await page.does(
        page.part('input', (p) => p.id === 'link'),
        'onChange',
        'github.com/o/thing',
      );
      const once = page.drawn(screen);
      expect(once).toContain('Find one bug');
      expect(once).toContain('id="add-live-url"');
      expect(once).not.toContain('id="automation"');
      await page.does(
        page.part('select', (p) => p.id === 'project-mode'),
        'onChange',
        'ongoing',
      );
      const repo = page.drawn(screen);
      expect(page.part('select', (p) => p.id === 'automation').value).toBe(mode);
      expect(repo).toContain('id="add-live-url"');
      if (mode === 'standard') {
        expect(repo).toContain('never enable auto-deploy to the main branch');
      } else if (mode === 'full') {
        expect(repo).toContain('automatic retries');
        expect(repo).toContain('You review and merge pull requests.');
        expect(page.part('select', (p) => p.id === 'delivery').value).toBe('review');
        await page.does(
          page.part('select', (p) => p.id === 'delivery'),
          'onChange',
          'direct',
        );
        expect(page.drawn(screen)).toContain('Eligible changes can reach main');
      } else {
        for (const key of permissions) expect(repo).toContain('name="' + key + '"');
        expect(repo).toContain('GritShip leaves pull requests for you to merge.');
      }
    },
  );

  it('drops the live URL and repository permissions when switching to a website', async () => {
    const given = vi.fn(async () => ({ ok: true, project: site }));
    vi.stubGlobal('window', { gritship: { projects: { add: given } } });
    const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
    for (const [id, text] of [
      ['link', 'git@github.com:o/thing.git'],
      ['add-live-url', 'product.example'],
    ]) {
      page.drawn(screen);
      await page.does(
        page.part('input', (p) => p.id === id),
        'onChange',
        text,
      );
    }
    page.drawn(screen);
    await page.does(
      page.part('select', (p) => p.id === 'project-mode'),
      'onChange',
      'ongoing',
    );
    page.drawn(screen);
    await page.does(
      page.part('select', (p) => p.id === 'automation'),
      'onChange',
      'custom',
    );
    for (const key of ['bugs', 'releases', 'social', 'outreach']) {
      page.drawn(screen);
      await page.does(
        page.part('input', (p) => p.name === key),
        'onChange',
      );
    }
    expect(page.drawn(screen)).toContain('Only Sentinel can merge eligible pull requests');
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'example.com',
    );
    const website = page.drawn(screen);
    expect(website).toContain('Social posts stay in Drafts');
    expect(website).toContain('Send new outreach from');
    expect(website).not.toContain('main branch');
    expect(website).not.toContain('id="delivery"');
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o/thing',
    );
    page.drawn(screen);
    expect(page.part('input', (p) => p.id === 'add-live-url').value).toBe('');
    await page.does(
      page.part('select', (p) => p.id === 'project-mode'),
      'onChange',
      'ongoing',
    );
    expect(page.drawn(screen)).toContain('GritShip leaves pull requests for you to merge.');
    for (const key of ['bugs', 'releases']) {
      expect(page.part('input', (p) => p.name === key).checked).toBe(false);
    }
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'example.com',
    );
    page.drawn(screen);
    await page.does(page.part('form'), 'onSubmit');
    expect(given.mock.calls).toEqual([
      ['example.com', undefined, { mode: 'custom', automatic: ['social', 'outreach'] }],
    ]);
  });

  it('keeps the live URL and repository choices while typing a GitHub link', async () => {
    const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
    page.drawn(screen);
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'github.com/o/thing',
    );
    page.drawn(screen);
    await page.does(
      page.part('select', (p) => p.id === 'project-mode'),
      'onChange',
      'ongoing',
    );
    page.drawn(screen);
    await page.does(
      page.part('input', (p) => p.id === 'add-live-url'),
      'onChange',
      'product.example',
    );
    page.drawn(screen);
    await page.does(
      page.part('select', (p) => p.id === 'automation'),
      'onChange',
      'custom',
    );
    for (const key of ['bugs', 'releases']) {
      page.drawn(screen);
      await page.does(
        page.part('input', (p) => p.name === key),
        'onChange',
      );
    }
    for (const link of ['github.c', 'github.co', 'github.com/you/repo']) {
      page.drawn(screen);
      await page.does(
        page.part('input', (p) => p.id === 'link'),
        'onChange',
        link,
      );
    }
    page.drawn(screen);
    expect({
      liveUrl: page.part('input', (p) => p.id === 'add-live-url').value,
      bugs: page.part('input', (p) => p.name === 'bugs').checked,
      releases: page.part('input', (p) => p.name === 'releases').checked,
    }).toEqual({ liveUrl: 'product.example', bugs: true, releases: true });
  });

  it.each(['custom', 'full'])(
    'submits the selected %s automation policy before the first run',
    async (mode) => {
      const given = vi.fn(async () => ({ ok: true, project: code }));
      vi.stubGlobal('window', { gritship: { projects: { add: given } } });
      const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
      page.drawn(screen);
      await page.does(
        page.part('input', (p) => p.id === 'link'),
        'onChange',
        'github.com/o/thing',
      );
      page.drawn(screen);
      await page.does(
        page.part('select', (p) => p.id === 'project-mode'),
        'onChange',
        'ongoing',
      );
      page.drawn(screen);
      await page.does(
        page.part('select', (p) => p.id === 'automation'),
        'onChange',
        mode,
      );
      const html = page.drawn(screen);
      if (mode === 'custom') {
        for (const key of permissions) expect(html).toContain('name="' + key + '"');
        await page.does(
          page.part('input', (p) => p.name === 'security'),
          'onChange',
        );
        expect(page.drawn(screen)).toContain('You control releases.');
      } else {
        expect(html).toContain('automatic retries');
        expect(html).toContain('Drafts only until you select an account');
        expect(html).toContain('You review and merge pull requests.');
      }
      await page.does(page.part('form'), 'onSubmit');
      expect(given.mock.calls).toEqual([
        [
          'github.com/o/thing',
          undefined,
          mode === 'full' ? { mode, delivery: 'review' } : { mode, automatic: ['security'] },
        ],
      ]);
    },
  );

  it('selects only a connected account and leaves its name and signature out of the policy', async () => {
    const change = vi.fn();
    const sender = {
      service: 'gmail' as const,
      address: 'team@example.org',
      added: '2026-01-01T00:00:00.000Z',
    };
    page.drawn(
      <Automation
        locked={false}
        choice={{ mode: 'full' }}
        change={change}
        mail={[{ ...sender, name: 'Team', signature: 'Thanks' }]}
      />,
    );
    await page.does(
      page.part('select', (p) => p.id === 'outreach-account'),
      'onChange',
      'gmail',
    );
    expect(change).toHaveBeenCalledWith({ mode: 'full', sender });
  });

  const fill = async (result: () => Promise<Added>, liveUrl: string) => {
    const given = vi.fn(result);
    vi.stubGlobal('window', { gritship: { projects: { add: given } } });
    const screen = <ProjectsScreen ai={ai} projects={[]} said={null} load={async () => {}} />;
    for (const [id, text] of [
      ['link', 'github.com/o/thing'],
      ['add-live-url', liveUrl],
    ]) {
      page.drawn(screen);
      await page.does(
        page.part('input', (one) => one['id'] === id),
        'onChange',
        text,
      );
    }
    page.drawn(screen);
    await page.does(
      page.part('select', (p) => p.id === 'project-mode'),
      'onChange',
      'ongoing',
    );
    return { screen, given };
  };

  it.each([
    ['https://product.example/shop?x=2', 'https://product.example/shop'],
    ['product.example/shop#details', 'https://product.example/shop'],
    ['https://Product.example:8443/cart?x=1#details', 'https://product.example:8443/cart'],
  ])(
    'requires fresh confirmation and submits the displayed address after editing the URL to %s',
    async (edited, expected) => {
      const { screen, given } = await fill(
        async () => ({ ok: true, project: code }),
        'https://product.example/shop?x=1',
      );
      const confirm = () => page.part('input', (p) => p.type === 'checkbox');
      const submit = () => page.part('button', (p) => p.type === 'submit');
      const html = page.drawn(screen);
      expect(html).toContain('only the origin and path');
      expect(html).toContain('<strong>https://product.example/shop</strong>');
      expect(submit().disabled).toBe(true);
      await page.does(page.part('form'), 'onSubmit');
      expect(given).not.toHaveBeenCalled();

      await page.does(confirm(), 'onChange');
      page.drawn(screen);
      expect(submit().disabled).toBe(false);
      await page.does(
        page.part('input', (p) => p.id === 'add-live-url'),
        'onChange',
        edited,
      );
      expect(page.drawn(screen)).toContain(`<strong>${expected}</strong>`);
      expect(confirm().checked).toBe(false);
      expect(submit().disabled).toBe(true);
      await page.does(page.part('form'), 'onSubmit');
      expect(given).not.toHaveBeenCalled();

      await page.does(confirm(), 'onChange');
      page.drawn(screen);
      await page.does(page.part('form'), 'onSubmit');
      expect(given.mock.calls).toEqual([['github.com/o/thing', expected, 'maintenance']]);
    },
  );

  it.each(['https://product.example/shop', ''])(
    'adds a repo without confirmation for live URL "%s"',
    async (url) => {
      const { screen, given } = await fill(async () => ({ ok: true, project: code }), url);
      expect(page.drawn(screen)).not.toContain('id="verify-page"');
      expect(page.part('button', (p) => p.type === 'submit').disabled).toBe(false);
      await page.does(page.part('form'), 'onSubmit');
      expect(given.mock.calls).toEqual([['github.com/o/thing', url || undefined, 'maintenance']]);
    },
  );

  it('does not require confirmation for a hidden live URL after switching to a website', async () => {
    const { screen, given } = await fill(
      async () => ({ ok: true, project: site }),
      'https://product.example/shop?x=1',
    );
    page.drawn(screen);
    await page.does(
      page.part('input', (p) => p.id === 'link'),
      'onChange',
      'example.com',
    );
    expect(page.drawn(screen)).not.toContain('id="verify-page"');
    expect(page.part('button', (p) => p.type === 'submit').disabled).toBe(false);
    expect(page.part('select', (p) => p.id === 'website-automation').value).toBe('once');
    await page.does(page.part('form'), 'onSubmit');
    expect(given.mock.calls).toEqual([['example.com', undefined, 'website-once']]);
  });

  const add = async (result: () => Promise<Added>) => {
    const { screen, given } = await fill(result, '  product.example  ');
    page.drawn(screen);
    await page.does(page.part('form'), 'onSubmit');
    expect(given.mock.calls).toEqual([['github.com/o/thing', 'product.example', 'maintenance']]);
    return page.drawn(screen);
  };

  it('is said to be missing when the app did not save it, beside the project that was added', async () => {
    const refused = await add(async () => ({ ok: true, project: code, liveIssue: 'link' }));
    expect(refused).toContain(
      `The project "thing" was added, but its live website URL was not saved. ${unturned('link')} You can type it in the Settings of the project.`,
    );
    page.reset();
    const down = await add(async () => ({ ok: true, project: code, liveIssue: 'down' }));
    expect(down).toContain('Auto-deploy is off');
    expect(down).toContain('saved');
    expect(down).not.toContain('was not saved');
    const reloaded = page.drawn(
      <ProjectsScreen ai={ai} projects={[code]} said={null} load={async () => {}} />,
    );
    expect(reloaded).toContain('aria-controls="add-project" aria-expanded="true"');
    expect(reloaded).not.toContain('id="add-project" hidden=""');
    expect(reloaded).toContain('Auto-deploy is off');
    page.reset();
    expect(await add(() => Promise.reject(new Error('No answer.')))).toContain(
      'That did not work: "No answer.". Try again.',
    );
    page.reset();
    const added = await add(async () => ({ ok: true, project: code }));
    expect(added).not.toContain('was not saved');
    expect(added).not.toContain('Auto-deploy is off');
  });
});

describe('enter', () => {
  const asked = (answer: () => Promise<Added>) => {
    const did: string[] = [];
    const run = enter(
      ' github.com/o/thing',
      async (link) => {
        did.push(`add ${link}`);
        return answer();
      },
      async () => void did.push('load'),
      (name) => void did.push(`open ${name}`),
    );
    return run.then((trouble) => ({ did, trouble }));
  };

  it('has the list read again before it opens the new project, so that the project is in it', async () => {
    expect(await asked(async () => ({ ok: true, project: code }))).toEqual({
      did: ['add  github.com/o/thing', 'load', 'open thing'],
      trouble: null,
    });
  });

  it('opens nothing when the link did not become a project, and says why', async () => {
    const { did, trouble } = await asked(async () => ({ ok: false, why: 'access', detail: null }));

    expect(did).toHaveLength(1);
    expect(trouble?.command).toBe('gh auth login');
  });

  it('passes on what the app threw', async () => {
    const { did, trouble } = await asked(() => Promise.reject(new Error('It broke.')));

    expect(did).toHaveLength(1);
    expect(trouble?.text).toBe('That did not work: "It broke.". Try again.');
  });
});

describe('watch', () => {
  afterEach(() => vi.useRealTimers());

  /** A stand-in for the app: each part answers for a project, and nothing else can be asked. */
  const standIn = (known: (name: string, part: string) => Promise<unknown>) => {
    const parts = ['board', 'helm', 'forge', 'beacon', 'signal', 'agents', 'sentinel'];
    return Object.fromEntries(
      parts.map((part) => [part, { known: (name: string) => known(name, part) }]),
    ) as unknown as Parameters<typeof watch>[0];
  };

  it('includes the saved pull request report with the other six parts of each project at once and then every 10 seconds, until it is stopped', async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    const heard: string[] = [];
    const app = standIn(async (name, part) => {
      asked.push(`${name} ${part}`);
      return part;
    });
    const stop = watch(app, ['a', 'b'], (name, { facts }) => {
      heard.push(name);
      expect(facts).toMatchObject({ board: 'board', agents: 'agents', pulls: 'sentinel' });
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toHaveLength(14);
    expect(heard).toEqual(['a', 'b']);
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(heard).toHaveLength(4);

    stop();
    await vi.advanceTimersByTimeAsync(LOOK * 3);
    expect(asked).toHaveLength(28);
  });

  it('tells of a fault in one project, and still shows the others', async () => {
    vi.useFakeTimers();
    const heard: [string, unknown][] = [];
    const app = standIn(async (name, part) => {
      if (name === 'a' && part === 'helm') throw new Error('It broke.');
      return part;
    });
    const stop = watch(app, ['a', 'b'], (name, now) => heard.push([name, now.fault]));

    await vi.advanceTimersByTimeAsync(0);
    stop();
    expect(Object.fromEntries(heard)).toEqual({ a: 'It broke.', b: null });
  });

  it('asks for nothing twice at once, and tells nothing after it was stopped', async () => {
    vi.useFakeTimers();
    const answers: (() => void)[] = [];
    const heard: string[] = [];
    const app = standIn(() => new Promise((resolve) => answers.push(() => resolve({}))));
    const stop = watch(app, ['a'], (name) => heard.push(name));

    await vi.advanceTimersByTimeAsync(LOOK * 2);
    expect(answers).toHaveLength(7);
    stop();
    for (const answer of answers) answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(heard).toEqual([]);
  });
});
