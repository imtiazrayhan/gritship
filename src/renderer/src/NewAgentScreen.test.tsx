// The screen that adds an agent of the user's own, as text without a window, and what it does
// when the agent was added.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Desk, State } from './desk';
import { adder, NewAgentScreen } from './NewAgentScreen';
import { ABOUT, BROKEN, full, intro, rule } from './owning';

const limits = {
  agents: 2,
  name: { least: 2, most: 40 },
  assignment: { least: 20, most: 2000 },
};
const project = {
  name: 'my thing',
  folder: '~/thing',
  repo: 'https://github.com/owner/thing',
  site: null,
};
const known = (agents: number, readable = true) => ({
  agents: Array.from({ length: agents }, (_, n) => ({ id: n + 1, name: `Agent ${n + 1}` })),
  readable,
  limits,
});

const drawn = (
  agents: object | null,
  more: object = {},
  on = false,
  writes = false,
  of: object = project,
) =>
  renderToStaticMarkup(
    <NewAgentScreen
      desk={{ project: of, acts: {} } as unknown as Desk}
      state={
        {
          facts: { agents, helm: { forge: { on }, content: { on: writes } } },
          ...{ doing: {}, said: {}, posted: {} },
          ...more,
        } as unknown as State
      }
      ai={{} as AiState}
    />,
  );

describe('the screen that adds an agent', () => {
  it('has the form and says what such an agent can and cannot do', () => {
    const html = drawn(known(0));

    expect(html).toContain('Add agent</h1>');
    for (const text of intro(project)) expect(html).toContain(text);
    expect(html).toContain('2 to 40 letters.');
    expect(html).toContain('20 to 2000 letters.');
    expect(html).toContain('Starter recipes');
    expect(html).toContain('GitHub Issue Triager');
    expect(html).toContain('Customer Bug Catcher (Gmail)');
    expect(html).toContain('Pricing &amp; Docs Drift');
    expect(html).toContain('Accessibility Auditor');
    // Nothing is written yet, so nothing can be added.
    expect(html).toMatch(/<button type="submit" class="button primary" disabled="">Add the agent</);
  });

  it('offers no recipe that needs a repo for a website without one', () => {
    const site = { ...project, repo: null, site: 'https://thing.example/' };
    const html = drawn(known(0), {}, false, false, site);
    expect(html).not.toContain('GitHub Issue Triager');
    expect(html).not.toContain('Pricing &amp; Docs Drift');
    expect(html).toContain('Accessibility Auditor');
  });

  it('says it in short when the project has one, and by which rule Helm starts them', () => {
    const html = drawn(known(1));
    expect(html).toContain(ABOUT);
    expect(html).toContain(rule(false, false));
    expect(html).toContain('<form');
    expect(drawn(known(1), {}, true)).toContain(rule(true, false));
    expect(drawn(known(1), {}, false, true)).toContain(rule(false, true));
  });

  it('has no form when the project has as many agents as it may have, and says so', () => {
    const html = drawn(known(2));
    expect(html).toContain(full(limits));
    expect(html).not.toContain('<form');
  });

  it('says that the record cannot be read, and has no form that would write it', () => {
    const html = drawn(known(0, false));
    expect(html).toContain(`<p class="note problem">${BROKEN}</p>`);
    expect(html).not.toContain('<form');
  });

  it('says why the agent was not added, and nothing of a change to another one', () => {
    const said = (at: number | null) => drawn(known(1), { said: { tend: { at, text: 'No.' } } });
    expect(said(null)).toContain('<p class="note problem">No.</p>');
    expect(said(1)).not.toContain('No.');
  });

  it('shows no form before the app said what is there, and says why when it could not', () => {
    const html = drawn(null, { said: { agent: { at: null, text: 'It broke.' } } });
    expect(html).toContain('<p class="note problem">It broke.</p>');
    expect(html).not.toContain('<form');
  });
});

describe('adder', () => {
  const words = { name: 'Price watch', assignment: 'Compare the prices of the docs.' };
  const start = '#/p/my%20thing/agents/new';
  /** Adds an agent that gets the number `id`, and has something happen while the app does that. */
  const added = async (id: number | null, meanwhile?: (page: { hash: string }) => void) => {
    const page = { hash: start };
    const asked: unknown[] = [];
    const addAgent = (asks: unknown) => {
      asked.push(asks);
      meanwhile?.(page);
      return Promise.resolve(id);
    };
    const done = await adder({ project, acts: { addAgent } } as unknown as Desk, page)(words);
    return { done, asked, hash: page.hash };
  };

  it('goes to the new agent', async () => {
    expect(await added(7)).toEqual({
      done: true,
      asked: [words],
      hash: '#/p/my%20thing/agents/7',
    });
  });

  it('stays when the agent was not added', async () => {
    expect(await added(null)).toMatchObject({ done: false, hash: start });
  });

  it('leaves the user on the screen that was opened meanwhile', async () => {
    const left = (page: { hash: string }) => {
      page.hash = '#/projects';
    };
    expect(await added(7, left)).toMatchObject({ done: true, hash: '#/projects' });
  });
});
