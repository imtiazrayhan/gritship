// The screen of the AI tools, drawn as text without a window. What its sentences say is tested in
// cards.test.ts.
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgyState, AiState, ClaudeState } from '../../shared/ai';
import { agyCard, LEAD, outlook } from './cards';
import { Command } from './Command';
import * as page from './pressFixture';
import { Missing, ToolsScreen } from './ToolsScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(page.reset);
afterEach(() => vi.unstubAllGlobals());

const claude: ClaudeState = {
  version: '2.4.1',
  current: true,
  signedIn: true,
  plan: 'max',
  said: null,
  ready: true,
};
const agy: AgyState = {
  version: '1.9.0',
  signedIn: true,
  said: null,
  limits: true,
  limitsWhy: null,
  ready: true,
  week: { used: 18, resets: null },
};
const both: AiState = {
  claude,
  agy,
  models: { board: ['gemini-a', 'claude-b'], coder: ['gemini-c'], reviewer: ['claude-d'] },
};
const untested: AiState = { ...both, agy: { ...agy, limits: null, ready: false } };
const none: AiState = {
  claude: { ...claude, signedIn: false, plan: null, ready: false },
  agy: { ...agy, version: null, signedIn: null, limits: null, ready: false },
  models: null,
};

describe('Codex setup', () => {
  const codex = {
    version: '0.180.0',
    current: true,
    node: true,
    signedIn: true,
    said: null,
    ready: false,
    enabled: false,
  };
  it('explains how to connect with ChatGPT and only offers to start when signed in', () => {
    expect(drawn({ ai: { ...none, codex: { ...codex, version: null } } })).toContain(
      'npm install -g @openai/codex',
    );
    const out = drawn({ ai: { ...none, codex: { ...codex, signedIn: false } } });
    expect(out).toContain('codex login');
    expect(out).not.toContain('Use Codex');
    expect(drawn({ ai: { ...none, codex: { ...codex, current: false } } })).toContain(
      'codex update',
    );
    expect(drawn({ ai: { ...none, codex: { ...codex, node: false } } })).toContain(
      'Install Node.js',
    );
  });
  it('shows the account, the current order, and why a ready plan moves back', () => {
    const html = drawn({
      ai: {
        ...both,
        codex: {
          ...codex,
          ready: true,
          enabled: true,
          plan: 'plus',
          week: { used: 77, resets: null },
        },
        models: {
          quick: ['gemini-helium-low', 'gpt-6-luna'],
          board: ['gemini-4-neon-medium', 'codex'],
          draft: ['gemini-4-neon-medium', 'gpt-6.1-terra'],
          coder: ['gemini-4-neon-high', 'gpt-6.3-astra'],
          reviewer: ['claude-opus-5-6', 'gpt-6.3-astra'],
        },
      },
    });
    for (const expected of [
      'plus plan',
      '77% used',
      'Gemini goes first',
      'Search phrases',
      'gpt-6-luna',
      'Content drafts',
      'gpt-6.1-terra',
      'Writing changes',
      'gpt-6.3-astra',
      'Helm → Agent performance',
      '70%',
      '85%',
    ]) {
      expect(html).toContain(expected);
    }
    expect(html).not.toContain('Codex goes first');
  });

  it('lets the owner switch Codex on and off and continue with Codex alone', async () => {
    const ask = vi.fn();
    const ai = { ...none, codex };
    const first = page.drawn(<ToolsScreen ai={ai} asking={null} said={null} ask={ask} />);
    expect(first).toContain('including autopilot');
    expect(first).not.toContain('Open projects');
    await page.press('Use Codex');
    expect(ask).toHaveBeenCalledWith('enableCodex');
    const ready = {
      ...ai,
      codex: { ...codex, enabled: true, ready: true },
      models: { board: ['codex'], coder: ['codex'], reviewer: ['codex'] },
    };
    const html = page.drawn(<ToolsScreen ai={ready} asking={null} said={null} ask={ask} />);
    expect(html).toContain('Open projects');
    expect(html).toContain('Codex (default)');
    expect(html).toContain('Web jobs wait for Claude Code');
    await page.press('Turn off Codex');
    expect(ask).toHaveBeenCalledWith('disableCodex');
  });
});

describe('Command', () => {
  it('says that it copied only what it copied', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    page.drawn(<Command text="claude update" />);
    await page.press('Copy');
    expect(writeText).toHaveBeenCalledWith('claude update');
    expect(page.drawn(<Command text="claude update" />)).toContain('>Copied</button>');
    // The card of a tool goes on to the next command, in the same place.
    expect(page.drawn(<Command text="claude auth login" />)).toContain('>Copy</button>');
  });
});

