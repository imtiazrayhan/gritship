// What the screens of the agents that run have in common, as text without a window.
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Entry } from '../../shared/activity';
import { AgentScreen } from './AgentScreen';
import type { Desk, State } from './desk';

const beacon = (at: string, ran: object) => ({ did: 'ran', who: 'beacon', at, ran }) as Entry;
const log: Entry[] = [
  beacon('2020-03-05T10:00:00', { ok: true, added: 1, summary: 'A page has <b>no title</b>.' }),
  { ...beacon('2020-03-05T09:00:00', { ok: true, added: 2, summary: 'Of Radar.' }), who: 'radar' },
  beacon('2020-03-04T10:00:00', { ok: true, added: 0, summary: 'Each page is fine.' }),
  beacon('2020-03-03T10:00:00', { ok: false, why: 'failed', detail: 'It broke.' }),
] as Entry[];
const board = { tasks: [{ id: 17, by: 'agent', agent: 'growth', added: log[0]?.at }] };

const drawn = (
  known: object = {},
  more: Partial<ComponentProps<typeof AgentScreen>> = {},
  said: object = {},
) =>
  renderToStaticMarkup(
    <AgentScreen
      desk={{ project: { name: 'thing' } } as Desk}
      state={{ facts: { board, log, ...known }, said } as unknown as State}
      who="beacon"
      name="Beacon"
      sub="Finds search improvements."
      numbers={[{ name: 'Tasks added', value: 1, words: 'In its last run' }]}
      {...more}
    />,
  );
/** The rows of the list, each as its address and its text. */
const rows = (html: string) =>
  [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = '']) => ({
    to: /href="([^"]*)"/.exec(row)?.[1] ?? null,
    text: row
      .replace(/<span class="go".*?<\/span>/, '')
      .split(/<[^>]*>/)
      .filter(Boolean),
  }));

describe('the screen of an agent', () => {
  it('has the name of the agent as its title, with its dot and its button', () => {
    const html = drawn({}, { action: <button type="button">Run it</button> });

    expect(html).toMatch(/<h1[^>]*><span class="dot beacon"[^>]*><\/span>Beacon<\/h1>/);
    expect(html).toContain('<p>Finds search improvements.</p>');
    expect(html).toContain('<div class="does"><button type="button">Run it</button></div>');
  });

  it('says what the tool of this agent does now, and nothing of another agent', () => {
    const acting = {
      beacon: { does: 'writes', on: 'blog/post.md' },
      radar: { does: 'reads', on: 'README.md' },
      own: { does: 'reads', on: 'pricing.md' },
    };
    const html = renderToStaticMarkup(
      <AgentScreen
        desk={{ project: { name: 'thing' } } as Desk}
        state={{ facts: { board, log }, said: {}, doing: {}, acting } as unknown as State}
        who="beacon"
        name="Beacon"
        numbers={[]}
      />,
    );

    expect(html).toContain('Beacon writes <code>blog/post.md</code>.');
    expect(html).not.toContain('README.md');
    expect(html).not.toContain('pricing.md');
  });

  it('says on the screen of an agent of the owner what its tool does only while that agent runs', () => {
    const acting = { own: { does: 'reads', on: 'pricing.md' } };
    const agents = { agents: [{ id: 3, name: 'Pricing watch', running: true }] };
    const own = (who: number) =>
      renderToStaticMarkup(
        <AgentScreen
          desk={{ project: { name: 'thing' }, acts: { stop: () => {} } } as unknown as Desk}
          state={
            {
              facts: { board, log, agents, forge: { task: null } },
              said: {},
              doing: {},
              acting,
            } as unknown as State
          }
          who={who}
          name="An agent"
          numbers={[]}
        />,
      );

    expect(own(3)).toContain('Pricing watch reads <code>pricing.md</code>.');
    // Another agent of the owner: the one that runs is not this one.
    expect(own(4)).not.toContain('pricing.md');
  });

  it('lists the runs of this agent alone, and opens what a run added', () => {
    expect(rows(drawn())).toEqual([
      {
        to: '#/p/thing/tasks/17',
        text: ['5 March 2020', '1 task', 'A page has &lt;b&gt;no title&lt;/b&gt;.'],
      },
      { to: null, text: ['4 March 2020', 'Nothing', 'Each page is fine.'] },
      { to: null, text: ['3 March 2020', 'Failed', expect.stringContaining('It broke.')] },
    ]);
  });

  it('says that the log has no run, and not before the log is there', () => {
    expect(drawn({ log: [log[1]] })).toContain('The log has no run of Beacon yet.');
    expect(drawn({ log: null })).not.toContain('The log has no run');
  });

  it('puts the switches beside the runs, and shows no empty part without them', () => {
    const html = drawn({}, { switches: <p>Run every week</p> });

    expect(html).toMatch(/What Beacon does by itself<\/h2><\/header><p>Run every week<\/p>/);
    expect(html).toContain('class="columns"');
    expect(drawn()).not.toContain('by itself');
    expect(drawn()).not.toContain('class="columns"');
    expect(drawn()).toContain('Numbers');
    expect(drawn({}, { numbers: [] })).not.toContain('Numbers');
  });

  it('keeps the place where it says what goes on, also while there is nothing to say', () => {
    expect(drawn()).toContain('<div class="told" aria-live="polite"></div>');
    expect(drawn({}, { said: { text: 'Beacon is at work.', problem: false } })).toContain(
      '<p class="note">Beacon is at work.</p>',
    );
  });

  it('says why the log could not be read, after what is said of the agent', () => {
    const said = { text: 'Beacon is at work.', problem: false };
    expect(drawn({ log: null }, { said }, { log: 'No log.' })).toContain(
      '<p class="note">Beacon is at work.</p><p class="note problem">No log.</p></div>',
    );
  });

  it('folds away what is known of the last run and the next one, and has no empty part for it', () => {
    const more = ['It ended well.', 'It adds 5 at most.'].map((text) => ({ text, problem: false }));
    expect(drawn({}, { more })).toMatch(
      /<summary>About the last run and the next one<\/summary><p class="note">It ended well\.<\/p><p class="note">It adds 5 at most\.<\/p><\/details>/,
    );
    expect(drawn()).not.toContain('<details');
  });

  it('shows a Stop button while this agent is working', () => {
    const html = renderToStaticMarkup(
      <AgentScreen
        desk={{ project: { name: 'thing' }, acts: { stop: () => {} } } as unknown as Desk}
        state={
          {
            facts: {
              board,
              log,
              beacon: { running: true, since: new Date(Date.now() - 65_000).toISOString() },
              forge: { task: null, step: null },
            },
            doing: {},
            said: {},
          } as unknown as State
        }
        who="beacon"
        name="Beacon"
        numbers={[]}
      />,
    );
    // It ends the work of the other agents too, and says so.
    expect(html).toContain('>Stop jobs in this project</button>');
    expect(html).toContain('>Running · 1m 5s<');
  });
});
