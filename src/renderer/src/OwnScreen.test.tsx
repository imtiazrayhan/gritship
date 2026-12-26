// The screen of one agent of the user's own, as text without a window. What its parts say in each
// case is tested in Yours.test.tsx, and what the list of runs says in AgentScreen.test.tsx.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Entry } from '../../shared/activity';
import type { Agent } from '../../shared/agents';
import type { AiState } from '../../shared/ai';
import type { Ran } from '../../shared/board';
import type { Desk, State } from './desk';
import { OwnScreen } from './OwnScreen';

const last: Ran = {
  ...{
    ok: true,
    at: '2020-03-05T10:00:00',
    by: 'claude',
    added: 2,
    summary: 'Two prices are old.',
  },
  issues: { ok: true, got: 6, more: 0 },
};
const one: Agent = {
  id: 1,
  name: 'Price watch',
  assignment: 'Compare the prices.\n- the docs',
  added: '2020-03-01T10:00:00',
  often: 'week',
  github: true,
  gmail: false,
  last,
  running: false,
};
const two: Agent = {
  ...one,
  id: 2,
  name: 'Plain words',
  often: 'never',
  github: false,
  last: null,
};
const task = (id: number, agent: object | string | undefined, closed = false) => ({
  ...{ id, agent, by: 'claude', added: last.at },
  ...(closed && { closed: { at: last.at, as: 'done' } }),
});
const mine = { id: 1, name: 'Price watch' };
const facts = {
  board: {
    // Two that are open, one that is closed, and one each of another agent, Beacon and Radar.
    tasks: [
      ...[task(3, mine, true), task(4, mine), task(9, mine)],
      ...[task(5, { id: 2, name: 'Plain words' }), task(6, 'growth'), task(7, undefined)],
    ],
    last: null,
    running: false,
    room: 5,
    limits: { open: 40, run: 5 },
  },
  helm: {
    on: true,
    busy: false,
    agents: [{ id: 1, next: { ok: true, at: '2100-01-01T10:00:00' } }],
    forge: { on: false },
    pace: {},
  },
  forge: { task: null, step: null },
  beacon: { running: false },
  signal: { running: false, drafts: [] },
  agents: { agents: [one, two], readable: true, limits: { agents: 5 } },
  log: [
    { did: 'ran', who: mine, at: last.at, ran: last },
    { did: 'ran', who: 'radar', at: last.at, ran: { ...last, summary: 'Of Radar.' } },
  ] as Entry[],
  services: { github: true, gmail: true, speed: true },
};
const project = { name: 'thing', repo: 'https://github.com/owner/thing', site: null };

const drawn = (who: number, known: object = {}, more: object = {}) =>
  renderToStaticMarkup(
    <OwnScreen
      desk={{ project, acts: {} } as unknown as Desk}
      state={
        {
          facts: { ...facts, ...known },
          doing: {},
          said: {},
          posted: {},
          ...more,
        } as unknown as State
      }
      ai={{ models: {} } as unknown as AiState}
      who={who}
    />,
  ).replaceAll('&quot;', '"');
/** Each number as its name, its value and its words. */
const numbers = (html: string) =>
  [...html.matchAll(/<dt>(.*?)<\/dt><dd class="number">(.*?)<\/dd><dd>(.*?)<\/dd>/g)].map((found) =>
    found.slice(1),
  );
/** The words on each button, with a mark on the ones that are off. */
const buttons = (html: string) =>
  [...html.matchAll(/<button type="button" class="button([^"]*)"([^>]*)>([^<]*)</g)].map(
    ([, kind, more, words]) =>
      `${more?.includes('disabled') ? '(off) ' : ''}${words}${kind ? ' (filled)' : ''}`,
  );
const switches = (html: string) =>
  [...html.matchAll(/aria-checked="(\w+)" aria-label="([^"]*)"/g)].map(
    ([, on, label]) => `${label}: ${on}`,
  );