const drawn = (more: Partial<ComponentProps<typeof ToolsScreen>> = {}) =>
  renderToStaticMarkup(
    <ToolsScreen ai={both} asking={null} said={null} ask={() => {}} {...more} />,
  ).replaceAll('&quot;', '"');
/** The words of a part that has this title, in the order of the page. */
const part = (html: string, title: string) =>
  (new RegExp(`<section[^>]*><header><h2[^>]*>${title}</h2>.*?</section>`).exec(html)?.[0] ?? '')
    .split(/<[^>]*>/)
    .filter(Boolean);
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>([^<]*)</g)].map(
    ([, more, text]) => `${text}${more?.includes('disabled') ? ' (off)' : ''}`,
  );

describe('ToolsScreen', () => {
  it('starts with a signed-in tool and shows instructions only for the plan the user picks', async () => {
    const ask = vi.fn();
    const ai = {
      ...none,
      codex: {
        version: '0.180.0',
        current: true,
        node: true,
        signedIn: true,
        said: null,
        ready: false,
        enabled: false,
      },
    };
    const setup = <ToolsScreen ai={ai} ask={ask} asking={null} said={null} hasProjects={false} />;
    const first = page.drawn(setup);
    expect(first).toContain('aria-current="step">1. Connect AI');
    expect(first).toContain('Use Codex');
    expect(first).not.toContain('claude auth login');
    expect(first).not.toContain(agyCard(none.agy).todo);
    await page.does(
      page.part('input', (p) => p.value === 'claude'),
      'onChange',
    );
    const changed = page.drawn(setup);
    expect(changed).toContain('claude auth login');
    expect(changed).toContain('Command + Space');
    expect(changed).not.toContain('Use Codex');
    expect(ask).not.toHaveBeenCalled();
  });

  it('keeps the next step clear when a tool is connected', () => {
    const html = drawn({ ai: untested, hasProjects: false });
    expect(html).toContain('Claude Code is ready');
    expect(html).toContain('aria-current="step">2. Add project');
    expect(html).not.toContain('Run the test');
    expect(html).toContain('Continue to add a project');
    expect(html).toContain('Paste a GitHub link or a website address');
    expect(html.replace(/<details.*?<\/details>/g, '')).not.toContain('Choose your AI plan');
    expect(html).toContain('Manage AI tools');
  });

  it('has one way forward and keeps detailed model routing available on demand', () => {
    for (const hasProjects of [false, true]) {
      const html = drawn({ hasProjects });
      expect(html.match(/href="#\/projects"/g)).toHaveLength(1);
      expect(html).toMatch(
        /<details class="shut"><summary>Show model routing<\/summary>.*gemini-a/,
      );
      expect(html.indexOf(outlook(both).note)).toBeLessThan(html.indexOf('class="tools"'));
    }
    const setup = drawn({ ai: none });
    expect(setup.indexOf(outlook(none).note)).toBeLessThan(setup.indexOf('class="tools"'));
  });

  it('says whose tools these are, and shows how each of the two stands', () => {
    const html = drawn();

    expect(html).toContain(LEAD);
    expect(part(html, 'Claude Code')).toEqual([
      'Claude Code',
      'Ready',
      'Anthropic’s tool for code and web research.',
      'Installed',
      'Version 2.4.1',
      'Signed in',
      'Yes, on the max plan',
    ]);
    expect(part(html, 'Antigravity \\(agy\\)').slice(-8)).toEqual([
      'Installed',
      'Version 1.9.0',
      'Signed in',
      'Yes',
      'Limits test',
      'Passed',
      'Weekly limit',
      '18% used',
    ]);
    expect(html).toContain(outlook(both).note);
    expect(buttons(html)).toEqual(['Check again']);
  });

  it('says what is left to do for a tool that is not ready, with the command that does it', () => {
    const html = drawn({ ai: none });

    const left = part(html, 'Claude Code');
    expect(left).toContain('Not ready');
    expect(left).toContain('Sign in with your Claude plan in Terminal. Then check again.');
    expect(left).toContain('claude auth login');
    expect(left).toContain('Copy');
    expect(part(html, 'Antigravity \\(agy\\)')).toContain(agyCard(none.agy).todo);
    expect(html).toContain('Connect one tool to go on.');
    // Nobody does any work then.
    expect(html).not.toContain('Which tool does which work');
    // What is not in order is marked, and the rest is not.
    expect(html).toMatch(/<dd class="bad">.*?No<\/dd>/);
    expect(html).toContain('<dd>Version 2.4.1</dd>');
  });

  it('names for each kind of work the model that goes first, and the one that takes over', () => {
    const words = part(drawn(), 'Which tool does which work');

    expect(words.filter((word) => word !== '›')).toEqual([
      'Which tool does which work',
      'Work',
      'First',
      'When the first cannot',
      'Finding work',
      'gemini-a',
      'claude-b',
      'Writing changes',
      'gemini-c',
      'Code review',
      'claude-d',
    ]);
  });

  it('has no column for a second model while one tool does everything', () => {
    const alone = { board: ['claude-a'], coder: ['claude-b'], reviewer: ['claude-b'] };
    const html = drawn({ ai: { ...both, models: alone } });

    expect(html).not.toContain('When the first cannot');
    expect(part(html, 'Which tool does which work').slice(0, 5)).toEqual([
      'Which tool does which work',
      'Work',
      'Model',
      'Finding work',
      'claude-a',
    ]);
  });

  it('offers the test of agy only while it is the next step, and says while it goes on', () => {
    expect(buttons(drawn({ ai: untested }))).toEqual(['Check again', 'Run the test']);
    expect(buttons(drawn({ ai: untested, asking: 'test' }))).toEqual([
      'Check again (off)',
      'Testing. This can take a few minutes… (off)',
    ]);
    expect(buttons(drawn({ ai: untested, asking: 'check' }))).toEqual([
      'Checking… (off)',
      'Run the test (off)',
    ]);
  });

  it('says why a look did not work, beside what was known before it', () => {
    const said = 'The tools could not be checked: it broke.';

    const again = drawn({ said });
    expect(again).toContain(`<p class="note problem">${said}</p>`);
    expect(again).toContain('Version 2.4.1');

    const first = drawn({ ai: null, said });
    expect(first).toContain(`<p class="note problem">${said}</p>`);
    expect(first).not.toContain('Claude Code');
    expect(buttons(first)).toEqual(['Check again']);
  });

  it('offers a Continue link once an AI tool is ready, and shows setup steps before the first project', () => {
    const ready = drawn({ hasProjects: false });
    expect(ready).toContain('href="#/projects">Continue to add a project</a>');
    expect(ready).toContain('1. Connect AI');
    expect(ready).toContain('2. Add project');
    expect(ready).toContain('Show model routing');

    const withProjects = drawn({ hasProjects: true });
    expect(withProjects).toContain('href="#/projects">Open projects</a>');
    expect(withProjects).not.toContain('1. Connect AI');

    const waiting = drawn({ ai: none, hasProjects: false });
    expect(waiting).not.toContain('href="#/projects"');
    expect(waiting).toContain('automatically when you switch back to this window');
  });

  it('counts tokens in millions from the number that rounds to a full one', () => {
    const none = {
      runs: 0,
      input: 0,
      cached: 0,
      output: 0,
      byEngine: { claude: 0, agy: 0, codex: 0 },
    };
    const week = { ...none, runs: 1, input: 999_949, cached: 999_950, output: 1_000_000 };

    const html = drawn({ usage: { today: none, week, byProject: {} } });

    const day = { ...week, byEngine: { ...week.byEngine, codex: 1 } };
    expect(drawn({ usage: { today: day, week: day, byProject: {} } })).toContain('1 Codex');
    expect(html).toContain('999.9k in · 1.0M out');
    expect(html).toContain('1.0M cached');
    expect(html).not.toContain('1000.0k');
  });

  it('displays local AI plan usage when runs have occurred in the last 7 days', () => {
    const html = drawn({
      usage: {
        today: {
          runs: 2,
          input: 1500,
          cached: 4500,
          output: 500,
          byEngine: { claude: 1, agy: 1, codex: 0 },
        },
        week: {
          runs: 5,
          input: 12500,
          cached: 37500,
          output: 2400,
          byEngine: { claude: 3, agy: 2, codex: 0 },
        },
        byProject: {
          thing: {
            runs: 5,
            input: 12500,
            cached: 37500,
            output: 2400,
            byEngine: { claude: 3, agy: 2, codex: 0 },
          },
        },
      },
    });
    expect(html).toContain('AI plan usage');
    expect(html).toContain('12.5k in · 2.4k out');
    expect(html).toContain('75% cached');
    expect(html).toContain('3 Claude · 2 agy');
    expect(html).toContain('thing');
  });
});

describe('what is left to set up on this Mac', () => {
  const words = (html: string) => html.split(/<[^>]*>/).filter(Boolean);

  it('is one panel with what is missing and what to run for it', () => {
    const html = renderToStaticMarkup(
      <Missing
        found={[
          { text: 'git has no name.', commands: ['git config --global user.name'] },
          { text: 'The disk is almost full.', commands: [] },
        ]}
      />,
    );

    expect(words(html)).toEqual([
      'Left to set up on this Mac',
      'git has no name.',
      'git config --global user.name',
      'Copy',
      'The disk is almost full.',
    ]);
  });

  it('is not there when nothing is missing', () => {
    expect(renderToStaticMarkup(<Missing found={[]} />)).toBe('');
    expect(drawn()).not.toContain('Left to set up');
  });
});
