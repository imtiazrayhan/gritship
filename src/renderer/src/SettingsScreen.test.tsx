// The settings of a project, drawn as text without a window. The parts "Mail" and "Services" have
// their own tests, and what the sentences say is tested with their modules.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Project } from '../../shared/project';
import type { Desk, State } from './desk';
import { ABOUT, KEEPING } from './mailing';
import { AGAIN, blocked, BUILT, follows, promise, READING } from './reading';
import type { Measurement, SettingsTab } from './route';
import { helm } from './agentsFixture';
import * as page from './pressFixture';
import { SettingsScreen } from './SettingsScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(page.reset);

const project: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/o/thing',
  site: null,
  added: '2026-12-11T12:00:00.000Z',
};
const found = {
  about: 'A booking page.',
  audience: 'Owners of salons.',
  stack: ['TypeScript', 'Astro'],
  read: '2026-12-18T12:00:00.000Z',
  by: 'claude',
  corrected: false,
  agents: [
    { id: 'board', name: 'Radar', does: 'Finds work.', fits: true, why: 'It has open ends.' },
    { id: 'coder', name: 'Forge', does: 'Writes code.', fits: false, why: 'It has no code.' },
  ],
};
const facts = {
  profile: { found },
  release: { on: false, url: 'https://thing.example/', script: null },
  services: { github: true, gmail: false, speed: false },
  mail: [],
};
const gmail = { service: 'gmail', address: 'owner@example.com', name: '', added: found.read };
const ready = {
  claude: { version: '2.4.1', current: true, signedIn: true, ready: true },
  agy: { version: null, signedIn: null, limits: null, ready: false },
  models: {},
} as unknown as AiState;

const drawn = ({
  known = {},
  doing = {},
  said = {},
  ai = ready,
  of = project,
  tab,
  connect,
}: {
  known?: object;
  doing?: object;
  said?: object;
  ai?: AiState;
  of?: Project;
  tab?: SettingsTab;
  connect?: Measurement;
} = {}) =>
  renderToStaticMarkup(
    <SettingsScreen
      desk={{ project: of, acts: {} } as unknown as Desk}
      state={{ facts: { ...facts, ...known }, doing, said, posted: {} } as unknown as State}
      ai={ai}
      tab={tab}
      connect={connect}
    />,
  ).replaceAll('&quot;', '"');
/** The titles of the parts, in the order of the page. */
const titles = (html: string) => [...html.matchAll(/<h2[^>]*>([^<]*)</g)].map(([, text]) => text);
/** One part of the screen, up to the title of the next one. */
const part = (html: string, title: string) => {
  const from = html.indexOf(`>${title}</h2>`);
  if (from < 0) return '';
  const next = html.indexOf('<h2', from);
  return html.slice(from, next < 0 ? undefined : next);
};
const words = (html: string) => html.split(/<[^>]*>/).filter(Boolean);
const button = (html: string, text: string) =>
  new RegExp(`<button([^>]*)>${text}</button>`).exec(html)?.[1] ?? null;

