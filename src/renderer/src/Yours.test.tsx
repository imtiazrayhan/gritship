// The parts of the screens of the user's own agents, drawn as text without a window: what stands
// there before the first one, what each one has, and which buttons are on. What the sentences say is tested in
// owning.test.ts and steering.test.ts.
import { Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Agent, Agents } from '../../shared/agents';
import type { AiState } from '../../shared/ai';
import type { Helm } from '../../shared/helm';
import type { Project } from '../../shared/project';
import type { Services } from '../../shared/services';
import { Folded } from './Folded';
import { ABOUT, BROKEN, BY_HAND, full, halt, halted, intro, pledge, rule, told } from './owning';
import { Said } from './Parts';
import { parted } from './running';
import { READS } from './serving';
import { AddAgent, Own, RECIPES, Rules, RunOwn } from './Yours';

const ai: AiState = {
  claude: {
    version: '2.1.358',
    current: true,
    signedIn: true,
    plan: null,
    said: null,
    ready: true,
  },
  agy: {
    version: null,
    signedIn: false,
    said: null,
    limits: false,
    limitsWhy: null,
    ready: false,
  },
  models: { board: ['a-model'], coder: ['a-model'], reviewer: ['a-model'] },
};
const project: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/owner/thing',
  site: null,
};
const at = '2026-12-25T10:02:00.000Z';
const limits = {
  agents: 5,
  name: { least: 2, most: 40 },
  assignment: { least: 20, most: 2000 },
};
const agent = (id: number, more: Partial<Agent> = {}): Agent => ({
  id,
  name: `Agent ${id}`,
  assignment: 'Compare the prices.\n\n- the docs\n- the code',
  added: at,
  often: 'never',
  github: false,
  gmail: false,
  last: null,
  running: false,
  ...more,
});
const known = (agents: Agent[], more: Partial<Agents> = {}): Agents => ({
  agents,
  readable: true,
  limits,
  ...more,
});
const helm = (agents: Helm['agents'] = [], on = true): Helm => ({
  on,
  busy: false,
  looks: null,
  waits: [],
  rounds: [],
  radar: { on: true, next: { ok: true, at: null } },
  beacon: { on: false, next: { ok: true, at: null } },
  signal: { on: false, next: { ok: true, at: null } },
  agents,
  forge: { on: false, next: null, today: 0, again: null },
  pace: {
    every: 10,
    stale: 24,
    quiet: 6,
    few: 5,
    beacon: 7,
    signal: 24,
    drafts: 5,
    retry: 30,
    tries: 3,
    once: 5,
    day: 3,
    idle: 5,
  },
});
const rest = {
  project,
  ai,
  board: { tasks: [], last: null, running: false, room: 5, limits: { open: 40, run: 5 } },
  other: null as string | null,
  own: null as string | null,
  reading: false,
};

/** The parts as HTML, those of each agent and then the form, with the quotes as a reader sees them. */
const drawn = (
  agents: Agents | null,
  {
    now = rest as typeof rest | null,
    lead = helm() as Helm | null,
    services = { github: false, gmail: false, speed: false } as Services | null,
    works = null as number | null,
    locked = false,
    refused = null as { at: number | null; text: string } | null,
    fault = null as string | null,
  } = {},
) =>
  renderToStaticMarkup(
    <>
      <Rules known={agents} project={project} gives={false} />
      {agents ? (
        agents.agents.map((one) => {
          const atWork = works === one.id;
          const { open, more } = parted(told({ agent: one, now, atWork, fault }), {
            ran: one.last !== null,
            atWork,
            stop: now && halt(now),
          });
          return (
            <Fragment key={one.id}>
              <RunOwn agent={one} now={now} atWork={atWork} run={() => {}} />
              <Said line={open} />
              <Folded lines={more} />
              <Own
                agent={one}
                limits={agents.limits}
                now={now}
                atWork={atWork}
                helm={lead}
                gives={false}
                services={services}
                locked={locked}
                refused={refused}
                change={() => Promise.resolve(true)}
                remove={() => {}}
                pace={() => {}}
                reads={() => {}}
              />
            </Fragment>
          );
        })
      ) : (
        <Said line={halted({ now, atWork: false, fault })} />
      )}
      <AddAgent
        known={agents}
        locked={locked}
        refused={refused}
        add={() => Promise.resolve(true)}
      />
    </>,
  ).replaceAll('&quot;', '"');
/** The words on each button, with a mark on the ones that are off. */
const buttons = (html: string) =>
  [...html.matchAll(/<button type="\w+"([^>]*)>([^<]*)<\/button>/g)].map(
    ([, more, words]) => `${more?.includes('disabled') ? '(off) ' : ''}${words}`,
  );