/** What the user sees without opening anything, and what is folded away about the runs. */
const seen = (html: string) => html.replace(/<details.*?<\/details>/gs, '');
const folded = (html: string) =>
  /<summary>About the last run and the next one<\/summary>(.*?)<\/details>/s.exec(html)?.[1] ?? '';
/** What stands under the head of the screen, before the numbers. */
const top = (html: string) =>
  /<\/header><div class="told" aria-live="polite">(.*?)<\/div>/.exec(html)?.[1];

describe('the screen of an agent of the user', () => {
  it('counts its last run, what that added, and the open tasks of this agent alone', () => {
    expect(numbers(drawn(1))).toEqual([
      ['Last run', '5 March 2020', 'Helm starts it once a week'],
      ['Tasks added', '2', 'In its last run'],
      ['Open tasks from it', '2', 'Tasks 4 and 9'],
    ]);
    expect(numbers(drawn(2))).toEqual([
      ['Last run', 'Never', 'Only you start it'],
      ['Tasks added', '0', 'It has not run yet'],
      ['Open tasks from it', '1', 'Task 5'],
    ]);
  });

  it('counts no task for a run that failed', () => {
    const failed = { ...one, last: { ok: false, at: last.at, why: 'failed', detail: 'It broke.' } };
    const html = drawn(1, { agents: { ...facts.agents, agents: [failed] } });

    expect(numbers(html)[1]).toEqual(['Tasks added', '0', 'In its last run']);
    expect(html).toMatch(/<p class="note problem">The run of 5 March 2020[^<]*It broke\./);
  });

  it('lists the runs of this agent, and says of the last one what GritShip looked up', () => {
    const html = drawn(1);

    expect(html.match(/<li>/g)).toHaveLength(1);
    expect(html).not.toContain('Of Radar.');
    expect(html).toContain('Claude Code did the last run, on 5 March 2020 at 10:00');
    expect(html).toContain('This agent got 6 open issues from GitHub.');
  });

  it('folds away what the screens of Radar and Beacon fold away, by the same name', () => {
    const html = drawn(1);
    for (const words of [
      'Claude Code did the last run, on 5 March 2020 at 10:00',
      'This agent got 6 open issues from GitHub.',
      'A run fetches the newest state of the repo',
    ]) {
      expect(folded(html)).toContain(words);
      expect(seen(html)).not.toContain(words);
    }
  });

  it('says once that it never ran, and in the open what a run does', () => {
    const html = drawn(2);
    expect(html.split('This agent has not run yet.')).toHaveLength(2);
    expect(seen(html)).toContain('This agent has not run yet.');
    expect(html).not.toContain('The log has no run');
    expect(seen(html)).toContain('A run fetches the newest state of the repo');
    // Its first run is not in the log before it ended.
    const works = drawn(2, {}, { doing: { agent: 2 } });
    expect(works).not.toContain('This agent has not run yet.');
    expect(works).toContain('The log has no run of Plain words yet.');
  });

  // Without agents.json the numbers begin anew, and the log keeps the lines of the agents before it.
  it('shows no run that an older agent with its number did', () => {
    const its = { ok: true, at: '2020-03-01T10:00:00', by: 'claude', added: 0, summary: 'New.' };
    const old = { ...its, at: '2020-02-29T10:00:00', summary: 'Old.' };
    const log = [
      { did: 'ran', who: mine, at: its.at, ran: its },
      { did: 'ran', who: { id: 1, name: 'Older one' }, at: old.at, ran: old },
    ];
    const html = drawn(1, { log });
    // One that ended in the moment in which the agent was added is its own.
    expect(html).toContain('New.');
    expect(html).not.toContain('Old.');

    const none = { agents: [{ ...one, last: null }], readable: true, limits: { agents: 5 } };
    expect(drawn(1, { agents: none, log: log.slice(1) })).toContain('This agent has not run yet.');
  });

  it('says why the log could not be read', () => {
    expect(top(drawn(1, { log: null }, { said: { log: 'No log.' } }))).toBe(
      '<p class="note problem">No log.</p>',
    );
  });

  it('holds the assignment, the choice for Helm and a switch for each service that is on', () => {
    const html = drawn(1);

    expect(html).toContain('What Price watch does by itself');
    expect(html).toContain('Compare the prices.\n- the docs');
    expect(html).toMatch(/<option[^>]*selected=""[^>]*>Once a week</);
    expect(html).toContain('The next run of "Price watch" is due on 1 January 2100 at 10:00.');
    expect(switches(html)).toEqual([
      'Price watch reads GitHub: true',
      'Price watch reads Gmail: false',
    ]);
    expect(switches(drawn(1, { services: { github: false, gmail: true, speed: true } }))).toEqual([
      'Price watch reads Gmail: false',
    ]);
  });

  it('has one filled button, which is off while something stops a run, and says what does', () => {
    expect(buttons(drawn(1))).toEqual(['Run it now (filled)', 'Change', 'Remove']);
    expect(top(drawn(1))).toBe('');

    const cases: [object, object, string][] = [
      [{ board: { ...facts.board, running: true } }, {}, 'Your agents wait while Radar is at work'],
      [{ beacon: { running: true } }, {}, 'Your agents wait while Beacon is at work'],
      [{}, { doing: { signal: true } }, 'Your agents wait while Signal is at work'],
      [{}, { doing: { agent: 2 } }, 'Your other agents wait while "Plain words" is at work'],
      [{}, { doing: { read: 'read' } }, 'Your agents wait while GritShip reads the project.'],
      [{ board: { ...facts.board, room: 0 } }, {}, 'The board is full: it holds 5 open tasks.'],
    ];
    for (const [known, more, words] of cases) {
      const html = drawn(1, known, more);
      expect(buttons(html), words).toEqual(['(off) Run it now (filled)', 'Change', 'Remove']);
      expect(top(html)).toContain(words);
    }
  });

  it('turns its buttons off while it is at work, whoever started it', () => {
    const running = { agents: { ...facts.agents, agents: [{ ...one, running: true }, two] } };
    for (const html of [drawn(1, running), drawn(1, {}, { doing: { agent: 1 } })]) {
      expect(buttons(html)).toEqual([
        '(off) It is at work… (filled)',
        '(off) Change',
        '(off) Remove',
      ]);
      // This alone: the one that is at work waits for nothing.
      expect(top(html)).toBe(
        '<p class="note">This agent is at work. This can take a few minutes. You can leave this screen, and the run goes on.</p>',
      );
    }
  });

  it('says why a run or a change was not done, and nothing of another agent', () => {
    const said = {
      agent: { at: 1, text: 'The run broke.' },
      tend: { at: 1, text: 'This name is taken.' },
    };
    const html = drawn(1, {}, { said });
    expect(top(html)).toBe('<p class="note problem">The run broke.</p>');
    expect(html).toContain('<p class="note problem">This name is taken.</p>');
    expect(drawn(2, {}, { said })).not.toContain('This name is taken.');
    expect(drawn(2, {}, { said })).not.toContain('The run broke.');
  });

  it('is locked while a change to one of these agents is on its way', () => {
    const html = drawn(1, {}, { doing: { tend: 1 } });
    expect(buttons(html)).toEqual(['Run it now (filled)', '(off) Change', '(off) Remove']);
    expect(html.match(/role="switch"[^>]*disabled/g)).toHaveLength(2);
  });

  it('has its title and says what went wrong before the app said what is there', () => {
    const html = drawn(1, { agents: null }, { said: { agent: { at: null, text: 'It broke.' } } });
    expect(html).toContain('Agent 1</h1>');
    expect(top(html)).toBe('<p class="note problem">It broke.</p>');
    expect(buttons(html)).toEqual([]);
    expect(html).not.toContain('Numbers');
  });
});