describe('SettingsScreen', () => {
  it.each([
    [false, true, 'off', false, false],
    [true, true, 'off', false, false],
    [true, true, 'autonomous', true, false],
    [true, false, 'autonomous', false, true],
  ] as const)(
    'lists the active branch and PR permissions with release %s, PRs %s, Sentinel %s',
    (on, requirePull, mode, merge, direct) => {
      const html = drawn({
        known: {
          helm: { ...helm, on: true, sentinel: { mode, requirePull, github: true } },
          release: { url: 'https://example.org', on },
        },
      });
      expect(html).toContain('Push task branches · Allowed');
      expect(html).toContain('Open pull requests · Allowed');
      expect(html).toContain('Merge pull requests · ' + (merge ? 'Allowed' : 'Off'));
      expect(html).toContain('Push directly to main · ' + (direct ? 'Allowed' : 'Off'));
    },
  );

  it('shows the suggested type separately from a publishing override and research consent', () => {
    const html = drawn({
      known: {
        profile: {
          found: {
            ...found,
            classification: { type: 'saas', reason: 'A signed-in workspace.' },
            typeOverride: 'publishing',
          },
        },
      },
    });
    expect(html).toContain('Project type');
    expect(html).toContain('Automatic · SaaS and web apps');
    expect(html).toContain('A signed-in workspace.');
    expect(html).toContain('value="publishing" selected=""');
    expect(html).toContain('Research article sources');
    expect(drawn()).not.toContain('Research article sources');
  });

  it('links a one-time investigation to the overview', () => {
    const one = { goal: 'Open docs', task: 9, phase: 'review', used: 5, limit: 6, detail: '' };
    expect(drawn({ known: { helm: { ...helm, one, on: false } } })).toContain(
      'href="#/p/thing">See the investigation in Today',
    );
  });

  it('shows one group at a time without unmounting unfinished forms', () => {
    const general = drawn();
    expect(general).toContain('href="#/p/thing/settings" aria-current="page">Project</a>');
    expect(general).toContain('class="settings-agents" hidden=""');
    expect(general).toContain('class="settings-metrics" hidden=""');
    expect(general).toContain('class="settings-connections" hidden=""');
    const agents = drawn({ tab: 'agents' });
    expect(agents).toContain('href="#/p/thing/settings?tab=agents" aria-current="page">Agents</a>');
    expect(agents).toContain('class="settings-project" hidden=""');
    expect(agents).toContain('class="settings-agents"><section');
    expect(agents).toContain('id="about"');
    const unread = drawn({ tab: 'agents', known: { profile: { found: null } } });
    expect(unread).not.toContain('tab=agents');
    expect(unread).toContain('aria-current="page">Project</a>');
  });

  it('opens Metrics for measurement links and expands the requested setup', () => {
    for (const html of [
      drawn({ tab: 'metrics' }),
      drawn({ connect: 'search' }),
      drawn({ connect: 'stripe' }),
    ]) {
      expect(html).toContain(
        'href="#/p/thing/settings?tab=metrics" aria-current="page">Metrics</a>',
      );
      expect(html).toContain('class="settings-metrics">');
      expect(html).toContain('class="settings-connections" hidden=""');
      expect(html).toContain('class="settings-project" hidden=""');
    }
    expect(drawn({ connect: 'search' })).toContain('open=""><summary>Optional · Measure traffic');
    expect(drawn({ connect: 'stripe' })).toContain(
      'open=""><summary>Optional · Measure activation',
    );
  });

  it('takes the mailbox link straight to mail with both credential forms folded', () => {
    const html = drawn({ tab: 'connections' });
    expect(html).toContain(
      'href="#/p/thing/settings?tab=connections" aria-current="page">Mail &amp; services</a>',
    );
    expect(html).toContain('class="settings-metrics" hidden=""');
    expect(html).toContain('class="settings-connections"><section');
    expect(html).toContain('<summary><h2>Services</h2>');
    expect(html).toContain('GitHub, Gmail and page speed');
    expect(part(html, 'Mail')).toContain('<details class="shut"><summary>Connect Gmail</summary>');
    expect(part(html, 'Mail')).toContain('<details class="shut"><summary>Connect Resend</summary>');
  });

  it('has each part once, and the ones of the reading first', () => {
    expect(titles(drawn())).toEqual([
      'What GritShip understood',
      'Suggested agents',
      'Product outcomes',
      'Pulse · Organic search',
      'Mail',
      'Services',
      'Project',
      'AI tools',
    ]);
  });

  it('has the words of the reading in two fields, and says who read the project', () => {
    const html = part(drawn(), 'What GritShip understood');

    expect(html).toMatch(/<label for="about">What the product is<\/label><textarea id="about"/);
    expect(html).toMatch(/<textarea[^>]*maxLength="400"[^>]*>A booking page.<\/textarea>/i);
    expect(html).toMatch(/<label for="audience">Who it is for<\/label><textarea id="audience"/);
    expect(html).toMatch(/<textarea[^>]*maxLength="300"[^>]*>Owners of salons.<\/textarea>/i);
    expect(html).toContain('Claude Code read this project on 18 December 2026.');
    expect(html).toContain('Edit the description and audience below.');
    expect(html).toContain('Built with: TypeScript, Astro.');
    // Nothing was changed yet, so there is nothing to save.
    expect(button(html, 'Save changes')).toContain('disabled');
    expect(button(html, 'Save changes')).toContain('type="submit" class="button primary"');
  });

  it('has a project read again, and says in the open what that replaces', () => {
    const html = part(drawn(), 'What GritShip understood');

    expect(button(html, 'Read again')).toBe(' type="button" class="button"');
    expect(html).toContain(`<p class="hint">${AGAIN}</p>`);
    expect(html).toContain(promise(project, true));
  });

  it('locks the form while an AI reads or the words are saved, and says which it is', () => {
    const reads = part(drawn({ doing: { read: 'read' } }), 'What GritShip understood');
    expect(button(reads, 'Reading…')).toContain('disabled');
    expect(reads).toContain(`<p class="note">${READING}</p>`);
    expect(reads.match(/<textarea id="(?:about|audience)"[^>]*disabled/g)).toHaveLength(2);
    expect(reads.match(/<textarea id="brief-[^"]+"[^>]*disabled/g)).toHaveLength(6);

    const saves = part(drawn({ doing: { read: 'save' } }), 'What GritShip understood');
    expect(button(saves, 'Saving…')).toContain('disabled');
    expect(button(saves, 'Read again')).toContain('disabled');
    expect(saves).not.toContain(READING);
  });

  it('says why a reading did not work, and what stands in the way of one', () => {
    expect(part(drawn({ said: { read: 'It broke.' } }), 'What GritShip understood')).toContain(
      '<p class="note problem">It broke.</p>',
    );

    const ai = { ...ready, models: null };
    const html = part(drawn({ ai }), 'What GritShip understood');
    expect(html).toContain(blocked(project, ai));
    expect(button(html, 'Read again')).toContain('disabled');
  });

  it('shows each agent that the reading looked at with what it does and why, and marks one that does not fit', () => {
    const html = part(drawn(), 'Suggested agents');

    expect(words(html).slice(1, 8)).toEqual([
      'Radar',
      'Finds work.',
      'It has open ends.',
      'Forge',
      'Not suggested',
      'Writes code.',
      'It has no code.',
    ]);
    expect(html).toContain(BUILT);
  });

  it('offers the reading of a project that was not read, and shows no words of one', () => {
    const html = drawn({ known: { profile: { found: null } } });

    expect(titles(html)).toEqual([
      'What GritShip understood',
      'Product outcomes',
      'Pulse · Organic search',
      'Mail',
      'Services',
      'Project',
      'AI tools',
    ]);
    expect(html).not.toContain('<textarea');
    expect(html).toContain(`<p class="about">${promise(project, false)}</p>`);
    expect(button(html, 'Read the project')).toBe(' type="button" class="button primary"');
  });

  // The button does the same here as on the overview, so it says the same before the press.
  it('says beside that button what else begins with it, for a new project only', () => {
    expect(drawn({ known: { profile: { found: null, starts: true } } })).toContain(
      follows(project),
    );
    expect(drawn({ known: { profile: { found: null } } })).not.toContain(follows(project));
  });

  it('has both kinds of mail connection, and gives each what is said of it', () => {
    const html = part(
      drawn({
        known: { mail: [gmail] },
        said: { mail: { at: 'resend', text: 'A reason.' } },
      }),
      'Mail',
    );

    expect(html).toContain('<dd>owner@example.com</dd>');
    const [first = '', second = ''] = html.split('aria-label="Resend"');
    expect(first).toContain('Connect again');
    expect(first).not.toContain('A reason.');
    expect(second).toContain('A reason.');
    expect(second).toContain('<summary>Connect Resend</summary>');
  });

  it('says what happens with a mail secret before the field for it, and what a connection is for', () => {
    const html = part(drawn(), 'Mail');

    const forms = html.match(/<form.*?<\/form>/g) ?? [];
    expect(forms).toHaveLength(2);
    for (const form of forms) {
      expect(form.split('type="password"')[0]).toContain(KEEPING);
    }
    expect(html).toContain(ABOUT);
  });

  it('gives the switches what the project has: its repo, its live page, its release and Gmail', () => {
    const of = (...given: Parameters<typeof drawn>) => part(drawn(...given), 'Services');
    const names = (html: string) =>
      [...html.matchAll(/<section[^>]*aria-label="([^"]*)"/g)].map(([, name]) => name);

    const code = of();
    expect(names(code)).toEqual(['GitHub', 'Gmail', 'Page speed']);
    expect(code.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(code).toContain('value="https://thing.example/"');
    expect(code).toContain('Gmail is not connected, so you cannot turn this switch on yet.');
    expect(of({ known: { mail: [gmail] } })).not.toContain('is not connected');
    // While the release is on, the address is changed in the part "Project".
    expect(of({ known: { release: { ...facts.release, on: true } } })).toContain(
      'To change it, use "Live website URL" in the part "Project".',
    );

    const site = of({ of: { ...project, repo: null, site: 'https://example.com/' } });
    expect(names(site)).toEqual(['Gmail', 'Page speed']);
    expect(site).toContain('The live page is https://example.com/');
  });

  it('shows no switch before the app said how it stands', () => {
    expect(drawn({ known: { services: null } })).not.toContain('role="switch"');
    // Without the connections the page would say that Gmail is not there.
    expect(drawn({ known: { mail: null } })).not.toContain('role="switch"');
  });

  it('shows where the project is and when it was added', () => {
    const rows = (html: string) => words(part(html, 'Project').replaceAll('<wbr/>', '')).join('|');

    expect(rows(drawn())).toContain('GitHub repo|o/thing');
    expect(rows(drawn())).toContain('Added|11 December 2026');
    // A project.json that was changed by hand does not always say when that was.
    expect(rows(drawn({ of: { ...project, added: undefined } }))).not.toContain('Added');
  });

  it('says how the AI tools stand, and links to their screen and global preferences', () => {
    const html = part(drawn(), 'AI tools');

    expect(words(html)).toEqual([
      '>AI tools',
      'Claude Code',
      'Ready',
      'Antigravity (agy)',
      'Not ready',
      'Open the AI tools',
      'App preferences &amp; notifications',
    ]);
    expect(html).toContain('href="#/tools"');
    expect(html).toContain('href="#/preferences"');
  });

  it('offers inline autopilot switches on Suggested agents and a single Live website URL editor', () => {
    const html = renderToStaticMarkup(
      <SettingsScreen
        desk={
          {
            project,
            acts: {
              turn: () => {},
              setLiveUrl: async () => ({ ok: true }),
            },
          } as unknown as Desk
        }
        state={
          {
            facts: {
              ...facts,
              helm: {
                on: true,
                radar: { on: true },
                forge: { on: false },
                beacon: { on: false },
                signal: { on: false },
              },
            },
            doing: {},
            said: {},
            posted: {},
          } as unknown as State
        }
        ai={ready}
      />,
    );
    expect(part(html, 'Suggested agents')).toContain('aria-label="Autopilot for Radar"');
    expect(part(html, 'Suggested agents')).toContain('aria-label="Autopilot for Forge"');
    expect(part(html, 'Project')).toContain('Live website URL');
    expect(part(html, 'Project')).toContain(
      'Signal can link to this page or a more relevant public page on the same site in new outreach drafts.',
    );
    expect(part(html, 'Project')).toContain('Save URL');
  });

  it('offers a Remove project button inside the Project panel when removeProject is wired', () => {
    const html = renderToStaticMarkup(
      <SettingsScreen
        desk={
          {
            project,
            acts: { removeProject: async () => ({ ok: true }) },
          } as unknown as Desk
        }
        state={{ facts, doing: {}, said: {}, posted: {} } as unknown as State}
        ai={ready}
      />,
    );
    expect(part(html, 'Project')).toContain('>Remove project</button>');
  });
});

it('keeps optional mail and service forms folded until a connection or setting is in use', () => {
  expect(drawn({ known: { services: { github: false, gmail: false, speed: false } } })).toContain(
    '<details class="shut optional-services">',
  );
  expect(drawn({ known: { mail: [gmail] } })).toContain(
    '<details class="shut optional-services" open="">',
  );
});

it('keeps unfinished edits when Radar replaces suggestions and evidence', async () => {
  const show = (workflow: string, evidence: string) => {
    const intelligence = { suggestions: { workflow }, evidence };
    const profile = { found: { ...found, brief: { workflow: 'Pick a date' }, intelligence } };
    return page.drawn(
      <SettingsScreen
        desk={{ project, acts: {} } as unknown as Desk}
        state={{ facts: { ...facts, profile }, doing: {}, said: {} } as unknown as State}
        ai={ready}
      />,
    );
  };
  const field = (id: string) => page.part('textarea', (props) => props.id === id);
  show('Book a visit', 'README');
  await page.does(field('about'), 'onChange', 'My description');
  await page.does(field('audience'), 'onChange', 'My audience');
  await page.does(field('brief-workflow'), 'onChange', 'My workflow');

  // Draw again to include any state changes made while receiving the new profile.
  show('Reserve a seat', 'Booking form');
  const html = show('Reserve a seat', 'Booking form');
  expect(html).toContain('Reserve a seat');
  expect(html).toContain('Sources for suggestions · Booking form');
  expect(html).not.toContain('Book a visit');
  expect(field('about').value).toBe('My description');
  expect(field('audience').value).toBe('My audience');
  expect(field('brief-workflow').value).toBe('My workflow');
  expect(button(html, 'Save changes')).not.toContain('disabled');
});

it('shows editable product facts separately from reading suggestions', () => {
  const html = drawn({
    known: {
      profile: {
        found: {
          ...found,
          brief: { workflow: 'Pick a date' },
          intelligence: { suggestions: { workflow: 'Book a visit' }, evidence: 'README' },
        },
      },
    },
  });
  expect(html).toContain('Product brief');
  expect(html).toContain('Pick a date');
  expect(html).toContain('Book a visit');
  expect(html).toContain('Use suggestion');
  expect(html).toContain('Business model');
});