/** What each choice for Helm stands on. */
const chosen = (html: string) =>
  [...html.matchAll(/<option[^>]*selected=""[^>]*>([^<]*)</g)].map(([, words]) => words);

describe('Yours', () => {
  it('says what such an agent can and cannot do before the user adds the first one', () => {
    const html = drawn(known([]));

    expect(html).toContain('aria-label="Your agents"');
    for (const text of intro(project)) expect(html).toContain(text);
    expect(html).toContain('Add an agent of your own');
    // Nothing is written yet, so nothing can be added.
    expect(buttons(html)).toEqual(['(off) Add the agent']);
    expect(html).not.toContain(ABOUT);
    expect(html).not.toContain(rule(false));
  });

  it('shows of each agent its name, its assignment, its last run, the choice for Helm and the buttons', () => {
    const last = { ok: true as const, at, by: 'claude' as const, added: 2, summary: 'Two.' };
    const html = drawn(known([agent(1), agent(2, { name: 'Price watch', often: 'week', last })]), {
      lead: helm([{ id: 2, next: { ok: true, at: null } }]),
    });

    for (const text of [
      ABOUT,
      rule(false),
      'Price watch',
      // With the line breaks of the user, as text.
      'Compare the prices.\n\n- the docs\n- the code',
      'This agent has not run yet.',
      'and added 2 tasks. It said: "Two."',
      BY_HAND,
      '"Price watch" has not run for this project yet. Helm starts its first run at its next look.',
      pledge(project, 5),
    ]) {
      expect(html).toContain(text);
    }
    expect(chosen(html)).toEqual(['Never', 'Once a week']);
    expect(buttons(html)).toEqual([
      ...['Run it now', 'Change', 'Remove'],
      ...['Run it now', 'Change', 'Remove'],
      '(off) Add the agent',
    ]);
    expect(html).not.toContain(intro(project)[0]);
    expect(html).not.toContain('At work');
  });

  it('offers for each agent that it reads GitHub, only where GitHub is switched on', () => {
    const agents = known([agent(1), agent(2, { github: true })]);
    const services = { github: true, gmail: false, speed: false };
    const html = drawn(agents, { services });

    expect(html).toContain(READS.github);
    expect(html).toMatch(/aria-checked="false" aria-label="Agent 1 reads GitHub"/);
    expect(html).toMatch(/aria-checked="true" aria-label="Agent 2 reads GitHub"/);
    expect(
      drawn(agents, { services, locked: true }).match(/role="switch"[^>]*disabled/g),
    ).toHaveLength(2);

    const off = drawn(agents);
    expect(off).not.toContain(READS.github);
    expect(off).not.toContain('role="switch"');
    // The same while the app did not say yet how the services stand.
    expect(drawn(agents, { services: null })).toBe(off);
  });

  it('offers for each agent that it reads Gmail beside that, each choice by its own switch', () => {
    const agents = known([agent(1, { gmail: true }), agent(2, { github: true })]);
    const choices = (html: string) =>
      [...html.matchAll(/aria-checked="(\w+)" aria-label="([^"]*)"/g)].map(
        ([, on, label]) => `${label}: ${on}`,
      );

    const mail = drawn(agents, { services: { github: false, gmail: true, speed: false } });
    expect(mail).toContain(READS.gmail);
    expect(mail).not.toContain(READS.github);
    expect(choices(mail)).toEqual(['Agent 1 reads Gmail: true', 'Agent 2 reads Gmail: false']);

    const both = drawn(agents, { services: { github: true, gmail: true, speed: false } });
    expect(both).toContain(READS.gmail);
    expect(both).toContain(READS.github);
    expect(choices(both)).toEqual([
      'Agent 1 reads GitHub: false',
      'Agent 1 reads Gmail: true',
      'Agent 2 reads GitHub: true',
      'Agent 2 reads Gmail: false',
    ]);
  });

  it('offers no choice for the speed of the live page: only Radar gets that', () => {
    const agents = known([agent(1)]);
    const on = { services: { github: false, gmail: false, speed: true } };

    expect(drawn(agents, on)).toBe(drawn(agents));
  });

  it('says what GritShip looked up for the last run of an agent, and not while the next one runs', () => {
    const last = {
      ...{ ok: true as const, at, by: 'claude' as const, added: 0, summary: '' },
      issues: { ok: true as const, got: 12, more: 0 },
      alerts: { ok: false as const, why: 'access' as const, tool: 'gh' },
      mails: { ok: true as const, got: 3, more: 0 },
    };
    const agents = known([agent(1, { github: true, last })]);
    const services = { github: true, gmail: true, speed: false };

    const html = drawn(agents, { services });
    expect(html).toContain('<p class="note">This agent got 12 open issues from GitHub.</p>');
    expect(html).toContain('This agent got no list of open Dependabot alerts.');
    expect(html).toContain('<p class="note">This agent got 3 mails from Gmail.</p>');
    expect(drawn(agents, { services, works: 1 })).not.toMatch(/12 open issues|3 mails/);
  });

  it('shows which agent is at work, and has the others wait', () => {
    const now = { ...rest, own: 'Agent 1' };
    const html = drawn(known([agent(1, { often: 'day' }), agent(2)]), {
      now,
      works: 1,
      lead: helm([{ id: 1, next: { ok: true, at: null } }]),
    });

    expect(html.match(/At work/g)).toHaveLength(1);
    expect(html).toContain('This agent is at work. This can take a few minutes.');
    expect(html).toContain('"Agent 1" is at work now.');
    expect(html).toContain(halt(now));
    // Its words and its place in the list stay while it runs. The choice for Helm is free.
    expect(buttons(html)).toEqual([
      ...['(off) It is at work…', '(off) Change', '(off) Remove'],
      ...['(off) Run it now', 'Change', 'Remove'],
      '(off) Add the agent',
    ]);
    expect(html).not.toMatch(/<select[^>]*disabled/);
    // Where there is only one agent, there is none that waits.
    expect(drawn(known([agent(1)]), { now, works: 1 })).not.toContain('Your other agents');
  });

  it('has each agent wait for a run of Radar, Beacon or Signal, and says why', () => {
    const now = { ...rest, other: 'Radar' };
    const html = drawn(known([agent(1)]), { now });

    expect(buttons(html)[0]).toBe('(off) Run it now');
    expect(html).toContain(halt(now));
    expect(html).not.toContain(pledge(project, 5));
    // Until the app said what the board holds, nobody can say whether a run can begin.
    expect(buttons(drawn(known([agent(1)]), { now: null }))[0]).toBe('(off) Run it now');
  });

  it('says in the right place why something was not done', () => {
    const agents = known([agent(1), agent(2)]);
    const said = (refused: { at: number | null; text: string }) => {
      const html = drawn(agents, { refused });
      const place = html.indexOf(`<p class="note problem">${refused.text}</p>`);
      const cards = [...html.matchAll(/aria-label="Agent \d"/g)].map((match) => match.index);
      return place < 0 ? 'nowhere' : cards.filter((start) => start < place).length;
    };

    expect(said({ at: 1, text: 'No.' })).toBe(1);
    expect(said({ at: 2, text: 'No.' })).toBe(2);
    // Beside the form that adds one, after the cards.
    const html = drawn(agents, { refused: { at: null, text: 'No.' } });
    expect(html.indexOf('No.')).toBeGreaterThan(html.indexOf('Add an agent of your own'));
  });

  // A project takes five agents, so a long row of recipes would only be more to read.
  it('offers at most eight recipes, each of which can be added as it is', () => {
    expect(RECIPES.length).toBeLessThanOrEqual(8);
    expect(new Set(RECIPES.map(({ label }) => label)).size).toBe(RECIPES.length);
    // Two agents of one name are refused, and the owner can add one of each recipe.
    expect(new Set(RECIPES.map(({ name }) => name.toLowerCase())).size).toBe(RECIPES.length);
    for (const { name, assignment } of RECIPES) {
      expect([...name].length, name).toBeLessThanOrEqual(limits.name.most);
      expect([...assignment].length, name).toBeLessThanOrEqual(limits.assignment.most);
      // An agent reads the product and nothing else, so no recipe can send it to the web.
      expect(assignment, name).not.toMatch(/search the web|competitor/i);
    }
  });

  it('has no form when the project has as many agents as it may have', () => {
    const html = drawn(known([1, 2, 3, 4, 5].map((id) => agent(id))));

    expect(html).toContain(full(limits));
    expect(html).not.toContain('<form');
  });

  it('says that the record cannot be read, and offers nothing that would write it', () => {
    const html = drawn(known([], { readable: false }));

    expect(html).toContain(`<p class="note problem">${BROKEN}</p>`);
    expect(buttons(html)).toEqual([]);
    expect(html).not.toContain(intro(project)[0]);
  });

  it('turns everything off that changes the list while a change is on its way', () => {
    const html = drawn(known([agent(1)]), { locked: true });

    expect(buttons(html)).toEqual([
      'Run it now',
      '(off) Change',
      '(off) Remove',
      '(off) Add the agent',
    ]);
    expect(html).toMatch(/<select[^>]*disabled/);
  });

  it('says what went wrong before it knows anything, and has words of the user stay words', () => {
    expect(drawn(null, { fault: 'It broke.' })).toContain('<p class="note problem">It broke.</p>');
    const html = drawn(known([agent(1, { name: '<b>Bold</b>', assignment: '<img src=x>' })]));
    expect(html).not.toMatch(/<b>|<img/);
  });
});
